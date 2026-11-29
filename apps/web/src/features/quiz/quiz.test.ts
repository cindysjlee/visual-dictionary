import { describe, expect, it } from "vitest";
import type { QuizQuestion } from "@app/content-schema/quiz";
import type { QuizRecord } from "../progress/api.ts";
import { compareRecord } from "./compare.ts";
import { gradeAnswers } from "./grade.ts";
import { inOrder, shuffle, shuffledOrders } from "./shuffle.ts";

const q = (id: string, rev = 1): QuizQuestion => ({
  id,
  rev,
  status: "draft",
  kind: "concept",
  basis: "description.how.1",
  stem: "질문 문장은 열 글자를 넘어야 합니다",
  choices: ["a", "b", "c", "d"].map((c) => ({ id: `c-${c}`, text: `보기 ${c}입니다`, ...(c === "b" ? {} : { why: "틀린 이유가 이 보기에 있습니다." }) })),
  answer: "c-b",
  explanation: "정답이 왜 맞는지에 대한 설명이 여기에 들어갑니다.",
});
const record = (answers: QuizRecord["answers"]): QuizRecord => ({ termId: "t", version: "0123456789ab", score: 1, total: answers.length, submittedAt: "2026-11-29T00:00:00.000Z", answers });

describe("채점", () => {
  it("보기 ID가 정답 ID와 같으면 맞고, 점수·문제 수·rev를 돌려준다", () => {
    const r = gradeAnswers([q("t-one", 2), q("t-two")], { "t-one": "c-b", "t-two": "c-a" });
    expect(r.score).toBe(1);
    expect(r.total).toBe(2);
    expect(r.answers).toEqual([
      { q: "t-one", rev: 2, choice: "c-b", correct: true },
      { q: "t-two", rev: 1, choice: "c-a", correct: false },
    ]);
  });
  it("안 고른 문제가 있으면 던진다(제출 버튼이 막는다)", () => {
    expect(() => gradeAnswers([q("t-one")], {})).toThrow("unanswered");
  });
});

describe("보기 섞기", () => {
  it("모든 보기가 한 번씩 들어가고 입력은 바뀌지 않는다", () => {
    const src = [1, 2, 3, 4];
    const out = shuffle(src, () => 0.3);
    expect([...out].sort()).toEqual([1, 2, 3, 4]);
    expect(src).toEqual([1, 2, 3, 4]);
  });
  it("난수가 다르면 순서가 달라지고, 같은 난수면 같다", () => {
    expect(shuffle([1, 2, 3, 4], () => 0)).not.toEqual(shuffle([1, 2, 3, 4], () => 0.99));
    expect(shuffle([1, 2, 3, 4], () => 0.5)).toEqual(shuffle([1, 2, 3, 4], () => 0.5));
  });
  it("문제마다 보기 ID 순서를 만들고, 그 순서대로 늘어놓아도 고르는 값은 ID다", () => {
    const qs = [q("t-one")];
    const orders = shuffledOrders(qs, () => 0);
    expect([...orders["t-one"]!].sort()).toEqual(["c-a", "c-b", "c-c", "c-d"]);
    const shown = inOrder(qs[0]!, orders["t-one"]);
    expect(shown.map((c) => c.id)).toEqual(orders["t-one"]);
    // 화면에서 몇 번째에 있든 저장되는 것은 보기 ID라 채점이 같다
    expect(gradeAnswers(qs, { "t-one": shown[0]!.id }).answers[0]!.choice).toBe(shown[0]!.id);
  });
  it("순서에 없는 보기는 뒤에 파일 순서로 붙는다", () => {
    expect(inOrder(q("t-one"), ["c-c"]).map((c) => c.id)).toEqual(["c-c", "c-a", "c-b", "c-d"]);
    expect(inOrder(q("t-one"), undefined)).toHaveLength(4);
  });
});

describe("기록 비교(docs/11 2.3)", () => {
  const qs = [q("t-one"), q("t-two")];
  it("같은 ID·같은 rev면 그대로", () => {
    const c = compareRecord(qs, record([{ q: "t-one", rev: 1, choice: "c-b", correct: true }, { q: "t-two", rev: 1, choice: "c-a", correct: false }]));
    expect(c.allSame).toBe(true);
    expect(c.items.map((i) => i.kind)).toEqual(["same", "same"]);
  });
  it("rev가 다르면 바뀐 문제", () => {
    const c = compareRecord([q("t-one", 2), q("t-two")], record([{ q: "t-one", rev: 1, choice: "c-b", correct: true }, { q: "t-two", rev: 1, choice: "c-a", correct: false }]));
    expect(c.items.map((i) => i.kind)).toEqual(["changed", "same"]);
    expect(c.allSame).toBe(false);
  });
  it("기록의 보기 ID가 지금 문제에 없으면 바뀐 문제와 같게", () => {
    expect(compareRecord(qs, record([{ q: "t-one", rev: 1, choice: "gone", correct: false }, { q: "t-two", rev: 1, choice: "c-a", correct: false }])).items[0]!.kind).toBe("changed");
  });
  it("기록에 없는 문제는 새 문제, 기록에만 있는 문제는 없어진 문제로 센다", () => {
    const c = compareRecord(qs, record([{ q: "t-one", rev: 1, choice: "c-b", correct: true }, { q: "t-gone", rev: 1, choice: "c-a", correct: false }]));
    expect(c.items.map((i) => i.kind)).toEqual(["same", "new"]);
    expect(c.removed).toBe(1);
    expect(c.allSame).toBe(false);
  });
});
