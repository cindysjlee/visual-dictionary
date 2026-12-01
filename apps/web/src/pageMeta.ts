// 쪽별 제목·설명(브라우저 탭·기록·화면 읽기·JS를 돌리는 검색 엔진). index.html의 기본값 위에 화면이 열려 있는 동안만 덮고, 떠나면 되돌린다.
// 한계: 정적 호스팅이라 모든 주소가 같은 index.html을 받는다. 메신저·SNS 링크 미리보기는 JS를 돌리지 않으므로 어느 주소든 index.html의 기본 og 값(사이트 소개 + og-image.png)이 나온다
import { useEffect } from "react";

export const SITE_TITLE = "보안·CS 개념 시각화 사전";
export const pageTitle = (name: string) => `${name} — ${SITE_TITLE}`;

const ROUTE_TITLES: Record<string, string> = {
  "/terms": "용어 색인",
  "/auth/login": "로그인",
  "/auth/signup": "회원가입",
  "/auth/confirm": "이메일 인증",
  "/auth/reset": "비밀번호 재설정",
  "/auth/callback": "로그인 중",
  "/me": "내 단어장",
  "/privacy": "개인정보처리방침",
};
/** 용어 상세·404는 화면이 직접 정한다. 랜딩(/, /about)은 index.html의 기본 제목을 그대로 쓴다 */
export const titleOf = (pathname: string): string | undefined => ROUTE_TITLES[pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname];

/** [선택자, 속성, 값 종류]: 제목은 og/twitter 제목, 설명은 description/og/twitter 설명 */
const TARGETS = [
  ['meta[name="description"]', "content", "description"],
  ['meta[property="og:title"]', "content", "title"],
  ['meta[property="og:description"]', "content", "description"],
  ['meta[name="twitter:title"]', "content", "title"],
  ['meta[name="twitter:description"]', "content", "description"],
] as const;

/** title이 없으면 아무것도 하지 않는다(기본값 유지). description이 없으면 설명 계열은 건드리지 않는다 */
export function usePageMeta(title: string | undefined, description?: string) {
  useEffect(() => {
    if (!title) return;
    const full = pageTitle(title);
    const before = document.title;
    document.title = full;
    const undo: (() => void)[] = [];
    for (const [selector, attr, kind] of TARGETS) {
      const el = document.head.querySelector(selector);
      const value = kind === "title" ? full : description;
      if (!el || value === undefined) continue;
      const prev = el.getAttribute(attr) ?? "";
      el.setAttribute(attr, value);
      undo.push(() => el.setAttribute(attr, prev));
    }
    return () => {
      document.title = before;
      for (const u of undo) u();
    };
  }, [title, description]);
}
