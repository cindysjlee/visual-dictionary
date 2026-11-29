// 배포 후 확인: node scripts/smoke-prod.ts [주소]. 보안 헤더 값, SPA 대체 응답, robots.txt, published 용어 전부의 상세 페이지·콘텐츠, 브라우저 설정(/config.json), 캐시 정책
import { readdirSync, readFileSync } from "node:fs";
import { CSP, LOGIN_ORIGIN } from "../infra/lib/csp.ts";
const TERMS_DIR = new URL("../content/terms/", import.meta.url);
const base = (process.argv[2] ?? process.env.SITE_URL ?? "https://d1y3rvak3nd08u.cloudfront.net").replace(/\/$/, "");

const EXPECTED_HEADERS: Record<string, string> = {
  // CloudFront에 넣은 값과 같은 상수(infra/lib/csp.ts): connect-src는 'self'와 서울 사용자 풀 엔드포인트, 로그인 도메인(구글 로그인 토큰 교환)뿐
  "content-security-policy": CSP,
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string) => results.push([ok, what]);
const cacheOf = (r: Response) => r.headers.get("cache-control") ?? "(없음)";

const home = await fetch(`${base}/`);
for (const [name, value] of Object.entries(EXPECTED_HEADERS)) {
  const got = home.headers.get(name);
  check(got === value, `${name}: ${got ?? "(없음)"}`);
}

// published 용어 전부: 상세 페이지(HTML)와 콘텐츠 JSON. 없는 JSON도 SPA 대체 응답(HTML 200)이 오므로 형식과 id까지 본다
const published = readdirSync(TERMS_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(new URL(f, TERMS_DIR), "utf8")) as { id: string; status: string })
  .filter((t) => t.status === "published")
  .map((t) => t.id)
  .sort();
for (const id of published) {
  const page = await fetch(`${base}/terms/${id}`);
  check(page.status === 200 && (page.headers.get("content-type") ?? "").includes("text/html"), `/terms/${id} → ${page.status}`);
  const res = await fetch(`${base}/content/terms/${id}.json`);
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("application/json") ? ((await res.json()) as { id?: string }) : undefined;
  check(res.status === 200 && body?.id === id, `/content/terms/${id}.json → ${res.status} ${type}${body && body.id !== id ? ` (id ${body.id})` : ""}`);
}
const deployedIndex = (await (await fetch(`${base}/content/index.json`)).json()) as { id: string; quiz?: { count: number; version: string } }[];
const deployedIds = deployedIndex.map((e) => e.id).sort();
check(deployedIds.join() === published.join(), `index.json 용어 = published ${published.length}개 (배포: ${deployedIds.join(", ")})`);

// 퀴즈: 공개(published) 문제가 있는 용어만 index에 quiz가 있고 /content/quizzes/<id>.json이 나간다. 문제 없는 용어는 진짜 404, draft 문제는 새지 않는다. 용어 목록은 하드코딩하지 않고 content/quizzes와 배포된 index에서 읽는다
const QUIZZES_DIR = new URL("../content/quizzes/", import.meta.url);
const expectedQuiz = new Map(
  readdirSync(QUIZZES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(new URL(f, QUIZZES_DIR), "utf8")) as { termId: string; questions: { id: string; status: string }[] })
    .map((q) => [q.termId, q.questions.filter((x) => x.status === "published").map((x) => x.id).sort()] as const)
    .filter(([, ids]) => ids.length > 0),
);
const withQuiz = deployedIndex.filter((e) => e.quiz).map((e) => e.id).sort();
check(withQuiz.join() === [...expectedQuiz.keys()].sort().join(), `index.json의 quiz = 공개 문제가 있는 용어 ${expectedQuiz.size}개 (배포: ${withQuiz.length}개)`);
for (const e of deployedIndex) {
  const res = await fetch(`${base}/content/quizzes/${e.id}.json`);
  const want = expectedQuiz.get(e.id);
  if (!want) {
    check(res.status === 404, `공개 문제 없는 용어 /content/quizzes/${e.id}.json → ${res.status} (404여야 함)`);
    continue;
  }
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("application/json") ? ((await res.json()) as { termId?: string; version?: string; questions?: { id: string; status: string }[] }) : undefined;
  const ids = (body?.questions ?? []).map((q) => q.id).sort();
  check(
    res.status === 200 && body?.termId === e.id && body.version === e.quiz?.version && ids.join() === want.join() && body.questions!.every((q) => q.status === "published"),
    `/content/quizzes/${e.id}.json → ${res.status} 문제 ${ids.length}개(기대 ${want.length}개)${body?.version === e.quiz?.version ? "" : " (version이 index와 다름)"}`,
  );
}

const missing = await fetch(`${base}/no-such-page/x`);
const missingBody = await missing.text();
check(missing.status === 200 && missingBody.includes('id="root"'), `없는 주소 → ${missing.status} (SPA index.html)`);

// 6단계부터 SPA 라우팅은 CloudFront Function(확장자 없는 화면 주소만 index.html): 없는 파일은 진짜 404
for (const path of ["/assets/no-such-chunk-0000.js", "/content/terms/no-such-term.json"]) {
  const r = await fetch(`${base}${path}`);
  check(r.status === 404, `없는 파일 ${path} → ${r.status}`);
}
// 학습 기록 API(/api/* → API Gateway): 토큰 없으면 401 JSON(HTML 대체 응답이 아님), 보안 헤더는 API 응답에도
const api = await fetch(`${base}/api/progress`);
check(api.status === 401 && (api.headers.get("content-type") ?? "").includes("json"), `/api/progress(토큰 없음) → ${api.status} ${api.headers.get("content-type")}`);
check(api.headers.get("content-security-policy") === CSP, "/api/* 응답에도 같은 CSP");

const robots = await fetch(`${base}/robots.txt`);
check(robots.status === 200 && (robots.headers.get("content-type") ?? "").startsWith("text/plain"), `/robots.txt → ${robots.status} ${robots.headers.get("content-type")}`);

const json = await fetch(`${base}/content/terms/csrf.json`);

// 브라우저 설정(/config.json, 배포 때 생성): JSON이고 서울 리전·풀·클라이언트 ID·로그인 도메인 네 값만, no-cache
const config = await fetch(`${base}/config.json`);
const configBody = (config.headers.get("content-type") ?? "").includes("json") ? ((await config.json()) as Record<string, unknown>) : undefined;
check(
  config.status === 200 &&
    Object.keys(configBody ?? {}).sort().join() === "oauthDomain,region,userPoolClientId,userPoolId" &&
    configBody?.oauthDomain === new URL(LOGIN_ORIGIN).host &&
    configBody?.region === "ap-northeast-2" &&
    String(configBody?.userPoolId).startsWith("ap-northeast-2_"),
  `/config.json → ${config.status} 키: ${Object.keys(configBody ?? {}).sort().join(", ") || "(JSON 아님)"}`,
);
check(cacheOf(config) === "no-cache", `/config.json cache-control: ${cacheOf(config)}`);

// 캐시 정책 (infra/lib/web-stack.ts): 진입 HTML·콘텐츠는 no-cache, 해시 파일은 immutable, 나머지는 1시간
const homeHtml = await home.text();
check(cacheOf(home) === "no-cache", `/ (index.html) cache-control: ${cacheOf(home)}`);
for (const [path, res] of [["/content/terms/csrf.json", json], ["/content/index.json", await fetch(`${base}/content/index.json`)]] as const) {
  check(cacheOf(res) === "no-cache", `${path} cache-control: ${cacheOf(res)}`);
}
const assetPath = homeHtml.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
const asset = assetPath ? await fetch(`${base}${assetPath}`) : undefined;
check(
  Boolean(asset?.ok && (asset.headers.get("content-type") ?? "").includes("javascript") && cacheOf(asset).includes("immutable") && cacheOf(asset).includes("max-age=31536000")),
  `${assetPath ?? "/assets/*.js(index.html에서 못 찾음)"} cache-control: ${asset ? cacheOf(asset) : "-"}`,
);
check(cacheOf(robots) === "public, max-age=3600", `/robots.txt cache-control: ${cacheOf(robots)}`);

for (const [ok, what] of results) console.log(`${ok ? "통과" : "실패"}  ${what}`);
const failed = results.filter(([ok]) => !ok).length;
console.log(failed ? `smoke:prod 실패 ${failed}건 (${base})` : `smoke:prod 통과 ${results.length}건 (${base})`);
process.exit(failed ? 1 : 0);
