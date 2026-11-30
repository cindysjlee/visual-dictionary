// 노트 자동 저장(session.ts): 저장 타이밍·한 번에 하나·429 백오프·409 충돌(내 글 보존·불러오기·덮어쓰기)·글자 수 상한·비우기. 가짜 타이머로 시간을 돌린다
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressError, type NoteDoc, type NoteSaved } from "../progress/api.ts";
import { NoteSession, RETRY_DELAYS_MS, SAVE_DELAY_MS, type PutNote } from "./session.ts";

const AT = "2026-11-30T00:00:00.000Z";
const ok = (rev: number): NoteSaved => ({ rev, updatedAt: AT, length: 0 });
const server = (text: string, rev: number): NoteDoc => ({ text, rev, updatedAt: AT });
const err = (name: ProgressError["name"], status = 0, conflict: NoteDoc | null = null) => new ProgressError(name, status, conflict);
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function make(put: PutNote, initial: NoteDoc | null = null) {
  const onSaved = vi.fn();
  return { s: new NoteSession(put, "csrf", initial, onSaved), onSaved };
}
/** 호출마다 응답을 직접 정하는 put(보내는 중 상태를 만들 때) */
function manual() {
  const waiting: { resolve: (v: NoteSaved) => void; reject: (e: unknown) => void }[] = [];
  const put = vi.fn<PutNote>(() => new Promise((resolve, reject) => void waiting.push({ resolve, reject })));
  return { put, waiting };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("저장 타이밍", () => {
  it("입력을 멈추고 1.5초 뒤 한 번 저장한다: 연속 입력 중에는 요청이 없고 마지막 값만 간다", async () => {
    expect(SAVE_DELAY_MS).toBe(1500);
    const put = vi.fn<PutNote>(async () => ok(1));
    const { s, onSaved } = make(put);
    s.edit("a");
    expect(s.getSnapshot().status).toBe("dirty");
    await tick(1000);
    s.edit("ab"); // 타이머가 다시 시작된다
    await tick(1000);
    expect(put).not.toHaveBeenCalled();
    await tick(600);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("csrf", "ab", 0); // 새 노트는 baseRev 0
    expect(s.getSnapshot().status).toBe("saved");
    expect(onSaved).toHaveBeenCalledWith(true, AT);
  });

  it("상태 흐름: 저장 전 → 저장 중 → 저장됨", async () => {
    const { put, waiting } = manual();
    const { s } = make(put);
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.getSnapshot().status));
    s.edit("a");
    await tick(1500);
    waiting[0]!.resolve(ok(1));
    await tick(0);
    expect(seen).toEqual(["dirty", "saving", "saved"]);
  });

  it("마지막 저장과 같은 내용이면 보내지 않는다(고쳤다가 되돌림·빈 새 노트)", async () => {
    const put = vi.fn<PutNote>(async () => ok(3));
    const { s } = make(put, server("x", 2));
    s.edit("y");
    s.edit("x");
    expect(s.getSnapshot().status).toBe("saved");
    await tick(10_000);
    expect(put).not.toHaveBeenCalled();
    const empty = make(put);
    empty.s.edit("");
    await tick(10_000);
    expect(put).not.toHaveBeenCalled();
  });

  it("입력 칸을 떠나거나 다른 탭으로 가면(flush) 기다리지 않고 바로 저장하고, 저장할 것이 없으면 아무것도 하지 않는다", async () => {
    const put = vi.fn<PutNote>(async () => ok(1));
    const { s } = make(put);
    s.flush();
    expect(put).not.toHaveBeenCalled();
    s.edit("a");
    s.flush();
    expect(put).toHaveBeenCalledTimes(1);
    await tick(0);
    await tick(5000);
    expect(put).toHaveBeenCalledTimes(1); // 예약된 타이머가 한 번 더 보내지 않는다
  });

  it("요청은 한 번에 하나: 보내는 중에 입력해도 겹치지 않고, 끝난 뒤 마지막 값을 새 rev로 한 번 더 보낸다", async () => {
    const { put, waiting } = manual();
    const { s } = make(put);
    s.edit("a");
    await tick(1500);
    expect(put).toHaveBeenCalledTimes(1);
    s.edit("ab");
    s.edit("abc");
    await tick(10_000);
    expect(put).toHaveBeenCalledTimes(1); // 첫 요청이 끝나기 전에는 다음을 보내지 않는다
    expect(s.getSnapshot().status).toBe("saving");
    waiting[0]!.resolve(ok(1));
    await tick(1499);
    expect(put).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith("csrf", "abc", 1); // 마지막 값 하나, 받은 rev로
    waiting[1]!.resolve(ok(2));
    await tick(0);
    expect(s.getSnapshot()).toMatchObject({ text: "abc", status: "saved", unsaved: false });
  });
});

describe("429·네트워크 오류 백오프", () => {
  it("간격이 점점 늘고(5·10·20초) 횟수 상한(자동 재시도 3번) 뒤에는 저장하지 못함 + 수동 [다시 저장]", async () => {
    expect(RETRY_DELAYS_MS).toEqual([5000, 10_000, 20_000]);
    const put = vi.fn<PutNote>(async () => Promise.reject(err("RateLimited", 429)));
    const { s } = make(put);
    s.edit("a");
    await tick(1500);
    expect(put).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot().status).toBe("retrying");
    await tick(4999);
    expect(put).toHaveBeenCalledTimes(1);
    await tick(1); // 5초
    expect(put).toHaveBeenCalledTimes(2);
    await tick(9999);
    expect(put).toHaveBeenCalledTimes(2);
    await tick(1); // 10초
    expect(put).toHaveBeenCalledTimes(3);
    await tick(19_999);
    expect(put).toHaveBeenCalledTimes(3);
    await tick(1); // 20초
    expect(put).toHaveBeenCalledTimes(4);
    expect(s.getSnapshot()).toMatchObject({ status: "failed", text: "a", unsaved: true }); // 다 써서 멈춤, 글은 그대로
    await tick(120_000);
    expect(put).toHaveBeenCalledTimes(4); // 더는 자동으로 보내지 않는다

    s.retryNow(); // 수동 재시도는 간격을 처음부터
    expect(put).toHaveBeenCalledTimes(5);
    await tick(0);
    expect(s.getSnapshot().status).toBe("retrying");
  });

  it("재시도가 성공하면 저장됨으로 돌아오고, 다음 실패의 간격은 다시 5초부터", async () => {
    const put = vi.fn<PutNote>().mockRejectedValueOnce(err("RateLimited", 429)).mockResolvedValueOnce(ok(1)).mockRejectedValueOnce(err("RateLimited", 429)).mockResolvedValue(ok(2));
    const { s } = make(put);
    s.edit("a");
    await tick(1500 + 5000);
    expect(put).toHaveBeenCalledTimes(2);
    expect(s.getSnapshot().status).toBe("saved");
    s.edit("ab");
    await tick(1500);
    expect(put).toHaveBeenCalledTimes(3);
    await tick(4999);
    expect(put).toHaveBeenCalledTimes(3);
    await tick(1);
    expect(put).toHaveBeenCalledTimes(4);
    expect(s.getSnapshot().status).toBe("saved");
  });

  it("네트워크 오류(상태 0)도 같은 백오프, 서버 오류(500)는 재시도 없이 바로 저장하지 못함", async () => {
    const net = vi.fn<PutNote>().mockRejectedValueOnce(err("ProgressFailed", 0)).mockResolvedValue(ok(1));
    const a = make(net);
    a.s.edit("a");
    await tick(1500);
    expect(a.s.getSnapshot().status).toBe("retrying");
    await tick(5000);
    expect(a.s.getSnapshot().status).toBe("saved");

    const boom = vi.fn<PutNote>(async () => Promise.reject(err("ProgressFailed", 500)));
    const b = make(boom);
    b.s.edit("a");
    await tick(1500);
    expect(b.s.getSnapshot()).toMatchObject({ status: "failed", text: "a" });
    await tick(120_000);
    expect(boom).toHaveBeenCalledTimes(1);
  });

  it("기다리는 동안 입력해도 요청을 앞당기지 않고, 때가 되면 그때의 마지막 값을 보낸다", async () => {
    const put = vi.fn<PutNote>().mockRejectedValueOnce(err("RateLimited", 429)).mockResolvedValue(ok(1));
    const { s } = make(put);
    s.edit("a");
    await tick(1500); // 첫 실패(t=1.5초), 5초 뒤 재시도 예정(t=6.5초)
    await tick(500);
    s.edit("abc"); // t=2초
    await tick(2000); // t=4초: 입력한 지 1.5초가 지났어도
    expect(put).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot().status).toBe("retrying");
    await tick(2500); // t=6.5초
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith("csrf", "abc", 0);
  });

  it("로그인 만료(401)·탈퇴(403)는 자동으로 보내지 않고 글은 그대로: 만료는 [다시 저장]으로 재시도할 수 있다", async () => {
    const put = vi.fn<PutNote>().mockRejectedValueOnce(err("NotSignedIn", 401)).mockResolvedValue(ok(1));
    const { s } = make(put);
    s.edit("a");
    await tick(1500);
    expect(s.getSnapshot()).toMatchObject({ status: "signin", text: "a", unsaved: true });
    s.edit("ab");
    await tick(60_000);
    expect(put).toHaveBeenCalledTimes(1); // 입력해도 자동으로 보내지 않는다
    s.retryNow();
    await tick(0);
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith("csrf", "ab", 0);
    expect(s.getSnapshot().status).toBe("saved");

    const gone = vi.fn<PutNote>(async () => Promise.reject(err("Withdrawn", 403)));
    const w = make(gone);
    w.s.edit("a");
    await tick(1500);
    expect(w.s.getSnapshot()).toMatchObject({ status: "withdrawn", text: "a" });
    w.s.retryNow();
    w.s.edit("ab");
    await tick(60_000);
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe("409 충돌: 다른 창이 먼저 저장", () => {
  it("내 글을 지우지 않고 멈춘다(입력해도 자동으로 덮어쓰지 않는다)", async () => {
    const put = vi.fn<PutNote>(async () => Promise.reject(err("Conflict", 409, server("다른 창의 글", 5))));
    const { s } = make(put, server("처음", 3));
    s.edit("내 글");
    await tick(1500);
    expect(s.getSnapshot()).toMatchObject({ status: "conflict", text: "내 글", server: { text: "다른 창의 글", rev: 5 }, unsaved: true });
    s.edit("내 글 더");
    await tick(60_000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot().text).toBe("내 글 더"); // 충돌 중에도 입력한 글은 그대로 남는다
  });

  it("[다른 창의 내용으로 바꾸기]: 서버 글·rev로 바뀌고 저장됨, 이어 쓰면 그 rev로 저장", async () => {
    const put = vi.fn<PutNote>().mockRejectedValueOnce(err("Conflict", 409, server("다른 창의 글", 5))).mockResolvedValue(ok(6));
    const { s, onSaved } = make(put, server("처음", 3));
    s.edit("내 글");
    await tick(1500);
    s.takeServer();
    expect(s.getSnapshot()).toMatchObject({ status: "saved", text: "다른 창의 글", server: null, unsaved: false });
    expect(onSaved).toHaveBeenCalledWith(true, AT);
    s.edit("다른 창의 글 + 이어서");
    await tick(1500);
    expect(put).toHaveBeenLastCalledWith("csrf", "다른 창의 글 + 이어서", 5);
  });

  it("[지금 내용으로 덮어쓰기]: 서버의 지금 rev를 baseRev로 내 글을 다시 저장한다. 그 사이 또 바뀌면 다시 충돌", async () => {
    const put = vi
      .fn<PutNote>()
      .mockRejectedValueOnce(err("Conflict", 409, server("다른 창의 글", 5)))
      .mockRejectedValueOnce(err("Conflict", 409, server("또 다른 글", 7)))
      .mockResolvedValue(ok(8));
    const { s, onSaved } = make(put, server("처음", 3));
    s.edit("내 글");
    await tick(1500);
    s.overwrite();
    expect(put).toHaveBeenLastCalledWith("csrf", "내 글", 5); // 서버가 알려 준 rev
    await tick(0);
    expect(s.getSnapshot()).toMatchObject({ status: "conflict", text: "내 글", server: { rev: 7 } }); // 내 글은 여전히 그대로
    s.overwrite();
    expect(put).toHaveBeenLastCalledWith("csrf", "내 글", 7);
    await tick(0);
    expect(s.getSnapshot()).toMatchObject({ status: "saved", text: "내 글" });
    expect(onSaved).toHaveBeenLastCalledWith(true, AT);
  });

  it("덮어쓰기는 내 글이 마지막 저장과 같아도(되돌렸어도) 서버로 보낸다", async () => {
    const put = vi.fn<PutNote>().mockRejectedValueOnce(err("Conflict", 409, server("다른 창의 글", 5))).mockResolvedValue(ok(6));
    const { s } = make(put, server("처음", 3));
    s.edit("내 글");
    await tick(1500);
    s.edit("처음"); // 처음 글로 되돌림(마지막 저장과 같음)
    s.overwrite();
    expect(put).toHaveBeenLastCalledWith("csrf", "처음", 5);
  });

  it("서버에 노트가 없는 충돌(null): 바꾸면 빈 글·rev 0, 덮어쓰면 baseRev 0", async () => {
    const conflict = err("Conflict", 409, null);
    const a = make(vi.fn<PutNote>(async () => Promise.reject(conflict)), server("처음", 3));
    a.s.edit("내 글");
    await tick(1500);
    expect(a.s.getSnapshot().server).toBeNull();
    a.s.takeServer();
    expect(a.s.getSnapshot()).toMatchObject({ text: "", status: "saved" });

    const put = vi.fn<PutNote>().mockRejectedValueOnce(conflict).mockResolvedValue(ok(1));
    const b = make(put, server("처음", 3));
    b.s.edit("내 글");
    await tick(1500);
    b.s.overwrite();
    expect(put).toHaveBeenLastCalledWith("csrf", "내 글", 0);
  });

  it("충돌이 아닐 때는 takeServer·overwrite가 아무것도 하지 않는다", async () => {
    const put = vi.fn<PutNote>(async () => ok(1));
    const { s } = make(put, server("처음", 3));
    s.edit("내 글");
    s.takeServer();
    s.overwrite();
    expect(s.getSnapshot()).toMatchObject({ text: "내 글", status: "dirty" });
    expect(put).not.toHaveBeenCalled();
  });
});

describe("글자 수 상한과 비우기", () => {
  it("2,000자를 넘으면 저장 전에 막는다(요청 없음, flush·백오프·시간이 지나도). 줄이면 저장된다", async () => {
    const put = vi.fn<PutNote>(async () => ok(1));
    const { s } = make(put);
    s.edit("가".repeat(2001));
    expect(s.getSnapshot()).toMatchObject({ status: "invalid", problem: "too-long", unsaved: true });
    s.flush();
    await tick(60_000);
    expect(put).not.toHaveBeenCalled();
    s.edit("가".repeat(2000));
    expect(s.getSnapshot()).toMatchObject({ status: "dirty", problem: null });
    await tick(1500);
    expect(put).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot().status).toBe("saved");
  });

  it("저장할 수 없는 글자(제어 문자)도 보내지 않고 이유를 알린다", async () => {
    const put = vi.fn<PutNote>(async () => ok(1));
    const { s } = make(put);
    s.edit("a\u0001b");
    await tick(10_000);
    expect(put).not.toHaveBeenCalled();
    expect(s.getSnapshot()).toMatchObject({ status: "invalid", problem: "control" });
  });

  it("보내는 중에 상한을 넘겨도 그 글은 보내지 않는다", async () => {
    const { put, waiting } = manual();
    const { s } = make(put);
    s.edit("a");
    await tick(1500);
    s.edit("가".repeat(2001));
    waiting[0]!.resolve(ok(1));
    await tick(10_000);
    expect(put).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot()).toMatchObject({ status: "invalid", problem: "too-long" });
  });

  it("내용을 다 지우면 빈 노트로 저장한다(노트 있음 표시가 빠진다)", async () => {
    const put = vi.fn<PutNote>(async () => ok(4));
    const { s, onSaved } = make(put, server("x", 3));
    s.edit("");
    await tick(1500);
    expect(put).toHaveBeenCalledWith("csrf", "", 3);
    expect(onSaved).toHaveBeenCalledWith(false, AT);
  });
});

describe("구독", () => {
  it("스냅숏은 바뀌기 전까지 같은 객체(useSyncExternalStore가 무한히 다시 그리지 않게), 바뀌면 구독자에게 알린다", async () => {
    const { s } = make(vi.fn<PutNote>(async () => ok(1)));
    expect(s.getSnapshot()).toBe(s.getSnapshot());
    const listener = vi.fn();
    const off = s.subscribe(listener);
    s.edit("a");
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    s.edit("ab");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
