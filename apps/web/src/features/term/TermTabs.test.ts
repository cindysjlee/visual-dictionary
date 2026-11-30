// 용어 쪽 탭 상태(FR-DTL-06, docs/11 3.2·3.3): 보일 탭과 주소 값 해석
import { afterEach, describe, expect, it } from "vitest";
import { availableTabs, NOTES_ENABLED, notesEnabled, parseTab } from "./TermTabs.tsx";

const hook = globalThis as { __noNotes?: boolean };

describe("availableTabs: 노트 공개 스위치(notes)와 퀴즈 문제 유무(hasQuiz)로 정해진다", () => {
  it("노트가 꺼져 있고 퀴즈 문제도 없으면 설명 하나뿐(탭 줄 없음)", () => {
    expect(availableTabs({ hasQuiz: false, notes: false })).toEqual(["explain"]);
  });
  it("노트가 꺼져 있고 퀴즈 문제가 있으면 설명·퀴즈(노트 탭 없음)", () => {
    expect(availableTabs({ hasQuiz: true, notes: false })).toEqual(["explain", "quiz"]);
  });
  it("노트가 켜져 있으면 문제가 없는 용어도 설명·노트, 문제가 있으면 설명·퀴즈·노트", () => {
    expect(availableTabs({ hasQuiz: false, notes: true })).toEqual(["explain", "note"]);
    expect(availableTabs({ hasQuiz: true, notes: true })).toEqual(["explain", "quiz", "note"]);
  });
});

describe("공개 스위치(NOTES_ENABLED)와 화면의 연동", () => {
  afterEach(() => {
    delete hook.__noNotes;
  });

  it("스위치가 켜져 있어 운영 빌드에 노트 탭이 나온다: 탭 규칙에 스위치 값이 그대로 들어간다", () => {
    expect(NOTES_ENABLED).toBe(true);
    expect(notesEnabled()).toBe(NOTES_ENABLED);
    expect(availableTabs({ hasQuiz: true, notes: notesEnabled() })).toContain("note");
  });

  it("테스트 빌드는 __noNotes로 '노트가 꺼진 운영'을 만들 수 있고, 그러면 노트 탭이 사라진다(개인정보 문구도 같은 notesEnabled()를 따른다)", () => {
    hook.__noNotes = true; // vitest의 MODE는 "test"라 이 테스트용 조건이 살아 있다(운영 빌드에서는 빌드가 지운다: check:bundle)
    expect(notesEnabled()).toBe(false);
    expect(availableTabs({ hasQuiz: true, notes: notesEnabled() })).toEqual(["explain", "quiz"]);
    expect(availableTabs({ hasQuiz: false, notes: notesEnabled() })).toEqual(["explain"]);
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
