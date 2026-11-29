// 용어 쪽 탭 상태(FR-DTL-06, docs/11 3.2·3.3): 보일 탭과 주소 값 해석
import { describe, expect, it } from "vitest";
import { availableTabs, NOTES_ENABLED, parseTab } from "./TermTabs.tsx";

describe("availableTabs", () => {
  it("운영(자리 표시 없음)에서 퀴즈 문제가 없고 노트를 아직 공개하지 않았으면 설명 하나뿐(탭 줄 없음)", () => {
    expect(NOTES_ENABLED).toBe(false);
    expect(availableTabs({ hasQuiz: false, preview: false })).toEqual(["explain"]);
  });
  it("퀴즈 문제가 있으면 퀴즈 탭이 생긴다", () => {
    expect(availableTabs({ hasQuiz: true, preview: false })).toEqual(["explain", "quiz"]);
  });
  it("개발·테스트 빌드의 자리 표시는 노트만 더한다(퀴즈는 문제가 있어야 나온다)", () => {
    expect(availableTabs({ hasQuiz: false, preview: true })).toEqual(["explain", "note"]);
    expect(availableTabs({ hasQuiz: true, preview: true })).toEqual(["explain", "quiz", "note"]);
  });
});

describe("parseTab", () => {
  const all = ["explain", "quiz", "note"] as const;
  it("아는 값은 그 탭", () => {
    expect(parseTab("quiz", all)).toBe("quiz");
    expect(parseTab("note", all)).toBe("note");
  });
  it("없음·빈 값·모르는 값·대소문자가 다른 값은 설명", () => {
    for (const v of [null, "", "xyz", "QUIZ", "explain "]) expect(parseTab(v, all)).toBe("explain");
  });
  it("보이지 않는 탭을 주소로 불러도 설명(운영에서 ?tab=quiz)", () => {
    expect(parseTab("quiz", ["explain"])).toBe("explain");
    expect(parseTab("note", ["explain", "quiz"])).toBe("explain");
  });
});
