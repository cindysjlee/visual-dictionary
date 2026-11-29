// 퀴즈 E2E 공용 준비(@quiz, @tabs): csrf의 draft 문제(content/quizzes/csrf.json)를 테스트 서버가 published처럼 내보내게 index.json과 문제 파일 응답을 바꿔 끼운다.
// 공개 빌드(dist-e2e)에는 draft 문제가 없고(검증기·빌드가 막는다) 개발 서버에는 있으므로, 두 실행 모두 같은 문제로 돌게 라우트로 맞춘다.
// 문제 내용은 실제 견본 파일을 그대로 읽는다(여기서 지어내지 않는다). version은 build-index의 builtQuiz와 같은 규칙(id:rev 해시 12자리)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { BuiltQuiz, QuizFile } from "../../packages/content-schema/src/quiz.ts";

const sample = (): QuizFile => JSON.parse(readFileSync(new URL("../../content/quizzes/csrf.json", import.meta.url), "utf8")) as QuizFile;
const versionOf = (ids: string[]) => createHash("sha256").update(ids.sort().join(",")).digest("hex").slice(0, 12);

export const QUIZ: BuiltQuiz = (() => {
  const f = sample();
  return { termId: f.termId, version: versionOf(f.questions.map((q) => `${q.id}:${q.rev}`)), questions: f.questions };
})();
export const Q = Object.fromEntries(QUIZ.questions.map((q) => [q.id, q])) as Record<string, BuiltQuiz["questions"][number]>;
/** 정답 보기 ID */
export const RIGHT = { "csrf-trust-cookie": "cookie", "csrf-token-why": "unreadable", "csrf-token-where": "on-server-receive" } as const;

type IndexItem = { id: string; quiz?: { count: number; version: string } };
/** index.json 응답의 용어 항목을 고쳐 돌려준다(테스트가 끝나는 중에 들어온 요청은 조용히 버린다) */
async function patchIndex(page: Page, edit: (t: IndexItem) => void, delayMs = 0) {
  await page.route("**/content/index.json", async (route) => {
    try {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs)); // 느린 네트워크 흉내
      const res = await route.fetch();
      const list = (await res.json()) as IndexItem[];
      list.forEach(edit);
      await route.fulfill({ response: res, json: list });
    } catch {
      await route.abort().catch(() => undefined);
    }
  });
}
/** 어느 용어에도 퀴즈가 없는 것처럼(개발 서버의 index.json에는 draft 문제가 있어 csrf에 quiz가 들어 있다) */
export const removeQuiz = (page: Page) =>
  patchIndex(page, (t) => {
    delete t.quiz;
  });

/** 한 용어만 퀴즈가 없는 것처럼(공개 빌드는 공개 용어가 모두 퀴즈가 있어, 문제 없는 용어의 탭 줄 없음을 볼 때 쓴다) */
export const removeQuizOf = (page: Page, id: string) =>
  patchIndex(page, (t) => {
    if (t.id === id) delete t.quiz;
  });

export type QuizRoutes = { failQuiz: boolean };
/** csrf에 quiz가 있는 것처럼 index.json과 /content/quizzes/csrf.json을 바꾼다. 반환 객체의 failQuiz를 켜면 문제 파일 요청이 500 */
export async function installQuiz(page: Page, quiz: BuiltQuiz = QUIZ, indexDelayMs = 0): Promise<QuizRoutes> {
  const state: QuizRoutes = { failQuiz: false };
  await patchIndex(
    page,
    (t) => {
      if (t.id === quiz.termId) t.quiz = { count: quiz.questions.length, version: quiz.version };
    },
    indexDelayMs,
  );
  await page.route(`**/content/quizzes/${quiz.termId}.json*`, (route) =>
    state.failQuiz ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fulfill({ contentType: "application/json", json: quiz }),
  );
  return state;
}

/** 가짜 로그인(가짜 인증 모의와 같은 방식: localStorage). 새로고침해도 유지된다 */
export const signIn = (page: Page, email = "quiz@example.com") =>
  page.addInitScript((e) => {
    localStorage.setItem("fake-auth-users", JSON.stringify({ [e]: { password: "abc12345", confirmed: true } }));
    localStorage.setItem("fake-auth-session", e);
  }, email);

/** 가짜 서버의 퀴즈 기록을 읽는다(없으면 null) */
export const storedQuiz = (page: Page, email = "quiz@example.com") =>
  page.evaluate(([e]) => (JSON.parse(localStorage.getItem("fake-quiz") ?? "{}") as Record<string, Record<string, unknown>>)[e!]?.csrf ?? null, [email]);

/** 가짜 서버에 퀴즈 기록을 미리 넣는다(첫 화면을 열기 전, 새로고침해도 한 번만) */
export const seedQuiz = (page: Page, record: unknown, email = "quiz@example.com") =>
  page.addInitScript(
    ([e, r]) => {
      if (!sessionStorage.getItem("seeded-quiz")) {
        localStorage.setItem("fake-quiz", JSON.stringify({ [e as string]: { csrf: r } }));
        sessionStorage.setItem("seeded-quiz", "1");
      }
    },
    [email, record] as const,
  );
