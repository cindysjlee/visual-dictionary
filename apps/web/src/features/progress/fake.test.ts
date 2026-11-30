// 가짜 API(fake.ts)가 서버(services/api)와 같은 규칙인지: 점수 계산·검증·오류 이름. 서버 쪽 같은 벡터는 services/api/src/quiz-note.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth/store.ts", () => ({ auth: { accessToken: async () => "fake-token:u@example.com" } }));

const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const { fakeProgressApi } = await import("./fake.ts");

const ans = (q: string, choice: string, correct: boolean, rev = 1) => ({ q, rev, choice, correct });
const VERSION = "0123456789ab";
const fail = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as { name: string; status: number } | null;

beforeEach(() => store.clear());

describe("가짜 퀴즈 저장 = 서버와 같은 규칙", () => {
  it("점수는 correct:true 수, 합계는 답 수(서버 테스트와 같은 벡터)", async () => {
    const vectors: [boolean[], number][] = [[[true, true, true], 3], [[false, false, false], 0], [[true], 1], [[false, true], 1]];
    for (const [flags, score] of vectors) {
      const r = await fakeProgressApi.putQuiz("csrf", { version: VERSION, answers: flags.map((c, i) => ans(`csrf-q${i}`, "cookie", c)) });
      expect([r.score, r.total]).toEqual([score, flags.length]);
    }
  });

  it("저장한 기록은 list()의 quizzes에 나오고, 다시 저장하면 덮어쓴다(항목 하나). notes는 빈 목록", async () => {
    await fakeProgressApi.putQuiz("csrf", { version: VERSION, answers: [ans("csrf-a", "x", true)] });
    await fakeProgressApi.putQuiz("csrf", { version: "aaaaaaaaaaaa", answers: [ans("csrf-a", "y", false), ans("csrf-b", "z", true)] });
    const s = await fakeProgressApi.list();
    expect(s.records).toEqual([]);
    expect(s.notes).toEqual([]);
    expect(s.quizzes).toHaveLength(1);
    expect(s.quizzes[0]).toMatchObject({ termId: "csrf", version: "aaaaaaaaaaaa", score: 1, total: 2 });
  });

  it("거부: 본문에 userId·score(400), 형식 오류(400), 용어 ID 형식(404), 1KB 초과(413)", async () => {
    const ok = [ans("csrf-a", "x", true)];
    const cases: [string, unknown, number][] = [
      ["csrf", { version: VERSION, answers: ok, userId: "B" }, 400],
      ["csrf", { version: VERSION, answers: ok, score: 3 }, 400],
      ["csrf", { version: VERSION, answers: [{ ...ok[0], score: 1 }] }, 400],
      ["csrf", { version: "ZZZ", answers: ok }, 400],
      ["csrf", { version: VERSION, answers: [] }, 400],
      ["csrf", { version: VERSION, answers: [1, 2, 3, 4].map((i) => ans(`csrf-q${i}`, "x", true)) }, 400],
      ["csrf", { version: VERSION, answers: [ans("xss-a", "x", true)] }, 400],
      ["csrf", { version: VERSION, answers: [ans("csrf-a", "x", true), ans("csrf-a", "y", true)] }, 400],
      ["CSRF", { version: VERSION, answers: ok }, 404],
      ["#deleted", { version: VERSION, answers: ok }, 404],
      ["csrf", { version: VERSION, answers: ok, pad: "x".repeat(2000) }, 413],
    ];
    for (const [termId, body, status] of cases) {
      const e = await fail(fakeProgressApi.putQuiz(termId, body as Parameters<typeof fakeProgressApi.putQuiz>[1]));
      expect([termId, e?.name, e?.status]).toEqual([termId, "ProgressFailed", status]);
    }
    expect((await fakeProgressApi.list()).quizzes).toEqual([]); // 거부된 것은 저장되지 않았다
  });

  it("오류 흉내: fake-quiz-fail 값이 서버 응답의 오류 이름으로 이어진다(401·403·429·500·offline)", async () => {
    const cases: [string, string, number][] = [["401", "NotSignedIn", 401], ["403", "Withdrawn", 403], ["429", "RateLimited", 429], ["500", "ProgressFailed", 500], ["offline", "ProgressFailed", 0]];
    for (const [value, name, status] of cases) {
      store.set("fake-quiz-fail", value);
      const e = await fail(fakeProgressApi.putQuiz("csrf", { version: VERSION, answers: [ans("csrf-a", "x", true)] }));
      expect([value, e?.name, e?.status]).toEqual([value, name, status]);
    }
  });
});

describe("가짜 노트 = 서버와 같은 규칙(서버 테스트 services/api/src/quiz-note.test.ts와 같은 벡터)", () => {
  const body = { rev: expect.any(Number), updatedAt: expect.any(String), length: expect.any(Number) };

  it("새 노트(baseRev 0)를 저장하고 읽는다: rev 1부터, 저장 응답에는 본문이 없다, 줄바꿈은 \n으로", async () => {
    expect(await fakeProgressApi.getNote("csrf")).toBeNull();
    const saved = await fakeProgressApi.putNote("csrf", "첫 줄\r\n둘째 줄", 0);
    expect(saved).toEqual({ ...body, rev: 1, length: 8 }); // "첫 줄"(3) + 줄바꿈(1) + "둘째 줄"(4)
    expect(Object.keys(saved).sort()).toEqual(["length", "rev", "updatedAt"]);
    expect(await fakeProgressApi.getNote("csrf")).toMatchObject({ text: "첫 줄\n둘째 줄", rev: 1 });
  });

  it("baseRev가 지금 rev와 같으면 저장되어 rev가 1 오르고, 다르면 Conflict(409)와 서버의 지금 노트", async () => {
    await fakeProgressApi.putNote("csrf", "v1", 0);
    await fakeProgressApi.putNote("csrf", "v2", 1);
    const stale = await fail(fakeProgressApi.putNote("csrf", "내 글", 1));
    expect(stale).toMatchObject({ name: "Conflict", status: 409, conflict: { text: "v2", rev: 2 } });
    expect(await fakeProgressApi.getNote("csrf")).toMatchObject({ text: "v2", rev: 2 }); // 충돌한 저장은 반영되지 않는다
  });

  it("이미 노트가 있는데 새 노트(baseRev 0)로 보내면 Conflict, 없는 노트에 baseRev 1 이상이면 Conflict(null): rev를 건너뛸 수 없다", async () => {
    await fakeProgressApi.putNote("csrf", "v1", 0);
    expect(await fail(fakeProgressApi.putNote("csrf", "x", 0))).toMatchObject({ name: "Conflict", conflict: { rev: 1 } });
    const none = await fail(fakeProgressApi.putNote("xss", "x", 5));
    expect(none).toMatchObject({ name: "Conflict", status: 409, conflict: null });
    expect(await fakeProgressApi.getNote("xss")).toBeNull();
  });

  it("2,000자(코드 포인트)까지 저장, 2,001자부터 400. 이모지는 1자로 센다", async () => {
    expect(await fakeProgressApi.putNote("csrf", "가".repeat(2000), 0)).toMatchObject({ rev: 1 });
    expect(await fail(fakeProgressApi.putNote("xss", "가".repeat(2001), 0))).toMatchObject({ name: "ProgressFailed", status: 400 });
    expect(await fakeProgressApi.putNote("xss", "😀".repeat(2000), 0)).toMatchObject({ rev: 1 });
    expect(await fail(fakeProgressApi.putNote("deadlock", "😀".repeat(2001), 0))).toMatchObject({ status: 400 });
  });

  it("거부: 제어 문자·짝 없는 서로게이트(400), 12KB 초과(413), baseRev 형식(400), 용어 ID 형식(404)", async () => {
    const cases: [string, string, number, number][] = [
      ["csrf", "a\u0001b", 0, 400],
      ["csrf", "\uD800", 0, 400],
      ["csrf", "a".repeat(12 * 1024), 0, 413],
      ["csrf", "x", -1, 400],
      ["csrf", "x", 0.5, 400],
      ["csrf", "x", 1_000_001, 400],
      ["#deleted", "x", 0, 404],
      ["note:csrf", "x", 0, 404],
      ["CSRF", "x", 0, 404],
    ];
    for (const [termId, text, baseRev, status] of cases) {
      const e = await fail(fakeProgressApi.putNote(termId, text, baseRev));
      expect([termId, baseRev, e?.name, e?.status]).toEqual([termId, baseRev, "ProgressFailed", status]);
    }
    expect(await fakeProgressApi.getNote("csrf")).toBeNull(); // 거부된 것은 저장되지 않았다
  });

  it("본문(<script> 등)은 글자 그대로 저장되고 그대로 돌아온다", async () => {
    const hostile = "<script>alert(1)</script><img src=x onerror=alert(1)> javascript:alert(1)";
    await fakeProgressApi.putNote("csrf", hostile, 0);
    expect((await fakeProgressApi.getNote("csrf"))?.text).toBe(hostile);
  });

  it("list()의 notes는 본문 없이 '있음' 표시만이고, 빈 노트(비우기)는 표시가 없다. 항목은 남는다", async () => {
    await fakeProgressApi.putNote("csrf", "내 노트", 0);
    await fakeProgressApi.putNote("xss", "x", 0);
    let s = await fakeProgressApi.list();
    expect(s.notes.map((n) => n.termId).sort()).toEqual(["csrf", "xss"]);
    expect(Object.keys(s.notes[0]!).sort()).toEqual(["termId", "updatedAt"]); // text가 없다
    await fakeProgressApi.putNote("csrf", "", 1); // 다 지우고 저장
    s = await fakeProgressApi.list();
    expect(s.notes.map((n) => n.termId)).toEqual(["xss"]);
    expect(await fakeProgressApi.getNote("csrf")).toMatchObject({ text: "", rev: 2 }); // 삭제가 아니라 빈 노트
  });

  it("탈퇴하면 노트도 지워진다", async () => {
    await fakeProgressApi.putNote("csrf", "내 노트", 0);
    await fakeProgressApi.withdraw();
    expect(JSON.parse(store.get("fake-notes") ?? "{}")).toEqual({});
  });

  it("오류 흉내: fake-note-fail은 저장만, fake-note-load-fail은 불러오기만 실패시키고 서버 응답의 오류 이름으로 이어진다", async () => {
    const cases: [string, string, number][] = [["401", "NotSignedIn", 401], ["403", "Withdrawn", 403], ["429", "RateLimited", 429], ["500", "ProgressFailed", 500], ["offline", "ProgressFailed", 0]];
    for (const [value, name, status] of cases) {
      store.set("fake-note-fail", value);
      const e = await fail(fakeProgressApi.putNote("csrf", "x", 0));
      expect([value, e?.name, e?.status]).toEqual([value, name, status]);
      expect(await fakeProgressApi.getNote("csrf")).toBeNull(); // 불러오기는 영향 없음
      store.delete("fake-note-fail");
      store.set("fake-note-load-fail", value);
      const g = await fail(fakeProgressApi.getNote("csrf"));
      expect([value, g?.name, g?.status]).toEqual([value, name, status]);
      store.delete("fake-note-load-fail");
    }
  });
});
