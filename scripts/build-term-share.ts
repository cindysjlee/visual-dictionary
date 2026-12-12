// 용어별 링크 미리보기용 HTML 만들기(CH-105). 빌드 마지막에 apps/web의 build가 부른다: node scripts/build-term-share.ts
// 메신저·SNS 크롤러는 JS를 돌리지 않아 모든 주소가 index.html의 기본 미리보기를 보였다. 그래서 published 용어마다
// dist/share/<id>.html을 만든다: dist/index.html과 같고 제목·설명·og:url(+ 용어 JSON preload)만 그 용어 것이다(앱은 그대로 부팅해 같은 화면을 그린다).
// CloudFront Function(infra/lib/web-stack.ts)이 /terms/<id>를 이 파일로 보낸다. og:image는 모든 용어가 사이트 소개 이미지 하나를 쓴다.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SITE_TITLE = "보안·CS 개념 시각화 사전"; // apps/web/src/pageMeta.ts의 SITE_TITLE과 같아야 한다(pageMeta.test.ts)

export type ShareTerm = { id: string; name: string; summary: string };

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** index.html의 메타 태그 하나의 content를 바꾼다. 태그가 없으면 던진다(index.html이 바뀌면 이 스크립트도 고친다) */
function setMeta(html: string, key: "name" | "property", name: string, value: string): string {
  const re = new RegExp(`(<meta ${key}="${name}" content=")[^"]*(")`);
  if (!re.test(html)) throw new Error(`index.html에 <meta ${key}="${name}">가 없습니다`);
  return html.replace(re, (_m, a: string, b: string) => `${a}${attr(value)}${b}`);
}

/** index.html을 그 용어의 미리보기 HTML로 바꾼다(origin: https://호스트, og:image의 절대 주소에서 읽는다) */
export function renderShare(html: string, term: ShareTerm, origin: string): string {
  const title = `${term.name} — ${SITE_TITLE}`;
  let out = html.replace(/<title>[^<]*<\/title>/, () => `<title>${attr(title)}</title>`);
  out = setMeta(out, "name", "description", term.summary);
  out = setMeta(out, "property", "og:title", title);
  out = setMeta(out, "property", "og:description", term.summary);
  out = setMeta(out, "name", "twitter:title", title);
  out = setMeta(out, "name", "twitter:description", term.summary);
  const url = `<meta property="og:url" content="${attr(`${origin}/terms/${term.id}`)}" />`;
  out = out.replace(/(<meta property="og:type"[^>]*>)/, (m) => `${m}\n    ${url}`);
  // 용어 JSON을 앱 JS와 동시에 받기 시작한다(JS → JSON 순서로 기다리던 첫 화면 지연을 줄임, CH-106).
  // useJson의 fetch(url)는 같은 출처 cors 요청이라 crossorigin(anonymous)이 있어야 미리 받은 응답을 다시 쓴다
  const preload = `<link rel="preload" href="/content/terms/${attr(term.id)}.json" as="fetch" crossorigin />`;
  return out.replace("</head>", () => `    ${preload}\n  </head>`);
}

export const originOf = (html: string): string => {
  const m = html.match(/<meta property="og:image" content="(https:\/\/[^/"]+)\//);
  if (!m) throw new Error("index.html의 og:image에서 사이트 주소를 읽지 못했습니다");
  return m[1]!;
};

if (process.argv[1]?.endsWith("build-term-share.ts")) {
  const dist = `${root}apps/web/dist/`;
  if (!existsSync(`${dist}index.html`)) throw new Error("apps/web/dist/index.html이 없습니다(vite build 뒤에 부르세요)");
  const html = readFileSync(`${dist}index.html`, "utf8");
  const origin = originOf(html);
  const termsDir = `${root}content/terms/`;
  mkdirSync(`${dist}share`, { recursive: true });
  let count = 0;
  for (const f of readdirSync(termsDir).filter((x) => x.endsWith(".json"))) {
    const t = JSON.parse(readFileSync(`${termsDir}${f}`, "utf8")) as ShareTerm & { status: string };
    if (t.status !== "published") continue;
    writeFileSync(`${dist}share/${t.id}.html`, renderShare(html, t, origin));
    count++;
  }
  console.log(`용어 미리보기 HTML ${count}개 생성: apps/web/dist/share/`);
}
