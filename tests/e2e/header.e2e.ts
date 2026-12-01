// 상단바(헤더) E2E(@header): 어느 폭·글꼴 배율·계정 상태에서도 한 줄이고 가로로 넘치지 않으며, 도구 버튼(테마·로그인·로그아웃)이 44px 이상으로 같은 줄에 있다.
// 좁은 화면(639px 이하)은 로그인·로그아웃이 글자 없는 44px 아이콘(이름은 그대로), 넓은 화면은 글자. 로그인 전·후 × 보통·긴 이메일 × 글꼴 1배·1.5배·2배 × 라이트·다크
// 글꼴 배율: 안드로이드의 시스템 글꼴 크기는 px 글자도 키운다. 데스크톱 Chrome에는 그 설정이 없어 헤더 글자 크기만 키우는 규칙을 넣어 흉내 낸다
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./quiz-fixture.ts";

const tag = { tag: ["@header"] };
const WIDTHS = [320, 360, 390, 412, 768, 1280];
const SCALES = [1, 1.5, 2];
const LONG = "a-very-long-email-address-for-testing.header-overflow@example-university.ac.kr";
const STATES = [
  { name: "로그인 전", email: null },
  { name: "로그인 후", email: "learner@example.com" },
  { name: "로그인 후(긴 이메일)", email: LONG },
] as const;

async function open(page: Page, email: string | null, scale: number) {
  if (email) await signIn(page, email);
  await page.goto(email ? "/terms" : "/about");
  await expect(page.locator(".topbar")).toBeVisible();
  // 로그인 상태를 읽은 뒤(읽는 동안은 자리만 잡은 빈 칸)
  if (email) await expect(page.getByRole("button", { name: "로그아웃" })).toBeAttached();
  else await expect(page.locator(".topbar").getByRole("link", { name: "로그인", exact: true })).toBeAttached();
  if (scale > 1) await page.addStyleTag({ content: `.topbar a, .topbar button, .topbar .account-email { font-size: ${14 * scale}px !important }` });
}

/** 상단바가 한 줄인지·넘치지 않는지·도구 버튼 크기와 위치 */
const measure = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector(".topbar")!;
    const box = bar.getBoundingClientRect();
    const kids = [...bar.children].filter((c) => getComputedStyle(c).display !== "none").map((c) => c.getBoundingClientRect());
    const centers = kids.map((r) => r.top + r.height / 2);
    const tools = [...bar.querySelectorAll<HTMLElement>(".btn-tool, .icon-btn")].map((e) => {
      const r = e.getBoundingClientRect();
      const label = e.querySelector<HTMLElement>(".btn-label");
      return { w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), labelShown: !!label && label.getBoundingClientRect().width > 4 };
    });
    return {
      height: Math.round(box.height),
      spread: Math.round(Math.max(...centers) - Math.min(...centers)), // 한 줄이면 가운데선이 거의 같다
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      barOverflow: bar.scrollWidth - bar.clientWidth,
      tools,
      vw: innerWidth,
    };
  });

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of WIDTHS) {
    test(`헤더 ${width}px (${colorScheme}): 로그인 전·후·긴 이메일 × 글꼴 1·1.5·2배에서 한 줄, 가로 넘침 없음, 도구 버튼 44px 이상`, tag, async ({ browser }) => {
      for (const state of STATES) {
        for (const scale of SCALES) {
          const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme, reducedMotion: "reduce" });
          const page = await ctx.newPage();
          const where = `${width}px ${colorScheme} ${state.name} 글꼴x${scale}`;
          await open(page, state.email, scale);
          const m = await measure(page);
          expect(m.height, `${where} 한 줄(높이)`).toBeLessThanOrEqual(66);
          expect(m.spread, `${where} 같은 줄`).toBeLessThanOrEqual(6);
          expect(m.pageOverflow, `${where} 쪽 가로 넘침`).toBeLessThanOrEqual(0);
          expect(m.barOverflow, `${where} 상단바 넘침`).toBeLessThanOrEqual(1);
          expect(m.tools.length, where).toBe(2); // 테마 + 로그인(또는 로그아웃)
          for (const t of m.tools) {
            expect(t.w, `${where} 도구 너비`).toBeGreaterThanOrEqual(44);
            expect(t.h, `${where} 도구 높이`).toBeGreaterThanOrEqual(44);
            expect(t.right, `${where} 오른쪽 안`).toBeLessThanOrEqual(m.vw);
          }
          // 좁은 화면: 로그인·로그아웃은 글자 없는 44px 아이콘, 넓은 화면: 글자가 보인다
          if (width < 640) expect(m.tools.every((t) => t.w === 44 && !t.labelShown), `${where} 아이콘 크기`).toBe(true);
          else expect(m.tools.some((t) => t.labelShown), `${where} 글자 표시`).toBe(true);
          await ctx.close();
        }
      }
    });
  }
}

test("버튼 이름은 폭과 상관없이 그대로다(화면 읽기용): 다크 모드·로그인·로그아웃", tag, async ({ browser }) => {
  for (const width of [320, 390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const anon = await ctx.newPage();
    await anon.goto("/about");
    await expect(anon.locator(".topbar").getByRole("link", { name: "로그인", exact: true })).toBeVisible();
    await expect(anon.locator(".topbar").getByRole("button", { name: "다크 모드" })).toBeVisible();
    const user = await ctx.newPage();
    await signIn(user, "learner@example.com");
    await user.goto("/terms");
    await expect(user.locator(".topbar").getByRole("button", { name: "로그아웃", exact: true })).toBeVisible();
    await expect(user.locator(".topbar").getByRole("button", { name: "다크 모드" })).toBeVisible();
    await ctx.close();
  }
});

test("키보드: Tab으로 로고 → 메뉴 → 도구 버튼 순서로 옮기고 포커스 윤곽이 보인다(320·390·1280px, 아이콘 크기에서도)", tag, async ({ browser }) => {
  for (const width of [320, 390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await signIn(page, "learner@example.com");
    await page.goto("/terms");
    await expect(page.getByRole("button", { name: "로그아웃" })).toBeAttached();
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || !el.closest(".topbar")) return null;
        const s = getComputedStyle(el);
        return { name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "", outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 };
      });
      if (f) {
        expect(f.outline, `${width}px ${f.name} 포커스 윤곽`).toBe(true);
        seen.push(f.name);
      }
    }
    // 로고 링크(숨은 이름), 색인, (소개는 320px에서 머리 메뉴에서 빠지고 바닥글에 있다), 내 단어장, 로그아웃, 다크 모드
    expect(seen, `${width}px 순서`).toEqual(expect.arrayContaining(["색인", "내 단어장", "로그아웃", "다크 모드"]));
    expect(seen.indexOf("색인")).toBeLessThan(seen.indexOf("내 단어장"));
    expect(seen.indexOf("내 단어장")).toBeLessThan(seen.indexOf("로그아웃"));
    expect(seen.indexOf("로그아웃")).toBeLessThan(seen.indexOf("다크 모드"));
    await ctx.close();
  }
});

test("320px 로그인 후: 머리 메뉴에서 '소개'만 빠지고(바닥글에는 있다) 나머지 메뉴는 44px 이상으로 한 줄에 있다", tag, async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page, "learner@example.com");
  await page.goto("/terms");
  const nav = page.getByRole("navigation", { name: "주 메뉴" });
  await expect(nav.getByRole("link", { name: "소개" })).toBeHidden();
  await expect(page.locator("footer").getByRole("link", { name: "소개" })).toBeVisible();
  for (const name of ["색인", "내 단어장"]) {
    const box = (await nav.getByRole("link", { name }).boundingBox())!;
    expect(box.width, name).toBeGreaterThanOrEqual(44);
    expect(box.height, name).toBeGreaterThanOrEqual(44);
  }
  // 로그인 전 320px에서는 소개가 머리에 그대로 있다(로그인이 이어지지 않게 새 브라우저 컨텍스트로)
  const ctx = await browser.newContext({ viewport: { width: 320, height: 800 } });
  const anon = await ctx.newPage();
  await anon.goto("/about");
  await expect(anon.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "소개" })).toBeVisible();
  await ctx.close();
});
