// 퀴즈 탭 E2E(@quiz, FR-QZ-02~07, docs/11 10.2·11·12): 가짜 API(features/progress/fake.ts)와 csrf의 견본 문제(quiz-fixture.ts)로 돈다.
// 보기는 위치가 아니라 보기 문장으로 고른다(화면에서 섞이므로)
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Q, QUIZ, RIGHT, installQuiz, removeQuizOf, seedQuiz, signIn, storedQuiz } from "./quiz-fixture.ts";

const tag = { tag: ["@quiz", "@csrf"] };
const URL_QUIZ = "/terms/csrf?tab=quiz";
const panel = (page: Page) => page.locator("#term-panel-quiz");
const text = (qid: string, choice: string) => Q[qid]!.choices.find((c) => c.id === choice)!.text;
const pick = (page: Page, qid: string, choice: string) => page.getByRole("radio", { name: text(qid, choice), exact: true }).check();
const saveLine = (page: Page) => panel(page).locator(".la-quiz-save"); // 저장 상태 줄(화면 읽기용 알림과 글이 겹쳐 getByText로는 둘이 잡힌다)
const submit = (page: Page) => page.getByRole("button", { name: "제출", exact: true });
const ids = Object.keys(RIGHT) as (keyof typeof RIGHT)[];

/** 문 1·2는 정답, 문 3은 오답(on-link-open)으로 모두 고른다 */
async function solve(page: Page, wrongLast = true) {
  await pick(page, "csrf-trust-cookie", "cookie");
  await pick(page, "csrf-token-why", "unreadable");
  await pick(page, "csrf-token-where", wrongLast ? "on-link-open" : "on-server-receive");
}
async function open(page: Page, login = true) {
  await installQuiz(page);
  if (login) await signIn(page);
  await page.addInitScript(() => Object.assign(globalThis, { __noPageTurn: true }));
  await page.goto(URL_QUIZ);
}
const record = (over: Record<string, unknown> = {}) => ({
  termId: "csrf",
  version: QUIZ.version,
  score: 2,
  total: 3,
  submittedAt: "2026-11-20T09:00:00.000Z",
  answers: [
    { q: "csrf-trust-cookie", rev: 1, choice: "cookie", correct: true },
    { q: "csrf-token-why", rev: 1, choice: "drop-cookie", correct: false },
    { q: "csrf-token-where", rev: 1, choice: "on-server-receive", correct: true },
  ],
  ...over,
});

test("비로그인 맛보기: 문 1만 풀리고 정답·해설까지 보이며, 나머지는 문장이 DOM에 없고 화면 읽기에는 안내만 읽힌다(저장 안 함)", tag, async ({ page }) => {
  await open(page, false);
  await expect(panel(page).getByRole("radio")).toHaveCount(4); // 문 1의 보기뿐
  await expect(panel(page).getByRole("group")).toHaveCount(1);
  // 가린 문제의 문장은 어디에도 없다
  for (const id of ["csrf-token-why", "csrf-token-where"]) await expect(page.getByText(Q[id]!.stem)).toHaveCount(0);
  await expect(panel(page).locator(".la-quiz-ghost")).toHaveAttribute("aria-hidden", "true");
  await expect(panel(page).locator(".la-quiz-ghost")).toHaveAttribute("inert", "");
  const tree = await panel(page).ariaSnapshot(); // 화면 읽기 프로그램이 보는 트리
  expect(tree).toContain("로그인하면 퀴즈를 풀 수 있어요");
  expect(tree).toContain("로그인");
  expect(tree).toContain("회원가입");
  expect(tree).not.toContain(Q["csrf-token-why"]!.stem.slice(0, 10));
  await expect(panel(page).getByRole("link", { name: "로그인" })).toHaveAttribute("href", /\/auth\/login\?next=%2Fterms%2Fcsrf%3Ftab%3Dquiz/);
  // 풀고 정답 확인
  await expect(panel(page).getByRole("button", { name: "정답 확인" })).toBeDisabled();
  await pick(page, "csrf-trust-cookie", "password");
  await panel(page).getByRole("button", { name: "정답 확인" }).click();
  await expect(panel(page).getByText("정답 해설")).toBeVisible();
  await expect(panel(page).locator(".la-quiz-verdict.is-no")).toBeVisible();
  await expect(panel(page).getByText(Q["csrf-trust-cookie"]!.explanation.slice(0, 20))).toBeVisible();
  expect(await storedQuiz(page)).toBeNull(); // 저장하지 않는다
  expect(await page.evaluate(() => localStorage.getItem("fake-quiz"))).toBeNull();
});

test("로그인·미응시: 보기 4개(섞임)·모두 고르면 제출 켜짐·제출하면 점수·맞음/틀림·해설이 보이고 보기 ID로 한 번 저장된다", tag, async ({ page }) => {
  await open(page);
  await expect(panel(page).getByRole("group")).toHaveCount(3);
  await expect(panel(page).getByRole("radio")).toHaveCount(12);
  await expect(submit(page)).toBeDisabled();
  await pick(page, "csrf-trust-cookie", "cookie");
  await pick(page, "csrf-token-why", "unreadable");
  await expect(submit(page)).toBeDisabled(); // 하나가 남았다
  await expect(panel(page).getByText("3문제 중 2문제 골랐어요")).toBeVisible();
  await pick(page, "csrf-token-where", "on-link-open");
  await expect(submit(page)).toBeEnabled();
  expect(await storedQuiz(page)).toBeNull(); // 풀이 중에는 저장하지 않는다
  await submit(page).click();
  await expect(panel(page).getByRole("heading", { name: "3문제 중 2문제 맞았어요" })).toBeFocused(); // 결과 제목으로 초점
  await expect(saveLine(page)).toContainText("기록을 저장했어요.");
  await expect(panel(page).locator(".la-quiz-verdict.is-ok")).toHaveCount(2);
  await expect(panel(page).locator(".la-quiz-verdict.is-no")).toHaveCount(1);
  await expect(panel(page).getByText("내 답")).toHaveCount(3);
  await expect(panel(page).getByText("정답", { exact: true })).toHaveCount(3);
  await expect(panel(page).getByText("정답 해설")).toHaveCount(3);
  await expect(panel(page).getByText("왜 틀렸나")).toHaveCount(9);
  await expect(panel(page).getByRole("status")).toContainText("3문제 중 2문제 맞았어요."); // 화면 읽기 알림
  const saved = (await storedQuiz(page)) as { answers: { q: string; choice: string; correct: boolean }[]; score: number; total: number; version: string };
  expect(saved.version).toBe(QUIZ.version);
  expect(saved.score).toBe(2);
  expect(saved.total).toBe(3);
  // 저장되는 것은 보기 ID(순번이 아니다)
  expect(saved.answers.map((a) => [a.q, a.choice, a.correct])).toEqual([
    ["csrf-trust-cookie", "cookie", true],
    ["csrf-token-why", "unreadable", true],
    ["csrf-token-where", "on-link-open", false],
  ]);
});

test("보기 순서는 풀 때마다 섞이지만 풀이 안에서는 고정이다", tag, async ({ page }) => {
  await open(page);
  await expect(panel(page).getByRole("group")).toHaveCount(3);
  const order = () => panel(page).getByRole("group").first().getByRole("radio").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join(","));
  const first = await order();
  await pick(page, "csrf-trust-cookie", "cookie"); // 다시 그려도 그대로
  expect(await order()).toBe(first);
  const seen = new Set([first]);
  for (let i = 0; i < 7; i++) {
    await page.reload();
    await expect(panel(page).getByRole("group")).toHaveCount(3);
    seen.add(await order());
  }
  expect(seen.size).toBeGreaterThan(1);
});

test("지난 기록: 다시 오면 틀린 문제·내 답·정답·해설이 보이고 점수와 푼 날짜가 있다", tag, async ({ page }) => {
  await seedQuiz(page, record());
  await open(page);
  await expect(panel(page).getByRole("heading", { name: "지난 기록: 3문제 중 2문제 맞았어요" })).toBeVisible();
  await expect(panel(page).getByText("11월 20일에 풀었어요.")).toBeVisible();
  await expect(panel(page).locator(".la-quiz-verdict.is-no")).toHaveCount(1);
  const wrong = panel(page).locator("article", { hasText: Q["csrf-token-why"]!.stem });
  await expect(wrong.locator(".la-quiz-choice", { hasText: text("csrf-token-why", "drop-cookie") })).toContainText("내 답"); // ID로 찾아 붙는다
  await expect(wrong.locator(".la-quiz-choice", { hasText: text("csrf-token-why", "unreadable") })).toContainText("정답");
  await expect(wrong.getByText(Q["csrf-token-why"]!.explanation.slice(0, 20))).toBeVisible();
  await expect(panel(page).getByText("문제가 바뀌었어요")).toHaveCount(0);
});

test("다시 풀기: 누른 순간 기록은 그대로이고, 풀다 나가도 남으며, 새로 제출하면 덮어쓴다", tag, async ({ page }) => {
  await seedQuiz(page, record());
  await open(page);
  const before = JSON.stringify(await storedQuiz(page));
  await panel(page).getByRole("button", { name: "다시 풀기" }).click();
  await expect(panel(page).getByText(/새로 제출하면 지난 기록\(2\/3, 11월 20일\)이 바뀌어요/)).toBeVisible();
  await expect(panel(page).getByRole("radio", { checked: true })).toHaveCount(0); // 답이 빈 문제들
  expect(JSON.stringify(await storedQuiz(page))).toBe(before);
  await pick(page, "csrf-trust-cookie", "password"); // 풀다가
  await page.reload(); // 나간다
  await expect(panel(page).getByRole("heading", { name: "지난 기록: 3문제 중 2문제 맞았어요" })).toBeVisible();
  expect(JSON.stringify(await storedQuiz(page))).toBe(before);
  // [지난 기록 보기]로 돌아갈 수 있다
  await panel(page).getByRole("button", { name: "다시 풀기" }).click();
  await panel(page).getByRole("button", { name: "지난 기록 보기" }).click();
  await expect(panel(page).getByRole("heading", { name: /지난 기록/ })).toBeVisible();
  // 새로 다 풀어 제출하면 덮어쓴다
  await panel(page).getByRole("button", { name: "다시 풀기" }).click();
  await solve(page, false);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("기록을 저장했어요.");
  const after = (await storedQuiz(page)) as { score: number; submittedAt: string };
  expect(after.score).toBe(3);
  expect(after.submittedAt).not.toBe("2026-11-20T09:00:00.000Z");
});

test("풀다가 나가면(다른 쪽으로 이동) 저장되지 않는다", tag, async ({ page }) => {
  await open(page);
  await pick(page, "csrf-trust-cookie", "cookie");
  await pick(page, "csrf-token-why", "unreadable");
  await page.goto("/terms");
  await page.goto(URL_QUIZ);
  expect(await storedQuiz(page)).toBeNull();
  await expect(panel(page).getByText("3문제 중 0문제 골랐어요")).toBeVisible();
});

test("퀴즈를 푸는 중 다른 탭에 갔다 돌아와도 고른 답이 남는다(패널을 지우지 않고 숨김)", tag, async ({ page }) => {
  await open(page);
  await pick(page, "csrf-trust-cookie", "cookie");
  await page.getByRole("tab", { name: "설명" }).click();
  await page.getByRole("tab", { name: "퀴즈" }).click();
  await expect(page.getByRole("radio", { name: text("csrf-trust-cookie", "cookie"), exact: true })).toBeChecked();
});

test("저장 실패(500)·요청 제한(429)·로그인 풀림(401): 결과는 그대로 보이고 [다시 저장]이 같은 답을 저장한다", tag, async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("fake-quiz-fail", "500"));
  await solve(page);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("기록을 저장하지 못했어요.");
  await expect(panel(page).getByRole("heading", { name: "3문제 중 2문제 맞았어요" })).toBeVisible(); // 결과는 그대로
  expect(await storedQuiz(page)).toBeNull();
  // 429
  await page.evaluate(() => localStorage.setItem("fake-quiz-fail", "429"));
  await panel(page).getByRole("button", { name: "다시 저장" }).click();
  await expect(saveLine(page)).toContainText("요청이 많아 저장하지 못했어요. 잠시 후 다시 시도해 주세요");
  // 401: 다시 로그인 안내(저장 버튼 대신 로그인 링크)
  await page.evaluate(() => localStorage.setItem("fake-quiz-fail", "401"));
  await panel(page).getByRole("button", { name: "다시 저장" }).click();
  await expect(saveLine(page)).toContainText("로그인이 풀렸어요");
  await expect(panel(page).getByRole("link", { name: "로그인" })).toBeVisible();
  // 403: 탈퇴 안내
  await page.evaluate(() => localStorage.setItem("fake-quiz-fail", "403"));
  await page.getByRole("button", { name: "다시 풀기" }).click();
  await solve(page);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("탈퇴한 계정이라 기록을 저장할 수 없어요.");
  // 복구되면 같은 답이 저장된다
  await page.evaluate(() => localStorage.removeItem("fake-quiz-fail"));
  await page.evaluate(() => localStorage.setItem("fake-quiz-fail", "offline"));
  await page.evaluate(() => localStorage.removeItem("fake-quiz-fail"));
  await page.getByRole("button", { name: "다시 풀기" }).click();
  await solve(page);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("기록을 저장했어요.");
  expect(((await storedQuiz(page)) as { score: number }).score).toBe(2);
});

test("문제 파일 불러오기 실패: 안내와 [다시 불러오기], 다시 누르면 문제가 보인다", tag, async ({ page }) => {
  const routes = await installQuiz(page);
  routes.failQuiz = true;
  await signIn(page);
  await page.goto(URL_QUIZ);
  await expect(panel(page).getByText("문제를 불러오지 못했어요.")).toBeVisible();
  routes.failQuiz = false;
  await panel(page).getByRole("button", { name: "다시 불러오기" }).click();
  await expect(panel(page).getByRole("group")).toHaveCount(3);
});

test("지난 기록을 불러오지 못해도(API 장애) 풀 수 있고 안내가 있다", tag, async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("fake-progress-fail", "1"));
  await page.reload();
  await expect(panel(page).getByText("지난 기록을 불러오지 못했어요.")).toBeVisible();
  await expect(panel(page).getByRole("group")).toHaveCount(3);
  await page.evaluate(() => localStorage.removeItem("fake-progress-fail"));
  await panel(page).getByRole("button", { name: "다시 불러오기" }).click();
  await expect(panel(page).getByText("지난 기록을 불러오지 못했어요.")).toHaveCount(0);
});

test("문제가 바뀐 경우: 바뀐 문제·없어진 문제·새 문제를 나눠 안내하고, 점수는 바뀌기 전 기준", tag, async ({ page }) => {
  await seedQuiz(
    page,
    record({
      version: "aaaaaaaaaaaa",
      answers: [
        { q: "csrf-trust-cookie", rev: 1, choice: "cookie", correct: true }, // 같음
        { q: "csrf-token-why", rev: 9, choice: "unreadable", correct: true }, // 바뀐 문제(rev가 다르다)
        { q: "csrf-gone", rev: 1, choice: "x", correct: false }, // 없어진 문제
      ], // csrf-token-where는 기록에 없다 → 새 문제
      score: 2,
      total: 3,
    }),
  );
  await open(page);
  await expect(panel(page).getByText("문제가 바뀌었어요. 다시 풀면 새 기록으로 바뀌어요. 없어진 문제 1개.")).toBeVisible();
  await expect(panel(page).getByText(/바뀌기 전 문제 기준 점수/)).toBeVisible();
  await expect(panel(page).getByText("지난번에 푼 뒤 고쳐진 문제예요. 지난 답은 보여 드릴 수 없어요.")).toBeVisible();
  await expect(panel(page).getByText("새 문제예요. 아직 푼 기록이 없어요.")).toBeVisible();
  await expect(panel(page).locator("article", { hasText: Q["csrf-trust-cookie"]!.stem }).getByText("정답 해설")).toBeVisible(); // 같은 문제는 기록 그대로
  await expect(panel(page).getByRole("button", { name: "다시 풀기" })).toBeVisible();
});

test("퀴즈는 완독·진행률과 별개: 풀어도 읽음 기록이 생기지 않는다", tag, async ({ page }) => {
  await open(page);
  await solve(page);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("기록을 저장했어요.");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fake-progress") ?? "{}")["quiz@example.com"]?.csrf ?? null)).toBeNull();
});

test("키보드만으로: 방향키로 보기를 옮기고 Space로 고르고 제출까지", tag, async ({ page }) => {
  await open(page);
  const groups = panel(page).getByRole("group");
  for (let i = 0; i < 3; i++) {
    const first = groups.nth(i).getByRole("radio").first();
    await first.focus();
    await page.keyboard.press("Space"); // 첫 보기 선택
    await page.keyboard.press("ArrowDown"); // 다음 보기로 옮기며 고른다(라디오 그룹)
    await expect(groups.nth(i).getByRole("radio", { checked: true })).toHaveCount(1);
  }
  await submit(page).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page).getByRole("heading", { name: /3문제 중 \d문제 맞았어요/ })).toBeFocused();
  // 결과 뒤 [다시 풀기]도 키보드로
  await panel(page).getByRole("button", { name: "다시 풀기" }).focus();
  await page.keyboard.press("Enter");
  await expect(submit(page)).toBeDisabled();
});

test("공개 문제가 없는 용어에는 퀴즈 탭이 없고 ?tab=quiz도 설명이다", tag, async ({ page }) => {
  // 공개 용어는 모두 공개 문제가 있어(공개 빌드 index.json), 한 용어만 quiz를 뺀 것으로 둔다(문제 없는 priority-inversion은 draft 용어라 공개 빌드에 없다)
  await removeQuizOf(page, "sql-injection");
  await page.goto("/terms/sql-injection?tab=quiz");
  await expect(page.locator("#term-def")).toBeVisible();
  await expect(page.getByRole("tab", { name: "퀴즈" })).toHaveCount(0);
  await expect(page.locator("#term-panel-quiz")).toHaveCount(0);
});

test("390px: 보기 한 열·누르는 높이 44px 이상·가로 스크롤 없음", tag, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(panel(page).getByRole("group")).toHaveCount(3);
  const rows = await panel(page).locator(".la-quiz-choice").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
  expect(rows.length).toBe(12);
  for (const r of rows) {
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.right).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await solve(page);
  await submit(page).click();
  await expect(saveLine(page)).toContainText("기록을 저장했어요.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성(${colorScheme}): 맛보기·푸는 중·결과·지난 기록 화면에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const axe = async () => {
      const result = await new AxeBuilder({ page }).include("#term-panel-quiz").analyze();
      expect(result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.length}곳`)).toEqual([]);
    };
    // 비로그인 맛보기(+정답 확인 뒤)
    await installQuiz(page);
    await page.addInitScript(() => Object.assign(globalThis, { __noPageTurn: true }));
    await page.goto(URL_QUIZ);
    await expect(panel(page).getByRole("group")).toHaveCount(1);
    await axe();
    await pick(page, "csrf-trust-cookie", "password");
    await panel(page).getByRole("button", { name: "정답 확인" }).click();
    await axe();
    // 로그인: 푸는 중 → 결과 → 지난 기록
    await signIn(page);
    await page.goto(URL_QUIZ);
    await expect(panel(page).getByRole("group")).toHaveCount(3);
    await axe();
    await solve(page);
    await submit(page).click();
    await expect(saveLine(page)).toContainText("기록을 저장했어요.");
    await axe();
    await page.reload();
    await expect(panel(page).getByRole("heading", { name: /지난 기록/ })).toBeVisible();
    await axe();
  });
}

test("ids 상수와 견본 파일이 일치한다(문제 ID는 바꾸지 않는다)", tag, () => {
  expect(QUIZ.questions.map((q) => q.id)).toEqual(ids);
});
