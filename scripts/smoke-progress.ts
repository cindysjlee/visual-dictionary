// 배포 후 학습 기록·권한·탈퇴 확인: node scripts/smoke-progress.ts [주소]. 메일을 쓰지 않는다.
// 사용자 A·B를 관리자 명령(AWS CLI, 프로필 vd)으로 만든다: 예약 도메인 example.com, 실행마다 다른 이름, 메일 보내지 않음(SUPPRESS).
// 확인: 토큰 없음·변조·만료 시각 조작 → 401, A 토큰으로 본문에 B의 userId를 넣어도 B 기록 그대로, B의 GET에 A 기록 없음,
// 다른 브라우저(새 컨텍스트)에서 같은 진행률, 화면에서 탈퇴(비밀번호 재확인) → Cognito에서 삭제 → 예전 토큰 PUT 거부 → 정리 후 테이블에 A 기록 0건.
// 최근 본 용어(/api/activity, RecentView)도 같은 토큰·분리·탈퇴 검사를 한다.
// 토큰·비밀번호는 출력하지 않는다. 끝나면(실패해도) 남은 사용자를 지우고, 못 지우면 이름을 출력한다
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { REAUTH_MAX_AGE_SECONDS } from "../services/api/src/account.ts";

const base = (process.argv[2] ?? process.env.SITE_URL ?? "https://d1y3rvak3nd08u.cloudfront.net").replace(/\/$/, "");
const profile = process.env.AWS_PROFILE ?? "vd";
const config = (await (await fetch(`${base}/config.json`)).json()) as { region: string; userPoolId: string };

const cli = (args: string[]) =>
  execFileSync("aws", [...args, "--region", config.region, "--profile", profile, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const cognito = (...args: string[]) => cli(["cognito-idp", ...args, "--user-pool-id", config.userPoolId]);
const apiOutputs = Object.fromEntries(
  (JSON.parse(cli(["cloudformation", "describe-stacks", "--stack-name", "VisualDictionaryApi"])) as { Stacks: { Outputs: { OutputKey: string; OutputValue: string }[] }[] }).Stacks[0]!.Outputs.map(
    (o) => [o.OutputKey, o.OutputValue],
  ),
);
const itemsOf = (table: string, sub: string) =>
  (JSON.parse(cli(["dynamodb", "query", "--table-name", table, "--key-condition-expression", "userId = :u", "--expression-attribute-values", JSON.stringify({ ":u": { S: sub } })])) as {
    Items: { termId: { S: string } }[];
  }).Items;
/** 그 사용자의 학습 기록 수(탈퇴 표시 "#deleted" 제외) */
const recordCount = (sub: string) => itemsOf(apiOutputs.TableName!, sub).filter((i) => !i.termId.S.startsWith("#")).length;
/** 그 사용자의 최근 본 용어 수(RecentView에는 표시가 없어 전부 센다) */
const viewCount = (sub: string) => itemsOf(apiOutputs.ActivityTableName!, sub).length;

/** 고아 기록 정리(OrphanSweepFn)를 그 sub 하나만 대상으로 실행한다(운영의 다른 기록은 건드리지 않음) */
const sweepFnName = (
  JSON.parse(cli(["cloudformation", "list-stack-resources", "--stack-name", "VisualDictionaryApi"])) as {
    StackResourceSummaries: { LogicalResourceId: string; PhysicalResourceId: string; ResourceType: string }[];
  }
).StackResourceSummaries.find((r) => r.ResourceType === "AWS::Lambda::Function" && r.LogicalResourceId.startsWith("OrphanSweepFn"))?.PhysicalResourceId;
function runSweep(sub: string): { status?: string; orphans?: number } {
  if (!sweepFnName) throw new Error("OrphanSweepFn 없음");
  const out = join(tmpdir(), `smoke-sweep-${runId}.json`);
  const meta = JSON.parse(cli(["lambda", "invoke", "--function-name", sweepFnName, "--cli-binary-format", "raw-in-base64-out", "--payload", JSON.stringify({ onlyUserIds: [sub] }), out])) as {
    FunctionError?: string;
  };
  const result = JSON.parse(readFileSync(out, "utf8")) as { status?: string; orphans?: number };
  if (meta.FunctionError) throw new Error(`고아 정리 실패: ${JSON.stringify(result).slice(0, 200)}`);
  return result;
}

const results: [boolean, string][] = [];
const check = (ok: boolean, what: string) => results.push([ok, what]);
const runId = `${Date.now()}-${randomBytes(3).toString("hex")}`;
// C: 오래된 토큰 검사용(맨 처음 로그인해 두고, 5분이 지난 뒤 그 토큰으로 탈퇴를 시도한다. 기록은 쓰지 않는다)
// D: 고아 기록 정리 검사용(기록을 남긴 뒤 Cognito에서 직접 지운다)
const users = {
  A: `smoke-progress-a-${runId}@example.com`,
  B: `smoke-progress-b-${runId}@example.com`,
  C: `smoke-progress-c-${runId}@example.com`,
  D: `smoke-progress-d-${runId}@example.com`,
};
const labelOf = (email: string) => Object.entries(users).find(([, v]) => v === email)?.[0] ?? email;
const password = `Prog${randomBytes(9).toString("base64url")}1a`;
const created: string[] = [];

const api = (path: string, init: { method?: string; token?: string; body?: unknown } = {}) =>
  fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const recordsOf = async (token: string) => ((await (await api("/api/progress", { token })).json()) as { records: { termId: string; read: boolean }[] }).records;
const recentOf = async (token: string) => {
  const res = await api("/api/activity", { token });
  const body = (await res.json()) as { recent?: { termId: string }[] };
  if (!res.ok || !body.recent) throw new Error(`GET /api/activity → ${res.status} ${JSON.stringify(body)}`);
  return body.recent;
};
/** 배포된 모든 API 경로의 실제 호출(새 경로를 만들면 여기에 넣어야 smoke가 통과한다, CLAUDE.md) */
const ROUTE_CALLS: Record<string, (token: string) => Promise<Response>> = {
  "GET /api/progress": (token) => api("/api/progress", { token }),
  "PUT /api/progress/{termId}": (token) => api("/api/progress/csrf", { method: "PUT", token, body: { read: true, source: "manual" } }),
  "GET /api/activity": (token) => api("/api/activity", { token }),
  "PUT /api/activity/{termId}": (token) => api("/api/activity/csrf", { method: "PUT", token }),
  // 퀴즈·노트(docs/11): 실제 토큰으로는 200 또는 409(노트 baseRev 충돌)이면 5xx가 아니다. 쓴 항목은 A의 탈퇴 정리로 지워진다
  "PUT /api/quiz/{termId}": (token) => api("/api/quiz/csrf", { method: "PUT", token, body: { version: "0123456789ab", answers: [{ q: "csrf-smoke", rev: 1, choice: "cookie", correct: true }] } }),
  "GET /api/notes/{termId}": (token) => api("/api/notes/csrf", { token }),
  "PUT /api/notes/{termId}": (token) => api("/api/notes/csrf", { method: "PUT", token, body: { text: "smoke", baseRev: 0 } }),
};
/** 부르면 탈퇴가 되므로 화면 탈퇴 단계에서 응답을 확인한다 */
const WITHDRAW_ROUTE = "DELETE /api/account";
const payloadOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as { sub: string; exp: number };

/** 화면에서 로그인하고 액세스 토큰을 꺼낸다(Amplify 기본 저장소) */
async function login(browser: Browser, email: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${base}/auth/login`);
  await page.getByLabel("이메일", { exact: true }).fill(email);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await page.locator(".topbar").getByText(email).waitFor({ timeout: 30_000 });
  const [token, idToken] = await page.evaluate(() =>
    [".accessToken", ".idToken"].map((suffix) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith("CognitoIdentityServiceProvider.") && k.endsWith(suffix));
      return key ? localStorage.getItem(key) : null;
    }),
  );
  if (!token || !idToken) throw new Error("액세스·ID 토큰을 찾지 못함");
  return { context, page, token, idToken };
}

let browser: Browser | undefined;
try {
  for (const email of Object.values(users)) {
    cognito("admin-create-user", "--username", email, "--message-action", "SUPPRESS", "--user-attributes", `Name=email,Value=${email}`, "Name=email_verified,Value=true");
    created.push(email);
    cognito("admin-set-user-password", "--username", email, "--password", password, "--permanent");
  }
  check(true, "테스트 사용자 A·B·C 생성(메일 없음)");

  browser = await chromium.launch({ channel: "chrome" });
  const c = await login(browser, users.C);
  const cLoginAt = Date.now();
  await c.context.close();
  const a = await login(browser, users.A);
  const b = await login(browser, users.B);
  const subA = payloadOf(a.token).sub;
  const subB = payloadOf(b.token).sub;

  // 토큰 검증(API Gateway JWT 인가)
  const [h, p, sig] = a.token.split(".") as [string, string, string];
  const flipped = sig.slice(0, -2) + (sig.at(-2) === "A" ? "B" : "A") + sig.at(-1);
  const expired = Buffer.from(JSON.stringify({ ...payloadOf(a.token), exp: Math.floor(Date.now() / 1000) - 3600 })).toString("base64url");
  for (const path of ["/api/progress", "/api/activity"]) {
    check((await api(path)).status === 401, `${path} 토큰 없음 → 401`);
    check((await api(path, { token: `${h}.${p}.${flipped}` })).status === 401, `${path} 서명을 바꾼 토큰 → 401`);
    check((await api(path, { token: `${h}.${expired}.${sig}` })).status === 401, `${path} 만료 시각을 과거로 바꾼 토큰 → 401`);
  }
  check((await api("/api/activity/csrf", { method: "PUT" })).status === 401, "최근 본 용어 PUT 토큰 없음 → 401");
  // ID 토큰은 거부(DF-50): JWT 인가는 통과하지만 핸들러가 token_use=access만 받는다. 탈퇴도 ID 토큰으로는 진행되지 않는다
  for (const [route, call] of Object.entries(ROUTE_CALLS)) check((await call(a.idToken)).status === 401, `ID 토큰으로 ${route} → 401`);
  const idWithdraw = await api("/api/account", { method: "DELETE", token: a.idToken });
  check(idWithdraw.status === 401, `ID 토큰으로 ${WITHDRAW_ROUTE} → ${idWithdraw.status}(거부, 뒤의 A 확인들이 계정이 남았음을 보임)`);

  // 사용자 분리: 대상은 토큰의 sub로만 정한다
  check((await api("/api/progress/csrf", { method: "PUT", token: a.token, body: { read: true, source: "manual" } })).status === 200, "A가 csrf 읽음 저장 → 200");
  const spoof = await api("/api/progress/xss", { method: "PUT", token: a.token, body: { read: true, source: "manual", userId: subB } });
  check(spoof.status === 400, `A 토큰 + 본문에 B의 userId → ${spoof.status}(거부)`);
  const bRecords = await recordsOf(b.token);
  check(bRecords.length === 0, `B의 GET에 A 기록이 없고 B 기록도 그대로(0건): ${bRecords.map((r) => r.termId).join(", ") || "없음"}`);
  check(recordCount(subB) === 0, "테이블의 B 기록 0건");
  const aRecords = await recordsOf(a.token);
  check(aRecords.length === 1 && aRecords[0]!.termId === "csrf" && aRecords[0]!.read, "A의 GET에는 A의 csrf만");

  // 최근 본 용어도 같은 기준: 대상은 토큰의 sub, 본문은 받지 않는다(본 시각은 서버가 정함)
  check((await api("/api/activity/csrf", { method: "PUT", token: a.token })).status === 200, "A가 csrf 최근 본 용어 저장 → 200");
  const viewSpoof = await api("/api/activity/xss", { method: "PUT", token: a.token, body: { userId: subB } });
  check(viewSpoof.status === 400, `A 토큰 + 본문에 B의 userId(최근 본 용어) → ${viewSpoof.status}(거부)`);
  const bRecent = await recentOf(b.token);
  check(bRecent.length === 0, `B의 최근 본 용어 GET에 A 기록 없음(0건): ${bRecent.map((r) => r.termId).join(", ") || "없음"}`);
  check(viewCount(subB) === 0, "RecentView 테이블의 B 기록 0건");
  const aRecent = await recentOf(a.token);
  check(aRecent.length === 1 && aRecent[0]!.termId === "csrf", `A의 최근 본 용어 GET에는 A의 csrf만: ${aRecent.map((r) => r.termId).join(", ")}`);

  // 퀴즈·노트(docs/11 5절): 토큰 없음 401, 사용자 분리, 본문 검증, 충돌, 응답 헤더. A의 항목은 뒤의 탈퇴 정리로 지워진다(탈퇴 뒤 테이블 0건으로 확인)
  for (const [route, path, method] of [["퀴즈 PUT", "/api/quiz/csrf", "PUT"], ["노트 GET", "/api/notes/csrf", "GET"], ["노트 PUT", "/api/notes/csrf", "PUT"]] as const) {
    check((await api(path, { method, body: method === "PUT" ? { text: "x", baseRev: 0 } : undefined })).status === 401, `${route} 토큰 없음 → 401`);
  }
  const quizAnswers = [{ q: "csrf-trust-cookie", rev: 1, choice: "cookie", correct: true }, { q: "csrf-token-why", rev: 1, choice: "drop-cookie", correct: false }];
  const quizPut = await api("/api/quiz/csrf", { method: "PUT", token: a.token, body: { version: "0123456789ab", answers: quizAnswers } });
  check(quizPut.status === 200 && ((await quizPut.json()) as { quiz: { score: number; total: number } }).quiz.score === 1, "A가 퀴즈 저장(2문제 중 1문제 맞음) → 200, 점수는 서버가 계산");
  check(quizPut.headers.get("x-content-type-options") === "nosniff", "퀴즈 응답에 x-content-type-options: nosniff");
  check((await api("/api/quiz/csrf", { method: "PUT", token: a.token, body: { version: "0123456789ab", answers: quizAnswers, userId: subB, score: 9 } })).status === 400, "A 토큰 + 본문에 userId·score → 400(거부)");
  check((await api("/api/quiz/no-such-term", { method: "PUT", token: a.token, body: { version: "0123456789ab", answers: quizAnswers } })).status === 404, "없는 용어의 퀴즈 저장 → 404");
  check((await api("/api/quiz/csrf", { method: "PUT", token: a.token, body: { version: "0123456789ab", answers: quizAnswers, pad: "x".repeat(2000) } })).status === 413, "1KB 넘는 퀴즈 본문 → 413");
  const note1 = await api("/api/notes/csrf", { method: "PUT", token: a.token, body: { text: "A의 smoke 노트", baseRev: 0 } });
  check(note1.status === 200 || note1.status === 409, `A가 노트 저장 → ${note1.status}`); // 앞의 ROUTE_CALLS보다 먼저라 보통 200
  check((await api("/api/notes/csrf", { method: "PUT", token: a.token, body: { text: "낡은 baseRev", baseRev: 0 } })).status === 409, "이미 있는 노트를 baseRev 0으로 저장 → 409(충돌)");
  check((await api("/api/notes/csrf", { method: "PUT", token: a.token, body: { text: "가".repeat(2001), baseRev: 1 } })).status === 400, "2,001자 노트 → 400");
  check((await api("/api/notes/csrf", { method: "PUT", token: a.token, body: { text: "x", baseRev: 0, userId: subB } })).status === 400, "노트 본문에 userId → 400");
  check((await api("/api/notes/csrf", { method: "PUT", token: a.token, body: { text: "a".repeat(13_000), baseRev: 1 } })).status === 413, "12KB 넘는 노트 본문 → 413");
  const bNote = (await (await api("/api/notes/csrf", { token: b.token })).json()) as { note: unknown };
  check(bNote.note === null, "B의 노트 GET에 A의 노트가 없다(null)");
  const bProgress = (await (await api("/api/progress", { token: b.token })).json()) as { records: unknown[]; quizzes: unknown[]; notes: unknown[] };
  check(bProgress.quizzes.length === 0 && bProgress.notes.length === 0, "B의 GET /api/progress에 A의 퀴즈·노트가 없다");
  const aProgress = (await (await api("/api/progress", { token: a.token })).json()) as { records: { termId: string }[]; quizzes: { termId: string }[]; notes: { termId: string }[] };
  check(aProgress.quizzes.length === 1 && aProgress.notes.length === 1, "A의 GET /api/progress에 퀴즈 1건·노트 있음 1건");
  check(aProgress.records.length === 1 && aProgress.records[0]!.termId === "csrf", "퀴즈·노트가 있어도 학습 기록(완독)은 csrf 1건 그대로");
  check(!JSON.stringify(aProgress).includes("smoke 노트"), "GET /api/progress에 노트 본문이 없다");

  // 응답 시간(NFR-02 "학습 기록 조회·저장 1초 이내"): 이 컴퓨터 → CloudFront → API Gateway → Lambda → DynamoDB 왕복, 위에서 이미 불러 데워진 상태
  for (const [label, call] of [
    ["GET /api/progress", () => api("/api/progress", { token: a.token })],
    ["PUT /api/progress/csrf", () => api("/api/progress/csrf", { method: "PUT", token: a.token, body: { read: true, source: "manual" } })],
  ] as const) {
    const ms: number[] = [];
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      const res = await call();
      await res.arrayBuffer();
      ms.push(performance.now() - t);
      if (res.status !== 200) throw new Error(`${label} 응답 시간 측정 중 ${res.status}`);
    }
    ms.sort((x, y) => x - y);
    check(ms.at(-1)! <= 1000, `${label} 10회 응답 시간: 중앙값 ${Math.round(ms[4]!)}ms, 최대 ${Math.round(ms.at(-1)!)}ms (기준 1000ms 이하)`);
  }

  // 모든 API 경로를 실제 토큰으로 한 번씩(5xx면 실패). 경로 목록은 배포된 API Gateway 라우트에서 가져오고, smoke에 없는 경로가 있으면 실패한다.
  // A로 부른다(탈퇴 정리로 기록이 지워짐). DELETE /api/account는 아래 화면 탈퇴 단계에서 응답을 잡아 확인한다
  const deployed = (JSON.parse(cli(["apigatewayv2", "get-routes", "--api-id", apiOutputs.ApiDomain!.split(".")[0]!])) as { Items: { RouteKey: string }[] }).Items.map((r) => r.RouteKey).sort();
  const covered = [...Object.keys(ROUTE_CALLS), WITHDRAW_ROUTE].sort();
  const uncovered = deployed.filter((k) => !covered.includes(k));
  const stale = covered.filter((k) => !deployed.includes(k));
  check(!uncovered.length && !stale.length, `API 경로 ${deployed.length}개가 모두 smoke 목록에 있음${uncovered.length ? ` / smoke에 없는 경로: ${uncovered.join(", ")}` : ""}${stale.length ? ` / 배포에 없는 경로: ${stale.join(", ")}` : ""}`);
  for (const [route, call] of Object.entries(ROUTE_CALLS)) {
    const status = (await call(a.token)).status;
    check(status < 500, `실제 토큰으로 ${route} → ${status}(5xx 아님)`);
  }

  // 고아 기록 정리: D가 기록을 남긴 뒤 Cognito에서 직접 지운다(탈퇴 API를 거치지 않음) → 정리 작업(D만 대상) 뒤 두 테이블 0건
  const d = await login(browser, users.D);
  const subD = payloadOf(d.token).sub;
  await d.context.close();
  const dSaved = (await api("/api/progress/csrf", { method: "PUT", token: d.token, body: { read: true, source: "manual" } })).status;
  const dViewed = (await api("/api/activity/csrf", { method: "PUT", token: d.token })).status;
  cognito("admin-delete-user", "--username", users.D);
  created.splice(created.indexOf(users.D), 1);
  check(dSaved === 200 && dViewed === 200 && recordCount(subD) === 1 && viewCount(subD) === 1, `Cognito에서 직접 지운 D의 기록이 남음(고아): 학습 기록 ${recordCount(subD)}건, 최근 본 용어 ${viewCount(subD)}건`);
  const sweptD = runSweep(subD);
  check(sweptD.status === "done" && sweptD.orphans === 1, `고아 정리(D만 대상) → ${JSON.stringify(sweptD)}`);
  let dLeft = recordCount(subD) + viewCount(subD);
  for (let i = 0; i < 30 && dLeft > 0; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    dLeft = recordCount(subD) + viewCount(subD);
  }
  check(dLeft === 0, `고아 정리 후 D의 기록 ${dLeft}건(학습 기록·최근 본 용어)`);

  // 다른 브라우저(새 컨텍스트)에서 같은 진행률(완료 기준)
  const a2 = await login(browser, users.A);
  await a2.page.goto(`${base}/`);
  const total = await a2.page.locator(".progress-total").textContent({ timeout: 30_000 });
  check(/^1 \/ \d+ 완독$/.test((total ?? "").trim()), `다른 브라우저에서 같은 진행률: ${total?.trim()}`);
  await a2.context.close();

  // 화면에서 탈퇴: 비밀번호 재확인(Cognito ChangePassword 같은 값) → 확인 대화상자 → 탈퇴
  await a.page.goto(`${base}/me`);
  const section = a.page.locator(".withdraw");
  await section.getByLabel("비밀번호", { exact: true }).fill(password);
  await section.getByRole("button", { name: "비밀번호 확인" }).click();
  // 대화상자 안의 "탈퇴" 버튼도 .btn-danger라서 "탈퇴하기" 글자로 좁힌다
  await section.locator("button.btn-danger:not([disabled])", { hasText: "탈퇴하기" }).waitFor({ timeout: 15_000 });
  check(true, "비밀번호 재확인(실제 Cognito) → 탈퇴 버튼 켜짐");
  await section.getByRole("button", { name: "탈퇴하기" }).click();
  const withdrawRes = a.page.waitForResponse((r) => r.request().method() === "DELETE" && new URL(r.url()).pathname === "/api/account", { timeout: 30_000 });
  await a.page.getByRole("dialog", { name: "정말 탈퇴할까요?" }).getByRole("button", { name: "탈퇴", exact: true }).click();
  const withdrawStatus = (await withdrawRes).status();
  check(withdrawStatus < 300, `실제 토큰으로 ${WITHDRAW_ROUTE} → ${withdrawStatus}(화면 탈퇴)`);
  await a.page.getByRole("status").filter({ hasText: "탈퇴했어요" }).waitFor({ timeout: 30_000 });
  check(true, "화면에서 탈퇴 → 홈 안내");

  let cognitoGone = false;
  try {
    cognito("admin-get-user", "--username", users.A);
  } catch (e) {
    cognitoGone = String(e).includes("UserNotFoundException");
  }
  check(cognitoGone, "Cognito에서 A 삭제됨");
  if (cognitoGone) created.splice(created.indexOf(users.A), 1);

  // 탈퇴 직후 예전 토큰(아직 유효)으로 저장 → 거부, 정리 후 테이블에 A 기록 0건
  const after = await api("/api/progress/xss", { method: "PUT", token: a.token, body: { read: true, source: "manual" } });
  check(after.status === 403, `탈퇴 직후 예전 토큰으로 PUT → ${after.status}(거부)`);
  const viewAfter = await api("/api/activity/xss", { method: "PUT", token: a.token });
  check(viewAfter.status === 403, `탈퇴 직후 예전 토큰으로 최근 본 용어 PUT → ${viewAfter.status}(거부)`);
  let left = recordCount(subA);
  let viewsLeft = viewCount(subA);
  for (let i = 0; i < 30 && left + viewsLeft > 0; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    left = recordCount(subA);
    viewsLeft = viewCount(subA);
  }
  check(left === 0, `정리 후 테이블에 A 기록 ${left}건`);
  check(viewsLeft === 0, `정리 후 RecentView에 A 기록 ${viewsLeft}건`);
  // 탈퇴 직후 고아 정리를 돌려도: A는 탈퇴 표시만 남아 고아로 잡히지 않고, #deleted는 남아 예전 토큰의 저장을 계속 막는다
  const sweptA = runSweep(subA);
  const markerLeft = itemsOf(apiOutputs.TableName!, subA).some((i) => i.termId.S === "#deleted");
  check(sweptA.status === "done" && sweptA.orphans === 0 && markerLeft, `탈퇴 직후 고아 정리(A만 대상) → ${JSON.stringify(sweptA)}, 탈퇴 표시 남음: ${markerLeft}`);
  const again = await api("/api/progress/tcp-handshake", { method: "PUT", token: a.token, body: { read: true, source: "manual" } });
  check(again.status === 403 && recordCount(subA) === 0, `정리 뒤에도 예전 토큰 PUT → ${again.status}, 테이블 0건 유지`);
  const viewAgain = await api("/api/activity/tcp-handshake", { method: "PUT", token: a.token });
  check(viewAgain.status === 403 && viewCount(subA) === 0, `정리 뒤에도 예전 토큰 최근 본 용어 PUT → ${viewAgain.status}, RecentView 0건 유지`);

  // 탈퇴 재인증(서버): 로그인한 지 5분이 넘은 토큰으로 API를 직접 불러 탈퇴 → 거부, 계정은 남는다
  const waitMs = cLoginAt + (REAUTH_MAX_AGE_SECONDS + 20) * 1000 - Date.now();
  if (waitMs > 0) {
    console.log(`오래된 토큰 검사: C가 로그인한 지 ${REAUTH_MAX_AGE_SECONDS + 20}초가 되도록 ${Math.ceil(waitMs / 1000)}초 기다립니다`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
  const staleRes = await api("/api/account", { method: "DELETE", token: c.token });
  const staleError = ((await staleRes.json().catch(() => ({}))) as { error?: string }).error;
  let cStillExists = true;
  try {
    cognito("admin-get-user", "--username", users.C);
  } catch {
    cStillExists = false;
  }
  check(staleRes.status === 403 && staleError === "reauth-required" && cStillExists, `5분 넘은 토큰으로 DELETE /api/account → ${staleRes.status} ${staleError ?? ""}(거부), 계정 남음: ${cStillExists}`);
} catch (e) {
  check(false, `진행 중 실패: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
} finally {
  await browser?.close();
  for (const email of [...created]) {
    try {
      cognito("admin-delete-user", "--username", email);
      check(true, `테스트 사용자 삭제: ${labelOf(email)}`);
    } catch (e) {
      check(false, `테스트 사용자 삭제 실패 → 남은 사용자: ${email} (콘솔: Cognito → 사용자 풀 → 사용자 관리 → 사용자) ${e instanceof Error ? e.message.split("\n")[0] : ""}`);
    }
  }
}

for (const [ok, what] of results) console.log(`${ok ? "통과" : "실패"}  ${what}`);
const failed = results.filter(([ok]) => !ok).length;
console.log(failed ? `smoke:progress 실패 ${failed}건 (${base})` : `smoke:progress 통과 ${results.length}건 (${base})`);
process.exit(failed ? 1 : 0);
