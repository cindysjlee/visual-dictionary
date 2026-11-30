// 실제 HTTP 클라이언트(http.ts): 요청 모양과 서버 상태 코드 → 화면의 오류 이름(ProgressError) 대응. 서버 쪽은 services/api/src/quiz-note.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth/store.ts", () => ({ auth: { accessToken: async () => "tok" } }));
const { httpProgressApi } = await import("./http.ts");

const answers = [{ q: "csrf-a", rev: 1, choice: "x", correct: true }];
const reply = (status: number, body?: unknown) => vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const fail = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as { name: string; status: number } | null;

afterEach(() => vi.unstubAllGlobals());

describe("httpProgressApi 퀴즈 경로", () => {
  it("PUT /api/quiz/{termId}: 토큰·JSON 본문을 보내고, 응답의 quiz를 돌려준다(서버가 정한 score·submittedAt 포함)", async () => {
    const saved = { termId: "csrf", version: "0123456789ab", score: 1, total: 1, submittedAt: "2026-11-29T00:00:00.000Z", answers };
    const f = reply(200, { quiz: saved });
    vi.stubGlobal("fetch", f);
    expect(await httpProgressApi.putQuiz("csrf", { version: "0123456789ab", answers })).toEqual(saved);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/quiz/csrf");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body as string)).toEqual({ version: "0123456789ab", answers }); // userId·score는 보내지 않는다
  });

  it("GET /api/progress: records·quizzes·notes를 돌려주고, 옛 서버처럼 빠진 필드는 빈 목록", async () => {
    vi.stubGlobal("fetch", reply(200, { records: [{ termId: "csrf", read: true, source: "manual", updatedAt: "t" }], quizzes: [{ termId: "csrf" }], notes: [{ termId: "csrf", updatedAt: "t" }] }));
    const s = await httpProgressApi.list();
    expect([s.records.length, s.quizzes.length, s.notes.length]).toEqual([1, 1, 1]);
    vi.stubGlobal("fetch", reply(200, { records: [] }));
    expect(await httpProgressApi.list()).toEqual({ records: [], quizzes: [], notes: [] });
  });

  it.each([
    [401, "NotSignedIn"],
    [403, "Withdrawn"],
    [429, "RateLimited"], // API Gateway의 429는 본문이 없을 수 있다
    [400, "ProgressFailed"],
    [404, "ProgressFailed"],
    [413, "ProgressFailed"],
    [500, "ProgressFailed"],
  ])("응답 %i → 오류 이름 %s (화면의 저장 실패·로그인 풀림·탈퇴·요청 많음 안내로 이어진다)", async (status, name) => {
    vi.stubGlobal("fetch", status === 429 || status === 413 ? vi.fn(async () => new Response(null, { status })) : reply(status, { error: "x" }));
    const e = await fail(httpProgressApi.putQuiz("csrf", { version: "0123456789ab", answers }));
    expect([e?.name, e?.status]).toEqual([name, status]);
  });

  it("네트워크 오류는 ProgressFailed(상태 0)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await fail(httpProgressApi.putQuiz("csrf", { version: "0123456789ab", answers }))).toMatchObject({ name: "ProgressFailed", status: 0 });
  });
});

describe("httpProgressApi 노트 경로", () => {
  const doc = { text: "내 노트", rev: 3, updatedAt: "2026-11-30T00:00:00.000Z" };

  it("GET /api/notes/{termId}: 토큰을 보내고 note(없으면 null)를 돌려준다", async () => {
    const f = reply(200, { note: doc });
    vi.stubGlobal("fetch", f);
    expect(await httpProgressApi.getNote("csrf")).toEqual(doc);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/notes/csrf");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    vi.stubGlobal("fetch", reply(200, { note: null }));
    expect(await httpProgressApi.getNote("csrf")).toBeNull();
  });

  it("PUT /api/notes/{termId}: 본문은 text·baseRev뿐(userId 같은 필드는 보내지 않는다), 응답의 note를 돌려준다", async () => {
    const saved = { rev: 4, updatedAt: "2026-11-30T00:00:01.000Z", length: 4 };
    const f = reply(200, { note: saved });
    vi.stubGlobal("fetch", f);
    expect(await httpProgressApi.putNote("csrf", "내 노트", 3)).toEqual(saved);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/notes/csrf");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ text: "내 노트", baseRev: 3 });
  });

  it("409는 Conflict: 서버의 지금 노트를 오류에 싣는다(서버에 노트가 없으면 null)", async () => {
    vi.stubGlobal("fetch", reply(409, { error: "conflict", note: doc }));
    const e = (await fail(httpProgressApi.putNote("csrf", "x", 1))) as { name: string; status: number; conflict: unknown };
    expect([e.name, e.status, e.conflict]).toEqual(["Conflict", 409, doc]);
    vi.stubGlobal("fetch", reply(409, { error: "conflict", note: null }));
    const none = (await fail(httpProgressApi.putNote("csrf", "x", 5))) as unknown as { name: string; conflict: unknown };
    expect([none.name, none.conflict]).toEqual(["Conflict", null]);
  });

  it("모양이 이상한 409 본문은 충돌로 다루지 않는다(내 글을 이상한 값으로 바꾸지 않게 저장 실패)", async () => {
    for (const body of [{ error: "conflict" }, { error: "conflict", note: { text: 1, rev: "x" } }, { note: "<img src=x>" }]) {
      vi.stubGlobal("fetch", reply(409, body));
      expect(await fail(httpProgressApi.putNote("csrf", "x", 1))).toMatchObject({ name: "ProgressFailed", status: 409 });
    }
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 409 })));
    expect(await fail(httpProgressApi.putNote("csrf", "x", 1))).toMatchObject({ name: "ProgressFailed", status: 409 });
  });

  it("오류 메시지에 노트 본문이 들어가지 않는다(오류 이름뿐)", async () => {
    vi.stubGlobal("fetch", reply(409, { error: "conflict", note: { ...doc, text: "비밀 메모" } }));
    const e = (await fail(httpProgressApi.putNote("csrf", "내가 쓴 글", 1))) as unknown as Error;
    expect(e.message).toBe("Conflict");
    expect(JSON.stringify(e.message + e.name)).not.toContain("메모");
    expect(e.message).not.toContain("내가 쓴 글");
  });

  it.each([
    [401, "NotSignedIn"],
    [403, "Withdrawn"],
    [429, "RateLimited"],
    [400, "ProgressFailed"],
    [404, "ProgressFailed"],
    [413, "ProgressFailed"],
    [500, "ProgressFailed"],
  ])("저장 응답 %i → 오류 이름 %s", async (status, name) => {
    vi.stubGlobal("fetch", status === 429 || status === 413 ? vi.fn(async () => new Response(null, { status })) : reply(status, { error: "x" }));
    const e = await fail(httpProgressApi.putNote("csrf", "x", 0));
    expect([e?.name, e?.status]).toEqual([name, status]);
    const g = await fail(httpProgressApi.getNote("csrf"));
    expect([g?.name, g?.status]).toEqual([name, status]);
  });

  it("네트워크 오류는 ProgressFailed(상태 0): 화면이 백오프로 다시 시도한다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await fail(httpProgressApi.putNote("csrf", "x", 0))).toMatchObject({ name: "ProgressFailed", status: 0 });
  });
});
