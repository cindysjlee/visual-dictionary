// 채점(브라우저, docs/11 0절 "채점"): 고른 보기 ID가 정답 ID와 같으면 맞음. 서버는 점수를 믿는 값으로 받는다(조작 방지 안 함, 사용자 결정)
import type { QuizQuestion } from "@app/content-schema/quiz";
import type { QuizAnswer } from "../progress/api.ts";

/** picks: 문제 ID → 고른 보기 ID. 모두 골랐을 때만 부른다(제출 버튼이 그때만 켜진다) */
export function gradeAnswers(questions: readonly QuizQuestion[], picks: Readonly<Record<string, string>>): { answers: QuizAnswer[]; score: number; total: number } {
  const answers = questions.map((q): QuizAnswer => {
    const choice = picks[q.id];
    if (choice === undefined) throw new Error(`unanswered:${q.id}`);
    return { q: q.id, rev: q.rev, choice, correct: choice === q.answer };
  });
  return { answers, score: answers.filter((a) => a.correct).length, total: answers.length };
}
