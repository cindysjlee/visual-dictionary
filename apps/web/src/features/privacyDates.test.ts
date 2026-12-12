// 개인정보처리방침 날짜(privacyDates.ts): 노트 날짜는 퀴즈 날짜와 같거나 뒤, 퀴즈 날짜는 제정·정비 시행일과 같거나 뒤(시행일 = 가장 늦은 항목의 날짜)
import { describe, expect, it } from "vitest";
import { PRIVACY_BASE_DATE, PRIVACY_NOTE_DATE, PRIVACY_QUIZ_DATE, PRIVACY_STORAGE_DATE } from "./privacyDates.ts";

const parse = (s: string) => {
  const m = /^(\d{4})년 (\d{1,2})월 (\d{1,2})일$/.exec(s);
  expect(m, s).not.toBeNull();
  return Date.UTC(Number(m![1]), Number(m![2]) - 1, Number(m![3]));
};

describe("개인정보처리방침 날짜", () => {
  it("모두 'YYYY년 M월 D일' 형식이고 실제 있는 날짜", () => {
    for (const d of [PRIVACY_BASE_DATE, PRIVACY_QUIZ_DATE, PRIVACY_NOTE_DATE, PRIVACY_STORAGE_DATE]) expect(new Date(parse(d)).getUTCDate()).toBe(Number(/(\d{1,2})일$/.exec(d)![1]));
  });
  it("노트 ≥ 퀴즈 ≥ 제정·정비 시행일(변경 이력이 시간순)", () => {
    expect(parse(PRIVACY_STORAGE_DATE)).toBeGreaterThanOrEqual(parse(PRIVACY_NOTE_DATE));
    expect(parse(PRIVACY_NOTE_DATE)).toBeGreaterThanOrEqual(parse(PRIVACY_QUIZ_DATE));
    expect(parse(PRIVACY_QUIZ_DATE)).toBeGreaterThanOrEqual(parse(PRIVACY_BASE_DATE));
  });
  it("퀴즈 항목은 2026년 11월 30일에 이미 배포됐다(그 날짜는 바꾸지 않는다)", () => {
    expect(PRIVACY_QUIZ_DATE).toBe("2026년 11월 30일");
  });
});
