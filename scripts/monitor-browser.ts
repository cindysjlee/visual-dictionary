// 정기 운영 점검(.github/workflows/monitor.yml, docs/12): 운영 주소의 공개 화면만 실제 브라우저로 연다. 로그인·토큰·계정·비밀값을 쓰지 않는다(읽기만).
// 사용: node scripts/monitor-browser.ts [주소]   (브라우저는 설치된 Chrome: npx playwright install --with-deps chrome)
// 보는 것: 홈 / 용어 설명 한 개(플레이어 조작) / 퀴즈 탭(로그인 안내) / 노트 탭(로그인 안내) / 404 화면 + 로그인 도메인 응답
//   모든 화면에서: 페이지 오류(uncaught) 없음, 콘솔 오류 없음, 같은 출처 요청이 4xx·5xx·실패 없음, 외부 출처 요청 없음, 핵심 요청(index.json·용어·퀴즈 JSON)이 200
// 3D: GPU 없는 러너에서는 소프트웨어 렌더링이라 3D 장면이 실패해 2D로 바뀔 수 있다. 앱이 남기는 "2D 대체" 안내 한 줄은 정상 동작이고(정보로만 적는다),
//   WebGL·GPU 드라이버 소음도 환경 문제라 거른다. 그 밖의 콘솔 오류·페이지 오류·요청 실패는 진짜 오류다
// 일시 실패: 첫 시도에 실패하면 30초 뒤 한 번만 더 해 보고, 두 번째도 실패하면 실패(종료 코드 1)로 끝난다
import { chromium, type Browser, type Page } from "@playwright/test";

const base = (process.argv[2] ?? process.env.SITE_URL ?? "https://d1y3rvak3nd08u.cloudfront.net").replace(/\/$/, "");
const origin = new URL(base).origin;
const TERM = "csrf";
/** 앱이 3D 장면 실패 때 남기는 한 줄(players/Player.tsx): 2D로 바뀐 정상 동작 */
const SCENE_FALLBACK = "3D 장면을 띄우지 못해 2D 대체 화면으로 바꿉니다";
/** 소프트웨어 렌더링 환경의 소음(앱 오류가 아님) */
const GPU_NOISE = /WebGL|GL Driver|GPU stall|swiftshader|ReadPixels|GLES|ANGLE/i;
const WAIT = 20_000;

type Report = { lines: string[]; failures: string[] };

/** 한 화면을 열어 공통 검사(오류·요청)와 화면별 검사를 한다. 이 함수 안에서 던진 오류는 그 화면의 실패다 */
async function visit(browser: Browser, name: string, path: string, expectOk: string[], inspect: (page: Page) => Promise<void>, report: Report) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const problems: string[] = [];
  const ok200 = new Set<string>();
  let fellBackTo2d = false;
  page.on("pageerror", (e) => problems.push(`페이지 오류: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (text.includes(SCENE_FALLBACK)) fellBackTo2d = true;
    else if (!GPU_NOISE.test(text)) problems.push(`콘솔 오류: ${text.slice(0, 200)}`);
  });
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!/^https?:$/.test(u.protocol)) return; // data·blob
    if (u.origin !== origin) problems.push(`외부 출처 요청: ${u.origin}${u.pathname}`);
  });
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin !== origin) return;
    if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${u.pathname}`);
    else if (r.status() === 200) ok200.add(u.pathname);
  });
  page.on("requestfailed", (r) => {
    const reason = r.failure()?.errorText ?? "";
    if (!/ERR_ABORTED/.test(reason)) problems.push(`요청 실패 ${new URL(r.url()).pathname}: ${reason}`);
  });
  try {
    await page.goto(`${base}${path}`, { waitUntil: "load", timeout: WAIT });
    await inspect(page);
    await page.waitForLoadState("networkidle", { timeout: WAIT }).catch(() => undefined); // 늦게 오는 요청 오류까지 모은다
    for (const want of expectOk) if (!ok200.has(want)) problems.push(`핵심 요청이 200이 아님: ${want}`);
  } catch (e) {
    problems.push(`검사 실패: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`);
  } finally {
    await context.close();
  }
  const note = fellBackTo2d ? " (3D 대신 2D 화면: 정상 동작)" : "";
  if (problems.length) {
    report.failures.push(`${name}: ${problems.join(" | ")}`);
    report.lines.push(`실패  ${name} ${path}: ${problems.join(" | ")}`);
  } else report.lines.push(`통과  ${name} ${path}${note}`);
}

async function runOnce(): Promise<Report> {
  const report: Report = { lines: [], failures: [] };
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
  try {
    await visit(
      browser,
      "홈",
      "/",
      ["/content/index.json"],
      async (page) => {
        // 브라우저 안에서 도는 식이라 문자열로 준다(이 프로젝트의 tsconfig에는 DOM 타입이 없다)
        await page.waitForFunction('document.title.length > 0 && (document.querySelector("#root")?.textContent?.length ?? 0) > 100', undefined, { timeout: WAIT });
      },
      report,
    );
    await visit(
      browser,
      "용어 설명",
      `/terms/${TERM}`,
      [`/content/terms/${TERM}.json`],
      async (page) => {
        await page.locator("h1.la-headword").first().waitFor({ state: "visible", timeout: WAIT });
        await page.locator('section[aria-label="애니메이션 플레이어"]').waitFor({ state: "visible", timeout: WAIT });
        await page.locator('button[aria-label="재생"]').first().waitFor({ state: "visible", timeout: WAIT });
        await page.locator('button[aria-label="다음 단계"]').click({ timeout: WAIT }); // 플레이어 조작이 오류 없이 되는지(읽기만)
        await page.locator('button[aria-label="2단계로 이동"]').first().waitFor({ state: "visible", timeout: WAIT });
      },
      report,
    );
    await visit(
      browser,
      "퀴즈 탭(비로그인)",
      `/terms/${TERM}?tab=quiz`,
      [`/content/terms/${TERM}.json`, `/content/quizzes/${TERM}.json`],
      async (page) => {
        await page.getByText(/로그인하면 퀴즈를 풀 수 있어요/).first().waitFor({ state: "visible", timeout: WAIT });
      },
      report,
    );
    await visit(
      browser,
      "노트 탭(비로그인)",
      `/terms/${TERM}?tab=note`,
      [`/content/terms/${TERM}.json`],
      async (page) => {
        await page.getByText(/로그인하면 이 용어에 대한 내 노트를 남길 수 있어요/).first().waitFor({ state: "visible", timeout: WAIT });
      },
      report,
    );
    await visit(
      browser,
      "404 화면",
      "/no-such-page-monitor",
      [],
      async (page) => {
        await page.getByRole("heading", { name: "찾는 페이지가 없습니다." }).waitFor({ state: "visible", timeout: WAIT });
      },
      report,
    );
  } finally {
    await browser.close();
  }

  // 로그인 도메인(Cognito 관리형 로그인)이 응답하는지: 로그인 시도 없이 인가 주소만 열어 본다. 정상이면 로그인 화면으로 보내는 302(또는 200)
  try {
    const config = (await (await fetch(`${base}/config.json`)).json()) as { userPoolClientId?: string; oauthDomain?: string };
    if (!config.userPoolClientId || !config.oauthDomain) throw new Error("config.json에 로그인 설정이 없음");
    const authorize = `https://${config.oauthDomain}/oauth2/authorize?${new URLSearchParams({ client_id: config.userPoolClientId, response_type: "code", scope: "openid email profile", redirect_uri: `${base}/auth/callback`, state: "monitor" })}`;
    const res = await fetch(authorize, { redirect: "manual" });
    const good = res.status === 302 || res.status === 200;
    report.lines.push(`${good ? "통과" : "실패"}  로그인 도메인 응답 → ${res.status} (302 또는 200이어야 함)`);
    if (!good) report.failures.push(`로그인 도메인 응답 ${res.status}`);
  } catch (e) {
    const msg = `로그인 도메인 점검 실패: ${(e as Error).message.slice(0, 200)}`;
    report.lines.push(`실패  ${msg}`);
    report.failures.push(msg);
  }
  return report;
}

const first = await runOnce();
for (const l of first.lines) console.log(l);
if (!first.failures.length) {
  console.log(`monitor-browser 통과 (${first.lines.length}건)`);
  process.exit(0);
}
console.log(`첫 시도 실패 ${first.failures.length}건 → 30초 뒤 한 번 더 시도`);
await new Promise((r) => setTimeout(r, 30_000));
const second = await runOnce();
for (const l of second.lines) console.log(l);
console.log(second.failures.length ? `monitor-browser 실패 ${second.failures.length}건 (재시도 후에도 실패)` : `monitor-browser 통과 (재시도에서 통과: 첫 시도 실패 ${first.failures.length}건은 일시 오류로 봄)`);
process.exit(second.failures.length ? 1 : 0);
