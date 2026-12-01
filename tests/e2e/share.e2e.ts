// 공유 준비 E2E(@share): 링크 미리보기 메타·직접 그린 OG 이미지(1200×630)·앱 아이콘·매니페스트, 쪽별 탭 제목·설명, 404와 서버·네트워크 오류 안내(다시 시도·돌아갈 길)
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const tag = { tag: ["@share"] };
const SITE = "보안·CS 개념 시각화 사전";
const meta = (page: Page, selector: string) => page.locator(`head meta[${selector}]`).getAttribute("content");

/** PNG 머리(IHDR)에서 가로·세로를 읽는다 */
const pngSize = (b: Buffer) => ({ ok: b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test("링크 미리보기 메타: og·twitter 제목·설명·이미지(절대 주소, 1200×630, large 카드)가 index.html에 있다", tag, async ({ page }) => {
  await page.goto("/about");
  expect(await meta(page, 'property="og:type"')).toBe("website");
  expect(await meta(page, 'property="og:title"')).toBe(SITE);
  expect((await meta(page, 'property="og:description"'))!.length).toBeGreaterThan(40);
  const image = (await meta(page, 'property="og:image"'))!;
  expect(image).toMatch(/^https:\/\/[^/]+\/og-image\.png$/); // 크롤러는 상대 주소를 못 쓴다
  expect(await meta(page, 'property="og:image:width"')).toBe("1200");
  expect(await meta(page, 'property="og:image:height"')).toBe("630");
  expect((await meta(page, 'property="og:image:alt"'))!.length).toBeGreaterThan(5);
  expect(await meta(page, 'name="twitter:card"')).toBe("summary_large_image");
  expect(await meta(page, 'name="twitter:image"')).toBe(image);
  expect(await meta(page, 'name="twitter:title"')).toBe(SITE);
  await expect(page.locator('head meta[property="og:url"]')).toHaveCount(0); // 모든 주소가 같은 HTML이라 하나로 못 박지 않는다
});

test("OG 이미지·앱 아이콘 파일이 있고 크기가 맞다(1200×630, 192, 512, 180)", tag, async ({ request }) => {
  for (const [path, w, h] of [["/og-image.png", 1200, 630], ["/icon-192.png", 192, 192], ["/icon-512.png", 512, 512], ["/apple-touch-icon.png", 180, 180]] as const) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toContain("image/png");
    expect(pngSize(await res.body()), path).toEqual({ ok: true, w, h });
  }
  expect((await request.get("/favicon.svg")).status()).toBe(200);
  expect((await request.get("/favicon.ico")).status()).toBe(200);
});

test("매니페스트(홈 화면 추가): 이름·시작 주소·아이콘이 있고 연결되어 있다", tag, async ({ page, request }) => {
  await page.goto("/about");
  await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute("href", "/manifest.json");
  const m = (await (await request.get("/manifest.json")).json()) as { name: string; short_name: string; start_url: string; display: string; icons: { src: string; sizes: string }[] };
  expect(m).toMatchObject({ name: SITE, start_url: "/", display: "standalone" });
  expect(m.short_name.length).toBeLessThanOrEqual(12);
  expect(m.icons.map((i) => i.sizes).sort()).toEqual(["192x192", "512x512"]);
  for (const i of m.icons) expect((await request.get(i.src)).status(), i.src).toBe(200);
});

test("쪽별 탭 제목·설명: 용어는 이름·요약, 색인·내 단어장은 제목, 떠나면 기본값으로 돌아온다", tag, async ({ page }) => {
  await page.goto("/terms");
  await expect(page).toHaveTitle(`용어 색인 — ${SITE}`);
  await page.getByRole("link", { name: /CSRF/ }).first().click();
  await expect(page).toHaveTitle(`CSRF — ${SITE}`);
  const summary = (await (await page.request.get("/content/terms/csrf.json")).json()).summary as string;
  expect(await meta(page, 'name="description"')).toBe(summary);
  expect(await meta(page, 'property="og:title"')).toBe(`CSRF — ${SITE}`);
  expect(await meta(page, 'property="og:description"')).toBe(summary);
  await page.getByRole("link", { name: "← 용어 색인으로" }).click();
  await expect(page).toHaveTitle(`용어 색인 — ${SITE}`);
  expect(await meta(page, 'name="description"')).not.toBe(summary); // 용어 설명이 남지 않는다
  await page.goto("/about");
  await expect(page).toHaveTitle(SITE); // 랜딩은 기본 제목
  await page.goto("/privacy");
  await expect(page).toHaveTitle(`개인정보처리방침 — ${SITE}`);
});

test("404: 원인을 단정하지 않는 안내와 용어 목록·소개로 가는 길, 탭 제목", tag, async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { level: 1, name: "찾는 페이지가 없습니다." })).toBeVisible();
  await expect(page).toHaveTitle(`페이지를 찾을 수 없어요 — ${SITE}`);
  await expect(page.getByText("주소를 다시 확인하거나, 아래에서 이어서 둘러보세요.")).toBeVisible();
  await expect(page.getByRole("link", { name: "용어 목록으로" })).toHaveAttribute("href", "/terms");
  await page.getByRole("link", { name: "소개 보기" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await page.goto("/terms/no-such-term"); // 없는 용어도 같은 안내
  await expect(page.getByRole("heading", { level: 1, name: "찾는 용어가 없습니다." })).toBeVisible();
  await expect(page.getByRole("link", { name: "소개 보기" })).toBeVisible();
});

test("서버·네트워크 오류(용어 파일): 안내와 [다시 시도]·[용어 목록으로], 연결이 돌아오면 다시 시도로 열린다", tag, async ({ page }) => {
  await page.route("**/content/terms/csrf.json*", (route) => route.abort());
  await page.goto("/terms/csrf");
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading", { name: "용어를 불러오지 못했습니다." })).toBeVisible();
  await expect(alert).toContainText("일시적인 문제일 수 있어요"); // 원인을 단정하지 않는다
  await expect(alert.getByRole("link", { name: "용어 목록으로" })).toHaveAttribute("href", "/terms");
  await page.unroute("**/content/terms/csrf.json*");
  await alert.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "CSRF" })).toBeVisible();
});

test("서버 오류(목록 파일 500): 목록 화면도 같은 안내", tag, async ({ page }) => {
  await page.route("**/content/index.json*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto("/terms");
  await expect(page.getByRole("alert").getByRole("heading", { name: "용어 목록을 불러오지 못했습니다." })).toBeVisible();
  await expect(page.getByRole("alert").getByRole("button", { name: "다시 시도" })).toBeVisible();
  await expect(page).toHaveTitle(/용어 색인|문제가 생겼어요/);
});

test("화면 조각을 못 받아도(경로 오류 경계) 기본 오류 화면이 아니라 머리·바닥 틀 안의 안내가 나온다", tag, async ({ page }) => {
  // 옛 청크 자동 새로고침은 1분에 한 번만 하므로, 이미 한 것으로 표시해 두면 오류가 그대로 경계로 간다
  await page.addInitScript(() => sessionStorage.setItem("reloaded-for-stale-chunk", String(Date.now())));
  await page.route(/MePage[^/]*\.(js|tsx)/, (route) => route.abort());
  await page.goto("/me");
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading", { name: "문제가 생겼어요." })).toBeVisible();
  await expect(alert.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await expect(alert.getByRole("link", { name: "용어 목록으로" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "주 메뉴" })).toBeVisible(); // 머리 틀은 그대로
  await expect(page.getByText("Unexpected Application Error")).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성(${colorScheme}): 404·오류 안내 화면에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/no-such-page");
    await expect(page.getByRole("heading", { name: "찾는 페이지가 없습니다." })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    await page.route("**/content/terms/csrf.json*", (route) => route.abort());
    await page.goto("/terms/csrf");
    await expect(page.getByRole("alert").getByRole("heading", { name: "용어를 불러오지 못했습니다." })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
}

test("390px: 404·오류 안내가 가로로 넘치지 않고 버튼이 44px 이상", tag, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/content/terms/csrf.json*", (route) => route.abort());
  await page.goto("/terms/csrf");
  await expect(page.getByRole("alert").getByRole("button", { name: "다시 시도" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const name of ["다시 시도", "용어 목록으로"]) {
    const h = await page.getByRole("alert").getByRole(name === "다시 시도" ? "button" : "link", { name }).evaluate((el) => el.getBoundingClientRect().height);
    expect(h, name).toBeGreaterThanOrEqual(44);
  }
});
