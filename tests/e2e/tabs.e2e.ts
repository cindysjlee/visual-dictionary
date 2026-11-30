// 용어 쪽 탭 E2E(@tabs, FR-DTL-06, docs/11 3절): 설명 / 퀴즈 / 노트. 퀴즈 탭은 문제가 있는 용어에만(csrf는 quiz-fixture.ts로 문제가 있게 한다), 노트 탭은 공개 스위치(NOTES_ENABLED)가 켜져 있어 모든 용어에 있다.
// 노트가 꺼진 운영 모양은 __noNotes(테스트 빌드 전용, 운영 빌드에는 없음: check:bundle)로 만든다.
// 전환·주소 반영·뒤로 가기·새로고침·방향키(초점만)·Enter/Space 고르기·잘못된 값·차례·재생 유지와 일시정지·숨은 사이 완독 없음·탭이 하나일 때·390px·axe
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { installQuiz, removeQuiz, removeQuizOf } from "./quiz-fixture.ts";

const tag = { tag: "@tabs" };
// 책장 넘김(0.9초 동안 두 쪽이 겹침)은 "책장 넘김" 테스트에서만 켠다. 나머지는 바로 바뀌어 위치 검사가 안정적이다
test.beforeEach(async ({ page }, info) => {
  if (!info.title.includes("책장 넘김")) await page.addInitScript(() => Object.assign(globalThis, { __noPageTurn: true }));
  // csrf에 퀴즈 문제가 있는 것처럼(퀴즈 탭이 보이게). 탭이 설명 하나뿐인 운영 모양 테스트만 빼고
  // 운영 모양 테스트는 실제 index.json 그대로(라우트 없음), 하나뿐이면 테스트는 퀴즈를 지운 index.json, 나머지는 csrf에 퀴즈 3문제가 있는 index.json
  if (info.title.startsWith("운영 모양")) return; // 제목이 "운영 모양"으로 시작하는 테스트만(실제 index.json 그대로)
  await (info.title.includes("하나뿐이면") ? removeQuiz(page) : installQuiz(page));
});
const translucent = (bg: string) => bg.includes("/") || bg.includes("rgba"); // 알파가 있는 색인지
const ID = "csrf";
const tablist = (page: Page) => page.getByRole("tablist", { name: "용어 쪽 보기" });
const tab = (page: Page, name: string) => tablist(page).getByRole("tab", { name, exact: true });
const panel = (page: Page, t: "explain" | "quiz" | "note") => page.locator(`#term-panel-${t}`);
const toc = (page: Page) => page.getByRole("navigation", { name: "이 페이지 목차" });
const player = (page: Page) => page.getByRole("region", { name: "애니메이션 플레이어" });
const playButton = (page: Page) => player(page).locator(".play-btn");
const currentStep = (page: Page) => player(page).locator('.step-seg-btn[aria-current="step"]');

async function open(page: Page, query = "") {
  await page.goto(`/terms/${ID}${query}`);
  await expect(tablist(page)).toBeVisible();
  await expect(tab(page, "퀴즈")).toBeVisible(); // 퀴즈 탭은 index.json을 받은 뒤에 생긴다: 그 뒤에 시작해야 탭 순서가 안정적이다
}
async function expectSelected(page: Page, name: "설명" | "퀴즈" | "노트") {
  for (const n of ["설명", "퀴즈", "노트"]) {
    await expect(tab(page, n)).toHaveAttribute("aria-selected", String(n === name));
    await expect(tab(page, n)).toHaveAttribute("tabindex", n === name ? "0" : "-1"); // roving tabindex: 고른 탭만 Tab으로 들어온다
  }
}

test("탭 3개: 기본은 설명이고, 고르면 주소·패널·차례가 바뀐다(설명으로 돌아오면 매개변수 없음)", tag, async ({ page }) => {
  await open(page);
  await expectSelected(page, "설명");
  await expect(panel(page, "explain")).toBeVisible();
  await expect(panel(page, "explain")).toHaveAttribute("role", "tabpanel");
  await expect(panel(page, "explain")).toHaveAttribute("aria-labelledby", "term-tab-explain");
  await expect(tab(page, "설명")).toHaveAttribute("aria-controls", "term-panel-explain");
  await expect(toc(page)).toBeVisible(); // 1440px: 왼쪽 세로 차례
  const pageLeft = await page.locator(".la-term-page").evaluate((el) => el.getBoundingClientRect().left);

  await tab(page, "퀴즈").click();
  await expect(page).toHaveURL(new RegExp(`/terms/${ID}\\?tab=quiz$`));
  await expectSelected(page, "퀴즈");
  await expect(panel(page, "quiz")).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "퀴즈" })).toBeVisible();
  await expect(panel(page, "explain")).toBeHidden();
  await expect(toc(page)).toHaveCount(0); // 차례는 설명 탭에서만
  await expect(page.getByRole("heading", { level: 1, name: "CSRF" })).toBeVisible(); // 머리는 늘 보인다
  // 차례가 없어도 본문은 같은 칸(옆으로 움직이지 않는다)
  expect(await page.locator(".la-term-page").evaluate((el) => el.getBoundingClientRect().left)).toBeCloseTo(pageLeft, 0);

  await tab(page, "노트").click();
  await expect(page).toHaveURL(new RegExp(`/terms/${ID}\\?tab=note$`));
  await expect(panel(page, "note")).toBeVisible();
  await expect(panel(page, "quiz")).toBeHidden();

  await tab(page, "설명").click();
  await expect(page).toHaveURL(new RegExp(`/terms/${ID}$`));
  await expectSelected(page, "설명");
  await expect(toc(page)).toBeVisible();
});

test("뒤로·앞으로 가기는 탭 기록을 따르고, 처음 화면까지 돌아간다", tag, async ({ page }) => {
  await page.goto("/terms");
  await open(page);
  await tab(page, "퀴즈").click();
  await expect(page).toHaveURL(/\?tab=quiz$/);
  await tab(page, "노트").click();
  await expect(page).toHaveURL(/\?tab=note$/);

  await page.goBack();
  await expect(page).toHaveURL(/\?tab=quiz$/);
  await expectSelected(page, "퀴즈");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/terms/${ID}$`));
  await expectSelected(page, "설명");
  await expect(panel(page, "explain")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\?tab=quiz$/);
  await expectSelected(page, "퀴즈");
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/); // 탭 기록 다음은 원래 앞 화면
});

test("새로고침해도 고른 탭이 그대로다", tag, async ({ page }) => {
  await open(page, "?tab=note");
  await expectSelected(page, "노트");
  await expect(panel(page, "note")).toBeVisible();
  await page.reload();
  await expect(tablist(page)).toBeVisible();
  await expectSelected(page, "노트");
  await expect(panel(page, "note")).toBeVisible();
  await expect(panel(page, "explain")).toBeHidden();
});

test("알 수 없는 탭 값은 설명으로 보인다", tag, async ({ page }) => {
  for (const value of ["xyz", "", "QUIZ", "explain", "quiz%20"]) {
    await open(page, `?tab=${value}`);
    await expectSelected(page, "설명");
    await expect(panel(page, "explain")).toBeVisible();
    await expect(panel(page, "quiz")).toHaveCount(0); // 고른 적 없는 탭의 패널은 그리지 않는다
  }
});

test("방향키·Home·End는 초점만 옮기고(주소 그대로), Enter·Space로 고른다", tag, async ({ page }) => {
  await open(page);
  await tab(page, "설명").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "퀴즈")).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/terms/${ID}$`)); // 지나가기만 해서는 고르지 않는다
  await expectSelected(page, "설명");
  await page.keyboard.press("End");
  await expect(tab(page, "노트")).toBeFocused();
  await page.keyboard.press("ArrowRight"); // 끝에서 처음으로 돈다
  await expect(tab(page, "설명")).toBeFocused();
  await page.keyboard.press("ArrowLeft"); // 처음에서 끝으로 돈다
  await expect(tab(page, "노트")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab(page, "설명")).toBeFocused();

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?tab=note$/);
  await expectSelected(page, "노트");
  await expect(tab(page, "노트")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tab(page, "퀴즈")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?tab=quiz$/);
  await expectSelected(page, "퀴즈");
  // 탭 줄에서 Tab을 누르면 패널 쪽으로 넘어간다(다른 탭 버튼에 들르지 않는다)
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).not.toBe("tab");
});

test("탭을 오가도 플레이어 단계가 남고, 숨기면 재생이 멈춘다", tag, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(playButton(page)).toBeVisible();
  await player(page).getByRole("button", { name: "다음 단계" }).click();
  await player(page).getByRole("button", { name: "다음 단계" }).click();
  await expect(currentStep(page)).toHaveAttribute("aria-label", "3단계로 이동");

  await tab(page, "퀴즈").click();
  await tab(page, "설명").click();
  await expect(currentStep(page)).toHaveAttribute("aria-label", "3단계로 이동"); // 처음으로 돌아가지 않는다

  await playButton(page).click();
  await expect(playButton(page)).toHaveAttribute("aria-label", "일시정지");
  await tab(page, "퀴즈").click();
  await tab(page, "설명").click();
  await expect(playButton(page)).toHaveAttribute("aria-label", "재생"); // 숨는 순간 일시정지했다
});

test("숨은 사이에는 재생이 끝나지 않아 완독이 찍히지 않고, 돌아와 끝까지 보면 찍힌다", tag, async ({ page }) => {
  await page.addInitScript(() => Object.assign(globalThis, { __sceneSpeed: 10 }));
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("fake-auth-users", JSON.stringify({ "tabs@example.com": { password: "abc12345", confirmed: true } }));
    localStorage.setItem("fake-auth-session", "tabs@example.com");
  });
  await open(page);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("fake-progress") ?? "{}")["tabs@example.com"]?.csrf ?? null);
  await player(page).locator(".stage-play").click();
  await tab(page, "퀴즈").click(); // 재생 중에 다른 탭으로
  await page.waitForTimeout(4000); // 10배속이면 끝까지 가고도 남는 시간
  expect(await stored()).toBeNull();

  await tab(page, "설명").click();
  await expect(page.locator(".la-term-stamp").getByText("애니메이션을 끝까지 보면 찍혀요")).toBeVisible();
  await playButton(page).click();
  await expect.poll(stored, { timeout: 60_000 }).toMatchObject({ read: true, source: "completed" });
});

test("탭이 설명 하나뿐이면(퀴즈 문제 없음 + 노트 꺼짐) 탭 줄·탭 역할이 없고, ?tab=quiz도 설명이다", tag, async ({ page }) => {
  await page.addInitScript(() => Object.assign(globalThis, { __noNotes: true }));
  const indexLoaded = page.waitForResponse((r) => r.url().endsWith("/content/index.json"));
  await page.goto(`/terms/${ID}?tab=quiz`);
  await indexLoaded;
  await expect(page.locator("#term-def")).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.locator('[role="tabpanel"]')).toHaveCount(0);
  await expect(toc(page)).toBeVisible();
  // 머리 카드와 설명 카드가 이어 붙어 제목 바로 아래 설명이 온다(예전과 같은 간격)
  const gap = await page.evaluate(() => document.querySelector("#term-def .la-explain")!.getBoundingClientRect().top - document.querySelector(".la-term-title")!.getBoundingClientRect().bottom);
  expect(gap).toBeLessThanOrEqual(24);
});

test("390px: 탭 세 개가 한 줄에 있고 누르는 높이가 44px 이상, 가로 스크롤이 없다", tag, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const boxes = await tablist(page).getByRole("tab").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), h: r.height, right: r.right })));
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  for (const b of boxes) {
    expect(b.h).toBeGreaterThanOrEqual(44);
    expect(b.right).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(toc(page)).toBeHidden(); // 좁은 화면은 차례를 숨긴다(원래 규칙)
});

test("책장 넘김: 뒤 탭으로 가면 옛 쪽이 넘어가는 동안 두 쪽이 보이고 끝나면 새 쪽만 남는다. 앞 탭으로 가면 새 쪽이 덮는다", tag, async ({ page }) => {
  await open(page);
  await tab(page, "퀴즈").click();
  await expect(panel(page, "explain")).toHaveAttribute("data-turn", "out"); // 옛 쪽이 넘어간다
  await expect(panel(page, "quiz")).toHaveAttribute("data-turn", "under");
  await expect(panel(page, "explain")).toBeVisible();
  await expect(panel(page, "explain")).toBeHidden({ timeout: 3000 }); // 넘김이 끝나면 새 쪽만
  await expect(panel(page, "quiz")).not.toHaveAttribute("data-turn", /.+/);
  await tab(page, "설명").click();
  await expect(panel(page, "explain")).toHaveAttribute("data-turn", "in"); // 앞 탭으로: 새 쪽이 넘어와 덮는다
  await expect(panel(page, "quiz")).toHaveAttribute("data-turn", "under");
  await expect(panel(page, "quiz")).toBeHidden({ timeout: 3000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tab(page, "노트").click(); // 동작 줄이기: 넘김 없이 바로 바뀐다
  await expect(panel(page, "note")).not.toHaveAttribute("data-turn", /.+/);
  await expect(panel(page, "explain")).toBeHidden();
});

// 인덱스 플래그 모양: 넓은 화면에서 진한 끝이 머리 카드 바깥으로 나오고, 크기는 같고, 고른 플래그만 불투명(맨 위)·고르지 않은 것은 반투명이다
test("1440px 플래그: 끝이 카드 바깥으로 충분히 나오고, 크기는 같으며 고른 것만 불투명, 가로 스크롤·44px 미만 없음", tag, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const read = () =>
    page.evaluate(() => {
      const headR = document.querySelector(".la-term-head")!.getBoundingClientRect().right;
      return [...document.querySelectorAll<HTMLElement>(".la-term-tab")].map((e) => {
        const r = e.getBoundingClientRect();
        const tip = parseFloat(getComputedStyle(e, "::after").width);
        return { sel: e.getAttribute("aria-selected") === "true", tip, weight: +getComputedStyle(e).fontWeight, h: r.height, w: r.width, bg: getComputedStyle(e).backgroundColor, outRight: r.right + tip, headR, tops: Math.round(r.top) };
      });
    });
  await page.emulateMedia({ reducedMotion: "reduce" }); // 움직임을 끄면 바로 최종 크기
  const flags = await read();
  expect(translucent(flags.find((f) => f.sel)!.bg)).toBe(false); // 고른 것: 불투명
  expect(new Set(flags.map((f) => f.tops)).size).toBe(3); // 세로로 쌓인다
  const [on, ...off] = [flags.find((f) => f.sel)!, ...flags.filter((f) => !f.sel)];
  for (const f of flags) {
    expect(f.h).toBeGreaterThanOrEqual(44);
    expect(f.outRight).toBeGreaterThan(f.headR + 24); // 끝이 카드 바깥으로 충분히 나온다
    expect(f.outRight).toBeLessThanOrEqual(1440 - 8); // 화면 오른쪽에서 잘리지 않는다
  }
  for (const o of off) {
    expect(on.tip).toBe(o.tip); // 눌러도 크기는 그대로
    expect(on.w).toBe(o.w);
    expect(on.h).toBe(o.h);
    expect(on.weight).toBeGreaterThan(o.weight); // 더 굵은 글자
    expect(translucent(o.bg)).toBe(true); // 안 고른 것: 반투명 필름
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("900px 이하 플래그: 바깥으로 나오지 않고 머리 카드 안쪽 아래 가장자리에 붙는다", tag, async ({ page }) => {
  for (const width of [900, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    const m = await page.evaluate(() => {
      const h = document.querySelector(".la-term-head")!.getBoundingClientRect();
      return [...document.querySelectorAll(".la-term-tab")].map((e) => e.getBoundingClientRect()).map((r) => ({ inL: r.left >= h.left, inR: r.right <= h.right + 1, inB: r.bottom <= h.bottom + 1 }));
    });
    for (const b of m) expect(b).toEqual({ inL: true, inR: true, inB: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성(${colorScheme}): 설명 탭과 퀴즈 탭에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const query of ["", "?tab=quiz"]) {
      await open(page, query);
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await expect(page.locator(".play-btn")).toBeAttached(); // 플레이어까지 그려진 뒤 검사(퀴즈 탭에서는 숨은 설명 패널 안이라 역할로는 찾지 않는다)
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    }
  });
}

// 주소로 퀴즈 탭을 불렀을 때(?tab=quiz, 퀴즈 탭에서 새로고침) 설명이 잠깐 보였다가 바뀌는 깜빡임이 없다(CH-84).
// 퀴즈 탭은 index.json을 받은 뒤에 생기므로, 받는 동안은 설명을 그리지 않고 자리만 보인다. 받지 못해도 설명으로 돌아온다
const watchExplain = (page: Page) =>
  page.addInitScript(() => {
    // 설명 패널(#term-def)이 한 번이라도 눈에 보이면 기록한다(매 프레임 확인)
    const w = globalThis as unknown as { __explainSeen?: boolean };
    const tick = () => {
      const el = document.getElementById("term-def");
      if (el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden") w.__explainSeen = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const explainSeen = (page: Page) => page.evaluate(() => (globalThis as unknown as { __explainSeen?: boolean }).__explainSeen === true);

test("?tab=quiz로 열면 index.json이 느려도 설명이 한 번도 보이지 않고, 자리 표시 뒤에 바로 퀴즈가 나온다", tag, async ({ page }) => {
  await installQuiz(page, undefined, 1500); // 설정 전에 beforeEach의 빠른 응답 라우트가 있으니 뒤에 건 느린 라우트가 먼저 처리된다
  await watchExplain(page);
  await page.goto(`/terms/${ID}?tab=quiz`);
  await expect(page.locator("[data-waiting]")).toBeVisible(); // 기다리는 동안 자리 표시
  await expect(page.getByRole("tablist")).toHaveCount(0); // 탭 줄도 아직 없다(나중에 생겨 밀리지 않게)
  await expect(panel(page, "quiz")).toBeVisible({ timeout: 10_000 });
  await expect(tab(page, "퀴즈")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  expect(await explainSeen(page)).toBe(false);
  await expect(panel(page, "quiz")).not.toHaveAttribute("data-turn", /.+/); // 책장 넘김도 없다(첫 화면이 이 탭이다)
});

test("퀴즈 탭에서 새로고침해도 설명이 보이지 않는다", tag, async ({ page }) => {
  await installQuiz(page, undefined, 800);
  await open(page, "?tab=quiz");
  await watchExplain(page);
  await page.reload();
  await expect(panel(page, "quiz")).toBeVisible({ timeout: 10_000 });
  expect(await explainSeen(page)).toBe(false);
});

test("?tab=quiz인데 index.json을 받지 못하면 바로 설명으로 돌아온다(영원히 비지 않는다)", tag, async ({ page }) => {
  await page.route("**/content/index.json", (route) => route.abort());
  await page.goto(`/terms/${ID}?tab=quiz`);
  await expect(page.locator("#term-def")).toBeVisible();
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "퀴즈" })).toHaveCount(0);
});

test("index.json이 너무 느리면(4초 넘게) 기다리다 설명으로 돌아온다", tag, async ({ page }) => {
  await page.route("**/content/index.json", async (route) => {
    await new Promise((r) => setTimeout(r, 9000)); // 응답이 한참 뒤에 온다
    await route.continue().catch(() => undefined);
  });
  await page.goto(`/terms/${ID}?tab=quiz`);
  await expect(page.locator("[data-waiting]")).toBeVisible();
  await expect(page.locator("#term-def")).toBeVisible({ timeout: 7000 }); // 4초 뒤 설명이 보인다
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
});

test("일반 주소와 ?tab=note는 기다리지 않는다(자리 표시가 없다)", tag, async ({ page }) => {
  await installQuiz(page, undefined, 1500);
  await page.goto(`/terms/${ID}`);
  await expect(page.locator("#term-def")).toBeVisible();
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
  await page.goto(`/terms/${ID}?tab=note`);
  await expect(panel(page, "note")).toBeVisible(); // 노트 탭은 index.json과 무관하게 있다(개발·테스트 빌드)
  await expect(page.locator("[data-waiting]")).toHaveCount(0);
});

// 운영 빌드의 탭 규칙(docs/11 3.2): 퀴즈 탭은 실제 index.json에 공개 문제가 있는 용어에만 보이고, 노트 탭은 공개 스위치(NOTES_ENABLED)가 켜져 있어 모든 용어에 있다.
// 문제가 없는 용어에는 설명·노트 두 탭이 보인다. 공개 빌드에는 공개 용어가 모두 문제가 있어(문제 없는 priority-inversion은 draft 용어라 공개 index에 없다)
// 한 용어의 quiz만 index에서 뺀 것으로 두고 문제 없는 용어의 탭 구성을 본다(초안 포함 실행에서는 실제 priority-inversion을 쓴다)
async function splitByQuiz(page: Page, request: { get: (url: string) => Promise<{ json: () => Promise<unknown> }> }) {
  const index = (await (await request.get("/content/index.json")).json()) as { id: string; quiz?: { count: number } }[];
  let withQuiz = index.filter((t) => t.quiz).map((t) => t.id);
  let without = index.filter((t) => !t.quiz).map((t) => t.id);
  expect(withQuiz.length).toBeGreaterThan(0); // 공개 문제가 있는 용어 전부(지금은 공개 용어 20개)
  if (without.length === 0) {
    const id = withQuiz[0]!;
    await removeQuizOf(page, id);
    withQuiz = withQuiz.filter((x) => x !== id);
    without = [id];
  }
  expect(without.length).toBeGreaterThan(0);
  return { withQuiz, without };
}

test("운영 모양(노트 켜짐): 문제가 있는 용어는 설명·퀴즈·노트, 문제가 없는 용어는 설명·노트 탭이 보인다", tag, async ({ page, request }) => {
  const { withQuiz, without } = await splitByQuiz(page, request);
  for (const id of withQuiz) {
    await page.goto(`/terms/${id}`);
    await expect(page.getByRole("tab")).toHaveText(["설명", "퀴즈", "노트"]);
    await expect(page.getByRole("tab", { name: "설명" })).toHaveAttribute("aria-selected", "true");
    await page.goto(`/terms/${id}?tab=note`); // 주소로 바로 노트 탭
    await expect(page.getByRole("tab", { name: "노트" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#term-panel-note")).toBeVisible();
    await expect(page.locator("#term-panel-note").getByRole("heading", { name: "내 노트" })).toBeVisible();
  }
  for (const id of without.slice(0, 4)) {
    await page.goto(`/terms/${id}`);
    await expect(page.getByRole("tab")).toHaveText(["설명", "노트"]); // 퀴즈 탭만 없다
    await page.goto(`/terms/${id}?tab=quiz`); // 없는 탭을 주소로 불러도 설명
    await expect(page.locator("#term-def")).toBeVisible();
    await expect(page.getByRole("tab", { name: "설명" })).toHaveAttribute("aria-selected", "true");
    await page.goto(`/terms/${id}?tab=note`);
    await expect(page.locator("#term-panel-note")).toBeVisible();
  }
});

test("운영 모양(노트 꺼짐): 노트 탭은 어디에도 없고(?tab=note도 설명), 문제 없는 용어는 탭 줄이 없다", tag, async ({ page, request }) => {
  await page.addInitScript(() => Object.assign(globalThis, { __noNotes: true }));
  const { withQuiz, without } = await splitByQuiz(page, request);
  for (const id of withQuiz) {
    await page.goto(`/terms/${id}`);
    await expect(page.getByRole("tab")).toHaveText(["설명", "퀴즈"]); // 노트 탭 없음
    await page.goto(`/terms/${id}?tab=note`);
    await expect(page.locator("#term-def")).toBeVisible();
    await expect(page.getByRole("tab", { name: "설명" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#term-panel-note")).toHaveCount(0);
  }
  for (const id of without.slice(0, 4)) {
    await page.goto(`/terms/${id}?tab=quiz`);
    await expect(page.locator("#term-def")).toBeVisible();
    await expect(page.getByRole("tablist")).toHaveCount(0); // 설명 하나뿐이면 탭 줄이 없다
    await expect(page.locator('[role="tabpanel"]')).toHaveCount(0);
  }
});
