// 내 단어장의 퀴즈 점수 E2E(@quiz, FR-QZ-08, docs/11 10.4): 가짜 API와 csrf 견본 문제(quiz-fixture.ts)로 돈다
import { expect, test } from "@playwright/test";
import { QUIZ, installQuiz, seedQuiz, signIn } from "./quiz-fixture.ts";

const tag = { tag: ["@quiz", "@csrf"] };
const record = () => ({
  termId: "csrf",
  version: "",
  score: 2,
  total: 3,
  submittedAt: "2026-11-20T09:00:00.000Z",
  answers: [
    { q: "csrf-trust-cookie", rev: 1, choice: "cookie", correct: true },
    { q: "csrf-token-why", rev: 1, choice: "drop-cookie", correct: false },
    { q: "csrf-token-where", rev: 1, choice: "on-server-receive", correct: true },
  ],
});

test("내 단어장: 퀴즈를 푼 용어에만 점수가 보이고, 기록의 문제 버전이 다르면 \"문제 바뀜\"", tag, async ({ page }) => {
  await installQuiz(page);
  await signIn(page);
  await seedQuiz(page, { ...record(), version: QUIZ.version });
  await page.goto("/me");
  const csrf = page.locator("li", { has: page.getByRole("link", { name: "CSRF", exact: false }) }).first();
  await expect(csrf.locator(".la-quiz-mark")).toContainText("퀴즈 2/3");
  await expect(csrf.locator(".la-quiz-mark .visually-hidden")).toHaveText("퀴즈 3문제 중 2문제 맞음");
  await expect(page.locator(".la-quiz-mark")).toHaveCount(1); // 풀지 않은 용어에는 없다
  await expect(csrf.locator(".la-quiz-mark")).not.toContainText("문제 바뀜");
  // 버전이 다른 기록
  await page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("fake-quiz")!) as Record<string, Record<string, { version: string }>>;
    all["quiz@example.com"]!.csrf!.version = "bbbbbbbbbbbb";
    localStorage.setItem("fake-quiz", JSON.stringify(all));
  });
  await page.reload();
  await expect(page.locator(".la-quiz-mark")).toContainText("퀴즈 2/3 · 문제 바뀜");
});

