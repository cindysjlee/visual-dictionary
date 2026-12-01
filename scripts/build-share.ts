// 공유 미리보기 이미지 만들기(한 번 돌려 결과를 커밋한다. 빌드 때마다 돌지 않는다): node scripts/build-share.ts
//   1) docs/design/og-image.svg   직접 그린 1200×630 시안(로고 윤곽선·도형·글자). 외부 이미지는 쓰지 않는다
//   2) apps/web/static/og-image.png   위 SVG를 Chrome으로 그린 PNG(링크 미리보기용: 메신저·SNS는 SVG를 못 읽는다)
//   3) apps/web/static/icon-192.png·icon-512.png   홈 화면 추가용 앱 아이콘(apple-touch-icon과 같은 종이 바탕 + ¶)
// 로고 윤곽선은 apps/web/src/logo/logoPaths.ts(scripts/build-logo.ts가 만든다), 색은 tokens.css(--la-*)의 라이트 값을 적는다(이미지는 CSS를 못 읽는다).
// 글자는 Pretendard(node_modules/pretendard)를 data: 글꼴로 넣어 그린다. 저장되는 SVG는 글꼴을 품지 않으므로 Pretendard가 없는 곳에서는 다른 글꼴로 보인다(PNG가 기준)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { ICON, WORD } from "../apps/web/src/logo/logoPaths.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const C = { paper: "#f2f4f7", ink: "#141a28", sub: "#434c5f", rule: "#c2cad6", attack: "#a1341b", defense: "#1d4a9e", defenseBg: "#dbe5f6", mark: "#f6d965", card: "#fcfcfd" };
const FONT = "Pretendard, 'Noto Sans KR', sans-serif";

/** 1200×630. 왼쪽 위 로고, 가운데 질문 한 줄, 아래 공격 → 방어가 길목을 막는 작은 흐름도(공격은 어두운 면 + 흰 글자, 방어는 밝은 파랑 면 + 파란 테두리: 색만이 아니라 명도로도 구분) */
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="${FONT}">
  <rect width="1200" height="630" fill="${C.paper}"/>
  <path d="M64 40H1136M64 590H1136" stroke="${C.rule}" stroke-width="2"/>
  <g transform="translate(64 64) scale(1.55)">
    <g transform="translate(4 4) scale(.96)"><path fill="${C.mark}" d="${ICON.hl}"/><path fill="${C.ink}" d="${ICON.pil}"/></g>
    <g transform="translate(104 0)"><path fill="${C.mark}" d="${WORD.hl}"/><path fill="${C.ink}" d="${WORD.text}"/></g>
  </g>
  <rect x="262" y="355" width="368" height="26" transform="skewY(-1.2)" fill="${C.mark}"/>
  <text x="64" y="298" font-size="64" font-weight="800" fill="${C.ink}">공격은 어떻게 진행되고,</text>
  <text x="64" y="378" font-size="64" font-weight="800" fill="${C.ink}">방어는 어디서 막힐까?</text>
  <text x="64" y="436" font-size="27" font-weight="500" fill="${C.sub}">XSS·CSRF 같은 보안 공격과 콜 스택·데드락 같은 CS 개념을</text>
  <text x="64" y="474" font-size="27" font-weight="500" fill="${C.sub}">단계별 그림으로 보고, 용어마다 3D 장면으로 돌려 보는 학습용 사전</text>
  <g font-size="26" font-weight="700" text-anchor="middle">
    <rect x="64" y="510" width="168" height="60" rx="12" fill="${C.attack}"/>
    <text x="148" y="548" fill="#ffffff">공격자</text>
    <path d="M240 540H420" stroke="${C.attack}" stroke-width="5" stroke-linecap="round"/>
    <path d="M410 526L432 540L410 554Z" fill="${C.attack}"/>
    <rect x="452" y="500" width="120" height="80" rx="12" fill="${C.defenseBg}" stroke="${C.defense}" stroke-width="4"/>
    <text x="512" y="548" fill="${C.defense}">방어</text>
    <path d="M580 540H640" stroke="${C.sub}" stroke-width="4" stroke-dasharray="3 10" stroke-linecap="round"/>
    <rect x="660" y="510" width="168" height="60" rx="12" fill="${C.card}" stroke="${C.ink}" stroke-width="3"/>
    <text x="744" y="548" fill="${C.ink}">서버</text>
  </g>
  <text x="1136" y="548" font-size="24" font-weight="600" text-anchor="end" fill="${C.sub}">단계별로 따라가며 배우는</text>
  <text x="1136" y="580" font-size="24" font-weight="600" text-anchor="end" fill="${C.sub}">보안·CS 개념 시각화</text>
</svg>
`;
writeFileSync(join(root, "docs/design/og-image.svg"), og);

/** 앱 아이콘: build-logo.ts의 app 타일과 같은 모양(iOS는 투명을 검게 채우므로 꽉 찬 종이 바탕) */
const tile = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="${C.paper}"/><g transform="translate(10 8) scale(.8)"><path fill="${C.mark}" d="${ICON.hl}"/><path fill="${C.ink}" d="${ICON.pil}"/></g></svg>`;

const font = readFileSync(join(root, "node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2")).toString("base64");
const faces = `<style>@font-face{font-family:Pretendard;src:url(data:font/woff2;base64,${font}) format("woff2-variations");font-weight:45 920}</style>`;
const staticDir = join(root, "apps/web/static");
const browser = await chromium.launch({ channel: "chrome" }); // E2E와 같은 설치된 Chrome
const page = await browser.newPage();
async function png(svg: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><head>${faces}</head><body style="margin:0">${svg}</body></html>`);
  await page.evaluate("document.fonts.ready"); // scripts의 타입 설정에는 DOM이 없어 문자열로 실행
  return page.locator("svg").screenshot();
}
writeFileSync(join(staticDir, "og-image.png"), await png(og, 1200, 630));
writeFileSync(join(staticDir, "icon-192.png"), await png(tile(192), 192, 192));
writeFileSync(join(staticDir, "icon-512.png"), await png(tile(512), 512, 512));
await browser.close();
console.log("공유 이미지 생성: docs/design/og-image.svg, static/og-image.png(1200×630)·icon-192.png·icon-512.png");
