// 첫 화면(랜딩 / · /about) E2E(@landing): 처음 온 사람의 입구, 좁은 화면의 첫 화면, 完 도장 설명의 위치, 로그인 전 표지, "3D" 문구. 로그인 후 도장 동작은 바뀌지 않았음을 함께 본다
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./quiz-fixture.ts";

const tag = { tag: ["@landing", "@first-screen"] };
const EMAIL = "landing@example.com";
const entry = (page: Page) => page.locator(".la-entry");
const sense = (page: Page) => page.locator(".la-sense-block");

/** 용어 수는 색인에서 읽는다(초안 포함 실행에서는 초안 용어가 더해져 달라진다) */
const termCount = async (page: Page) => ((await (await page.request.get("/content/index.json")).json()) as unknown[]).length;

async function open(page: Page, path = "/") {
  await page.goto(path);
  await expect(page.locator(".la-fig .la-fig-modes")).toBeVisible(); // 그림 1(예시 용어)까지 그려진 뒤
  await expect(page.locator(".la-index .term-card").first()).toBeVisible();
}

test("입구: 'CSRF부터 보기'(예시 용어의 용어 쪽)와 '학습 경로 보기'가 첫 화면에 보이고, 눌러 가면 거기에 도착한다", tag, async ({ page }) => {
  await open(page);
  const primary = page.getByRole("link", { name: "CSRF부터 보기" });
  const paths = page.getByRole("link", { name: "학습 경로 보기" });
  await expect(primary).toHaveAttribute("href", "/terms/csrf");
  await expect(paths).toHaveAttribute("href", "/terms");
  await expect(primary).toBeInViewport();
  await expect(paths).toBeInViewport();
  const note = page.locator(".la-signup-note");
  await expect(note).toContainText(`용어 ${await termCount(page)}개 모두 로그인 없이 볼 수 있어요`);
  await expect(note.getByRole("link", { name: "회원가입" })).toHaveAttribute("href", "/auth/signup");

  await paths.click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "처음이라면 이 순서로" })).toBeVisible(); // 학습 경로가 색인 맨 위에 있다
  await page.goBack();
  await expect(primary).toBeVisible();
  await primary.click();
  await expect(page).toHaveURL(/\/terms\/csrf$/);
  await expect(page.getByRole("heading", { level: 1, name: "CSRF" })).toBeVisible();
});

test("完 도장 설명은 첫 화면의 앞쪽(표제어·입구·풀이)에 없고, 아래 책갈피 구역으로 미뤘다. 사전 형식(「명사」·①②③)은 그대로", tag, async ({ page }) => {
  await open(page);
  for (const area of [entry(page), sense(page)]) {
    const text = (await area.innerText()) ?? "";
    expect(text).not.toContain("完");
    expect(text).not.toContain("도장");
  }
  await expect(sense(page).locator(".la-pos")).toHaveText("「명사」");
  await expect(sense(page).locator(".la-senses > li")).toHaveCount(3);
  await expect(page.locator(".la-bookmark")).toContainText("完 도장"); // 설명은 뒤에서
  await expect(page.locator(".la-bookmark").getByRole("heading", { name: "읽은 만큼 完 도장이 쌓이는 사전" })).toBeVisible();
});

test("문구: 한 줄 소개는 '그림'이고, 3D는 용어 쪽에서 나온다고 알린다(그림 1은 손으로 그린 맛보기). 공유 미리보기 문구와 같은 말", tag, async ({ page }) => {
  await open(page);
  await expect(page.locator(".la-gloss")).toHaveText("단계별 그림으로 보는 보안·CS 용어 사전");
  const senses = sense(page);
  await expect(senses).toContainText("그림 1은 손으로 그린 맛보기");
  await expect(senses).toContainText("각 용어 쪽에서는 같은 흐름을 3D 장면으로 돌려 볼 수 있다");
  await expect(senses).not.toContainText("단계별 3D 장면으로 풀어"); // 실제 데모(손그림)와 어긋나던 옛 표현
  await expect(page.locator(".la-fig figcaption").getByRole("link", { name: "CSRF 용어" })).toHaveAttribute("href", "/terms/csrf"); // → 3D 장면
  await expect(page.locator(".la-fig figcaption")).toContainText("3D 장면");
  // 링크 미리보기(og·twitter) 문구도 같은 말: 그림 + 3D 장면
  for (const sel of ['property="og:description"', 'name="twitter:description"']) {
    const content = (await page.locator(`head meta[${sel}]`).getAttribute("content"))!;
    expect(content, sel).toContain("단계별 그림");
    expect(content, sel).toContain("3D 장면");
  }
});

test("로그인 전: 색인에 完 도장·책갈피·'미리보기' 표지가 없고, 예시는 맨 아래 장부 구역에서 '예시'라고 밝힌다", tag, async ({ page }) => {
  await open(page);
  const index = page.locator(".la-index");
  await expect(index.locator(".la-seal-mark")).toHaveCount(0);
  await expect(index.locator(".la-resume")).toHaveCount(0);
  await expect(index.locator(".la-preview")).toHaveCount(0);
  await expect(index).not.toContainText("미리보기");
  await expect(index).toContainText(`가나다순 ${await termCount(page)}개, 모두 로그인 없이 볼 수 있다.`);
  const root = (await page.locator("#root").innerText()) ?? "";
  expect(root).not.toContain("미리보기"); // 화면 어디에도 "미리보기" 표지가 남지 않는다(링크 미리보기 메타는 화면 글자가 아니다)
  const ledger = page.locator(".la-bookmark figcaption");
  await expect(ledger).toContainText("예시 (내 기록이 아니에요)");
  await expect(ledger).toContainText("예를 들어");
  await expect(page.locator(".la-bookmark")).toContainText("(예시)");
});

test("로그인 후(/about): 실제 기록의 完 도장·분야별 진행률·'내 단어장 보기'는 그대로 동작한다", tag, async ({ page }) => {
  await signIn(page, EMAIL);
  await page.addInitScript(
    ([e]) => localStorage.setItem("fake-progress", JSON.stringify({ [e as string]: { csrf: { termId: "csrf", read: true, source: "manual", updatedAt: "2026-01-01T09:00:00.000Z" } } })),
    [EMAIL] as const,
  );
  await open(page, "/about");
  const index = page.locator(".la-index");
  await expect(index.locator(".la-seal-mark")).toHaveCount(1); // 내가 완독한 CSRF만
  await expect(index.locator(".la-seal-mark").first()).toHaveAttribute("title", /완독, 2026년 1월 1일/);
  await expect(index).toContainText("完 도장은 내가 끝까지 읽은 용어다");
  await expect(index.locator(".la-preview")).toHaveCount(0);
  await expect(page.locator(".la-bookmark figcaption")).toContainText("분야별 진행률");
  await expect(page.locator(".la-signup-note").getByRole("link", { name: "내 단어장 보기" })).toHaveAttribute("href", "/me");
  await expect(page.getByRole("link", { name: "CSRF부터 보기" })).toBeVisible();
});

test("390×844: 이름이 세 번 반복되지 않고, 한 줄 소개가 '보안·CS'에서 갈라지지 않으며, 입구와 데모가 첫 화면에 보인다", tag, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator(".la-runhead-name")).toBeHidden(); // 상단바 로고·표제어와 세 번 반복되던 이름
  await expect(page.locator(".la-guide")).toBeHidden();
  await expect(page.locator(".la-headword")).toBeVisible();
  expect(await page.locator(".la-nobr").evaluate((el) => el.getClientRects().length)).toBe(1); // "보안·CS"가 한 줄에
  expect(await page.locator(".la-gloss").evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)))).toBeLessThanOrEqual(2);
  await expect(page.getByRole("link", { name: "CSRF부터 보기" })).toBeInViewport();
  await expect(page.locator(".la-fig-modes")).toBeInViewport(); // 데모(그림 1)의 장면 고르기가 스크롤 없이 보인다
  await expect(page.locator(".la-fig svg").first()).toBeInViewport({ ratio: 0.2 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // 순서: 표제어·입구 → 그림 1 → 풀이
  const tops = await page.evaluate(() => ["la-entry", "la-fig", "la-sense-block"].map((c) => Math.round(document.querySelector(`.${c}`)!.getBoundingClientRect().top)));
  expect(tops[0]!).toBeLessThan(tops[1]!);
  expect(tops[1]!).toBeLessThan(tops[2]!);
});

test("320×568: 입구 버튼이 첫 화면에 보이고 데모는 한 번 내려 보면 시작이 보인다(가로 넘침 없음)", tag, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await expect(page.getByRole("link", { name: "CSRF부터 보기" })).toBeInViewport();
  const figTop = await page.locator(".la-fig").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  expect(figTop, "데모가 첫 화면 높이의 1.4배 안에서 시작").toBeLessThan(568 * 1.4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("1280px: 왼쪽에 표제어·입구·풀이, 오른쪽에 그림 1(두 줄 격자)", tag, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const r = await page.evaluate(() => {
    const box = (c: string) => document.querySelector(`.${c}`)!.getBoundingClientRect();
    const e = box("la-entry"), f = box("la-fig"), s = box("la-sense-block");
    return { entryRight: e.right, entryLeft: e.left, entryBottom: e.bottom, figLeft: f.left, senseLeft: s.left, senseTop: s.top };
  });
  expect(r.figLeft).toBeGreaterThan(r.entryRight - 1); // 그림은 오른쪽 칸
  expect(Math.abs(r.senseLeft - r.entryLeft)).toBeLessThan(2); // 풀이는 표제어 아래, 같은 칸
  expect(r.senseTop).toBeGreaterThanOrEqual(r.entryBottom - 1);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성(${colorScheme}): 첫 화면(로그인 전 390px, 로그인 후 /about)에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const severe = async () => (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
    expect(await severe()).toEqual([]);
    await signIn(page, EMAIL);
    await open(page, "/about");
    expect(await severe()).toEqual([]);
  });
}
