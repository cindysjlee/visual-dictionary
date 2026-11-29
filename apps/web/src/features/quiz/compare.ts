// 저장된 기록과 현재 문제 비교(docs/11 2.3): 순수 함수. 문제마다 같음·바뀜·새 문제로 가르고, 기록에만 있는 문제 수를 센다
import type { QuizQuestion } from "@app/content-schema/quiz";
import type { QuizAnswer, QuizRecord } from "../progress/api.ts";

export type Judged =
  | { kind: "same"; question: QuizQuestion; answer: QuizAnswer } // 같은 ID·같은 rev, 고른 보기가 지금도 있다: 기록을 그대로 보인다
  | { kind: "changed"; question: QuizQuestion } // 같은 ID인데 rev가 다르거나 고른 보기가 없다: 지난 답은 보일 수 없다
  | { kind: "new"; question: QuizQuestion }; // 기록에 없는 문제(예: 3번째 문제 추가)

export type Comparison = { items: Judged[]; removed: number; allSame: boolean };

export function compareRecord(questions: readonly QuizQuestion[], record: QuizRecord): Comparison {
  const byQ = new Map(record.answers.map((a) => [a.q, a]));
  const items = questions.map((question): Judged => {
    const answer = byQ.get(question.id);
    if (!answer) return { kind: "new", question };
    if (answer.rev !== question.rev || !question.choices.some((c) => c.id === answer.choice)) return { kind: "changed", question };
    return { kind: "same", question, answer };
  });
  const ids = new Set(questions.map((q) => q.id));
  const removed = record.answers.filter((a) => !ids.has(a.q)).length;
  return { items, removed, allSame: removed === 0 && items.every((i) => i.kind === "same") };
}
