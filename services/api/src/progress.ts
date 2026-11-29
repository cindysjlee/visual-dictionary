// 학습 기록 API 처리(FR-PRG-01·02, FR-DEP-03). 사용자는 토큰의 sub로만 정한다(NFR-01): 경로·본문의 userId는 받지 않는다.
// 저장소는 인터페이스로 받아 단위 테스트한다(실제 구현은 dynamo.ts)
import { z } from "zod";
import { TERM_ID } from "./items.ts";

export { TERM_ID };

export type ProgressRecord = { termId: string; read: boolean; source: "completed" | "manual"; updatedAt: string };
/** 퀴즈 답 하나(docs/11 5.3): 고른 것은 보기 ID, correct는 브라우저가 채점한 값 */
export type QuizAnswer = { q: string; rev: number; choice: string; correct: boolean };
/** 퀴즈 기록(용어마다 하나). score·total·submittedAt은 서버가 정한다 */
export type QuizRecord = { termId: string; version: string; score: number; total: number; submittedAt: string; answers: QuizAnswer[] };
/** "노트 있음" 표시(본문은 싣지 않는다) */
export type NoteMark = { termId: string; updatedAt: string };

export interface ProgressRepo {
  /** 학습 기록·퀴즈 기록·노트 있음 표시(항목 SK로 분리, items.ts). 탈퇴 표시가 살아 있으면 withdrawn */
  list(userId: string): Promise<{ records: ProgressRecord[]; quizzes: QuizRecord[]; notes: NoteMark[]; withdrawn: boolean }>;
  /** 탈퇴 표시가 없을 때만 저장(TransactWriteItems ConditionCheck). 표시가 있으면 "withdrawn" */
  put(userId: string, record: ProgressRecord): Promise<"saved" | "withdrawn">;
}

export type ApiResult = { status: number; body?: unknown };

/**
 * 액세스 토큰일 때만 사용자(sub)를 돌려준다(DF-50). HTTP API JWT 인가는 aud(ID 토큰)와 client_id(액세스 토큰)를 모두 통과시키므로,
 * 토큰 종류를 여기서 다시 본다. ID 토큰에는 username 클레임이 없어 탈퇴가 잘못된 사용자 이름으로 진행될 수 있었다
 */
export function accessSubject(claims: Record<string, unknown>): string | null {
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  return claims.token_use === "access" && sub ? sub : null;
}

/** 본문 크기 상한(바이트): {"read":false,"source":"completed"}는 40바이트 남짓 */
export const MAX_BODY_BYTES = 1024;

// strictObject: userId 같은 다른 필드를 섞어 보내면 거부한다(본문으로 대상 사용자를 바꿀 수 없음)
const putBody = z.strictObject({ read: z.boolean(), source: z.enum(["completed", "manual"]) });

/** 경로의 용어 ID가 형식에 맞고 공개 용어인지(퀴즈·노트도 같은 규칙). 아니면 404 */
export const knownTerm = (termId: string | undefined, allowed: ReadonlySet<string>): termId is string => !!termId && termId.length <= 64 && TERM_ID.test(termId) && allowed.has(termId);

/** 요청 본문을 JSON으로 읽는다: 비었으면 400, 크기를 넘으면 413, JSON이 아니면 400. 본문 내용은 오류 메시지에 넣지 않는다 */
export function readJsonBody(rawBody: string | undefined, maxBytes: number): { ok: true; json: unknown } | { ok: false; result: ApiResult } {
  if (!rawBody) return { ok: false, result: { status: 400, body: { error: "empty-body" } } };
  if (Buffer.byteLength(rawBody) > maxBytes) return { ok: false, result: { status: 413, body: { error: "body-too-large" } } };
  try {
    return { ok: true, json: JSON.parse(rawBody) };
  } catch {
    return { ok: false, result: { status: 400, body: { error: "invalid-json" } } };
  }
}

export async function getProgress(userId: string, repo: ProgressRepo): Promise<ApiResult> {
  const { records, quizzes, notes, withdrawn } = await repo.list(userId);
  if (withdrawn) return { status: 403, body: { error: "withdrawn" } };
  return { status: 200, body: { records, quizzes, notes } };
}

export async function putProgress(
  userId: string,
  termId: string | undefined,
  rawBody: string | undefined,
  allowedTermIds: ReadonlySet<string>,
  repo: ProgressRepo,
  now = new Date(),
): Promise<ApiResult> {
  if (!termId || termId.length > 64 || !TERM_ID.test(termId) || !allowedTermIds.has(termId)) return { status: 404, body: { error: "unknown-term" } };
  if (!rawBody || Buffer.byteLength(rawBody) > MAX_BODY_BYTES) return { status: rawBody ? 413 : 400, body: { error: rawBody ? "body-too-large" : "empty-body" } };
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "invalid-json" } };
  }
  const parsed = putBody.safeParse(json);
  if (!parsed.success) return { status: 400, body: { error: "invalid-body" } };

  const record: ProgressRecord = { termId, ...parsed.data, updatedAt: now.toISOString() };
  if ((await repo.put(userId, record)) === "withdrawn") return { status: 403, body: { error: "withdrawn" } };
  return { status: 200, body: { record } };
}
