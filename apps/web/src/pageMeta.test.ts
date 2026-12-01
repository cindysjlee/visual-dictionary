// 쪽별 제목(pageMeta.ts): 정해진 화면의 제목 표와 제목 형식. 탭 제목·설명이 실제로 바뀌는지는 E2E(share.e2e.ts)가 본다
import { describe, expect, it } from "vitest";
import { SITE_TITLE, pageTitle, titleOf } from "./pageMeta.ts";

describe("titleOf", () => {
  it("정해진 화면은 제목이 있고, 끝의 /는 무시한다", () => {
    expect(titleOf("/terms")).toBe("용어 색인");
    expect(titleOf("/terms/")).toBe("용어 색인");
    expect(titleOf("/me")).toBe("내 단어장");
    expect(titleOf("/privacy")).toBe("개인정보처리방침");
    for (const p of ["login", "signup", "confirm", "reset", "callback"]) expect(titleOf(`/auth/${p}`)).toBeTruthy();
  });

  it("랜딩·소개·용어 상세·없는 주소는 undefined: 기본 제목 또는 그 화면이 직접 정한다", () => {
    for (const p of ["/", "/about", "/terms/csrf", "/no-such", "/auth/other"]) expect(titleOf(p)).toBeUndefined();
  });
});

describe("pageTitle", () => {
  it("'<쪽 이름> — 사이트 제목' 형식", () => {
    expect(pageTitle("CSRF")).toBe(`CSRF — ${SITE_TITLE}`);
    expect(SITE_TITLE).toBe("보안·CS 개념 시각화 사전"); // index.html의 기본 제목과 같아야 한다
  });
});
