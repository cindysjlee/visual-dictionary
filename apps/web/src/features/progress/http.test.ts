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
