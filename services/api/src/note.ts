// 노트(GET·PUT /api/notes/{termId}, docs/11 4절·5절, FR-NT). 일반 텍스트로만 다룬다(HTML·마크다운 해석 없음, 본문을 로그에 남기지 않음).
// 사용자는 토큰의 sub로만 정한다. 저장은 baseRev가 지금 rev와 같을 때만(조건부 쓰기), 다르면 409로 서버의 지금 노트를 돌려준다
import { z } from "zod";
import { knownTerm, readJsonBody, type ApiResult } from "./progress.ts";

/** 노트 글자 수 상한(유니코드 코드 포인트). 화면(N 단계)도 이 값을 쓴다 */
export const NOTE_MAX_CHARS = 2000;
/** 본문 크기 상한(바이트): 2,000자 × UTF-8 최대 4바이트 + JSON 이스케이프 여유 */
export const NOTE_MAX_BODY_BYTES = 12 * 1024;
export const MAX_REV = 1_000_000;

export type NoteDoc = { text: string; rev: number; updatedAt: string };
export type NoteSaved = { rev: number; updatedAt: string; length: number };

export interface NoteRepo {
  /** 내 노트 하나(없으면 null). 탈퇴 표시가 살아 있으면 withdrawn(같은 파티션을 Query 두 번, GetItem 권한 없이) */
  getNote(userId: string, termId: string): Promise<{ note: NoteDoc | null; withdrawn: boolean }>;
  /** baseRev가 지금 rev와 같을 때만 저장(새 노트는 0). 다르면 conflict와 지금 노트. 탈퇴 표시가 있으면 withdrawn */
  putNote(userId: string, termId: string, text: string, baseRev: number, now: Date): Promise<{ status: "saved"; rev: number; updatedAt: string } | { status: "conflict"; note: NoteDoc | null } | { status: "withdrawn" }>;
}

const body = z.strictObject({ text: z.string(), baseRev: z.number().int().min(0).max(MAX_REV) });

/** 허용하는 제어 문자는 줄바꿈(\n)과 탭(\t)뿐. 그 밖의 U+0000~U+001F, U+007F는 거부 */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;
/** 짝 없는 서로게이트(JSON의 "\ud800" 같은 값)는 UTF-8로 저장할 수 없다 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** 줄바꿈을 \n으로 맞춘 본문을 돌려준다. 규칙을 어기면 이유(본문은 담지 않는다) */
export function normalizeNote(raw: string): { ok: true; text: string } | { ok: false; reason: "control" | "surrogate" | "too-long" } {
  const text = raw.replace(/\r\n?/g, "\n");
  if (CONTROL.test(text)) return { ok: false, reason: "control" };
  if (LONE_SURROGATE.test(text)) return { ok: false, reason: "surrogate" };
  if ([...text].length > NOTE_MAX_CHARS) return { ok: false, reason: "too-long" };
  return { ok: true, text };
}

export async function getNote(userId: string, termId: string | undefined, allowedTermIds: ReadonlySet<string>, repo: NoteRepo): Promise<ApiResult> {
  if (!knownTerm(termId, allowedTermIds)) return { status: 404, body: { error: "unknown-term" } };
  const { note, withdrawn } = await repo.getNote(userId, termId);
  if (withdrawn) return { status: 403, body: { error: "withdrawn" } };
  return { status: 200, body: { note } };
}

export async function putNote(
  userId: string,
  termId: string | undefined,
  rawBody: string | undefined,
  allowedTermIds: ReadonlySet<string>,
  repo: NoteRepo,
  now = new Date(),
): Promise<ApiResult> {
  if (!knownTerm(termId, allowedTermIds)) return { status: 404, body: { error: "unknown-term" } };
  const read = readJsonBody(rawBody, NOTE_MAX_BODY_BYTES);
  if (!read.ok) return read.result;
  const parsed = body.safeParse(read.json);
  if (!parsed.success) return { status: 400, body: { error: "invalid-body" } };
  const note = normalizeNote(parsed.data.text);
  if (!note.ok) return { status: 400, body: { error: "invalid-text", reason: note.reason } };

  const r = await repo.putNote(userId, termId, note.text, parsed.data.baseRev, now);
  if (r.status === "withdrawn") return { status: 403, body: { error: "withdrawn" } };
  if (r.status === "conflict") return { status: 409, body: { error: "conflict", note: r.note } };
  return { status: 200, body: { note: { rev: r.rev, updatedAt: r.updatedAt, length: [...note.text].length } } };
}
