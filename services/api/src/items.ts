// LearningRecord 항목 분류(docs/11 5.2·5.4): 한 테이블(PK userId, SK termId)에 학습 기록·퀴즈 기록·노트·탈퇴 표시가 함께 있다.
// SK 모양으로 가른다: "<용어 ID>" = 학습 기록, "quiz:<용어 ID>" = 퀴즈 기록, "note:<용어 ID>" = 노트, "#…" = 내부 표시(탈퇴 표시).
// 예전에는 "#"로 시작하지 않는 항목을 모두 학습 기록(완독)으로 돌려줘, 퀴즈·노트 항목이 완독 수에 섞였다(CH-87). 순수 함수라 단위 테스트로 고정한다
import type { NoteMark, ProgressRecord, QuizRecord } from "./progress.ts";

/** 용어 ID 형식(content-schema와 같음): 소문자·숫자·하이픈, 64자 이하. ":"·"#"이 없어 퀴즈·노트·내부 키와 겹칠 수 없다 */
export const TERM_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const QUIZ_PREFIX = "quiz:";
export const NOTE_PREFIX = "note:";
export const quizKey = (termId: string) => `${QUIZ_PREFIX}${termId}`;
export const noteKey = (termId: string) => `${NOTE_PREFIX}${termId}`;

/** 테이블에서 읽은 항목(필요한 속성만) */
export type Item = {
  userId: string;
  termId: string;
  read?: boolean;
  source?: ProgressRecord["source"];
  updatedAt?: string;
  viewedAt?: string;
  ttl?: number;
  // 퀴즈 기록
  version?: string;
  answers?: QuizRecord["answers"];
  score?: number;
  total?: number;
  submittedAt?: string;
  // 노트
  text?: string;
  rev?: number;
};

const isTermId = (s: string) => s.length <= 64 && TERM_ID.test(s);

/** 항목을 학습 기록·퀴즈 기록·노트 있음 표시로 나눈다. 노트 본문은 버린다(목록 응답에 싣지 않음), 빈 노트(비운 노트)는 "있음"이 아니다 */
export function splitItems(items: readonly Item[]): { records: ProgressRecord[]; quizzes: QuizRecord[]; notes: NoteMark[] } {
  const records: ProgressRecord[] = [];
  const quizzes: QuizRecord[] = [];
  const notes: NoteMark[] = [];
  for (const i of items) {
    if (i.termId.startsWith(QUIZ_PREFIX)) {
      const termId = i.termId.slice(QUIZ_PREFIX.length);
      if (isTermId(termId)) quizzes.push({ termId, version: i.version ?? "", score: i.score ?? 0, total: i.total ?? 0, submittedAt: i.submittedAt ?? "", answers: i.answers ?? [] });
    } else if (i.termId.startsWith(NOTE_PREFIX)) {
      const termId = i.termId.slice(NOTE_PREFIX.length);
      if (isTermId(termId) && (i.text ?? "") !== "") notes.push({ termId, updatedAt: i.updatedAt ?? "" });
    } else if (isTermId(i.termId)) {
      records.push({ termId: i.termId, read: Boolean(i.read), source: i.source ?? "manual", updatedAt: i.updatedAt ?? "" });
    }
  }
  return { records, quizzes, notes };
}
