// 퀴즈 결과 저장(PUT /api/quiz/{termId}, docs/11 5.3·5.5, FR-QZ-05·07). 사용자는 토큰의 sub로만 정한다(NFR-01).
// 채점은 브라우저가 한 값(correct)을 믿는다(사용자 결정, 점수 조작 방지 안 함). 서버가 정하는 값: 사용자, score(correct가 true인 수), total(답 수), submittedAt(서버 시계)
// 문제·보기 ID가 실제 문제에 있는지는 보지 않는다. 형식·개수·크기만 막아 항목 크기와 사용자당 항목 수(공개 용어 수)를 묶는다
import { z } from "zod";
import { knownTerm, MAX_BODY_BYTES, readJsonBody, type ApiResult, type QuizAnswer, type QuizRecord } from "./progress.ts";

export interface QuizRepo {
  /** 탈퇴 표시가 없을 때만 저장(TransactWriteItems ConditionCheck + Put). 같은 용어의 이전 기록은 덮어쓴다. 표시가 있으면 "withdrawn" */
  putQuiz(userId: string, quiz: QuizRecord): Promise<"saved" | "withdrawn">;
}

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

// strictObject: userId·score·total 같은 다른 필드를 섞어 보내면 거부한다(대상 사용자·점수를 본문으로 정할 수 없음)
const answer = z.strictObject({ q: slug.max(64), rev: z.number().int().min(1).max(999), choice: slug.max(24), correct: z.boolean() });
const body = z.strictObject({ version: z.string().regex(/^[0-9a-f]{12}$/), answers: z.array(answer).min(1).max(3) });

export async function putQuiz(
  userId: string,
  termId: string | undefined,
  rawBody: string | undefined,
  allowedTermIds: ReadonlySet<string>,
  repo: QuizRepo,
  now = new Date(),
): Promise<ApiResult> {
  if (!knownTerm(termId, allowedTermIds)) return { status: 404, body: { error: "unknown-term" } };
  const read = readJsonBody(rawBody, MAX_BODY_BYTES);
  if (!read.ok) return read.result;
  const parsed = body.safeParse(read.json);
  if (!parsed.success) return { status: 400, body: { error: "invalid-body" } };
  const { version, answers } = parsed.data;
  // 문제 ID는 이 용어의 것이어야 하고 중복이 없어야 한다(다른 용어 ID로 항목 크기를 늘릴 수 없게)
  const prefix = `${termId}-`;
  if (answers.some((a) => !a.q.startsWith(prefix)) || new Set(answers.map((a) => a.q)).size !== answers.length) return { status: 400, body: { error: "invalid-body" } };

  const quiz: QuizRecord = { termId, version, score: answers.filter((a: QuizAnswer) => a.correct).length, total: answers.length, submittedAt: now.toISOString(), answers };
  if ((await repo.putQuiz(userId, quiz)) === "withdrawn") return { status: 403, body: { error: "withdrawn" } };
  return { status: 200, body: { quiz } };
}
