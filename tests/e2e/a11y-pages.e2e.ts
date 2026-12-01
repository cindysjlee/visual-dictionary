// 접근성 보강(동결 점검): a11y.e2e.ts가 안 보는 화면의 axe — 404, 내 단어장(/me), 용어의 퀴즈·노트 탭(대표 용어 4개, 비로그인·로그인) × 라이트·다크.
// serious·critical 위반이 있으면 실패. 퀴즈 풀이·노트 키보드 조작은 quiz.e2e.ts·notes.e2e.ts가 이미 본다
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./quiz-fixture.ts";

const tag = { tag: ["@a11y-pages"] };
const TERMS = ["csrf", "xss", "deadlock", "tcp-handshake"]; // 웹 보안·네트워크·운영체제(공개 빌드에 문제가 있는 용어)

async function severe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성 404 (${colorScheme})`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/no-such-page");
    await expect(page.getByRole("heading", { name: "찾는 페이지가 없습니다." })).toBeVisible();
    expect(await severe(page)).toEqual([]);
  });

  test(`접근성 /me 로그인 상태 (${colorScheme})`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await signIn(page, "a11y@example.com");
    await page.goto("/me");
    await expect(page.getByRole("heading", { name: /완독한 용어/ })).toBeVisible();
    expect(await severe(page)).toEqual([]);
  });

  for (const id of TERMS) {
    for (const login of [false, true]) {
      test(`접근성 /terms/${id} 퀴즈·노트 탭 ${login ? "로그인" : "비로그인"} (${colorScheme})`, { tag: ["@a11y-pages", `@${id}`] }, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.addInitScript(() => Object.assign(globalThis, { __noPageTurn: true }));
        if (login) await signIn(page, "a11y@example.com");
        for (const tab of ["quiz", "note"]) {
          await page.goto(`/terms/${id}?tab=${tab}`);
          await expect(page.locator(`#term-panel-${tab}`)).toBeVisible();
          await expect(page.locator(`#term-panel-${tab}`).locator("textarea, fieldset, .la-note-lock, .la-quiz-lock").first()).toBeVisible();
          expect(await severe(page), `${id} ${tab}`).toEqual([]);
        }
      });
    }
  }
}
