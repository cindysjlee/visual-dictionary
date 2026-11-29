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
