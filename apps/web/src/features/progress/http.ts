// 실제 기록 API(배포 빌드). 같은 출처의 /api/*(CloudFront → API Gateway)라 CSP connect-src는 'self'로 충분하다
import { auth } from "../auth/store.ts";
import { ProgressError, type NoteDoc, type NoteSaved, type ProgressApi, type ProgressSnapshot, type QuizRecord, type ViewRecord } from "./api.ts";

async function call(method: "GET" | "PUT" | "DELETE", path: string, body?: unknown): Promise<unknown> {
  const token = await auth.accessToken();
  if (!token) throw new ProgressError("NotSignedIn", 401);
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      cache: "no-store",
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ProgressError("ProgressFailed");
  }
  if (res.status === 403) {
    const error = ((await res.json().catch(() => ({}))) as { error?: string }).error;
    throw new ProgressError(error === "reauth-required" ? "ReauthRequired" : "Withdrawn", 403);
  }
  if (res.status === 429) throw new ProgressError("RateLimited", 429);
  if (res.status === 409) {
    // 노트 충돌: 서버의 지금 노트(없으면 null)를 오류에 실어 화면이 고르게 한다. 모양이 이상하면 충돌로 다루지 않는다(내 글을 서버 값으로 바꾸지 않게)
    const note = ((await res.json().catch(() => ({}))) as { note?: unknown }).note;
    const doc = note as { text?: unknown; rev?: unknown; updatedAt?: unknown } | null | undefined;
    if (doc === null) throw new ProgressError("Conflict", 409, null);
    if (doc && typeof doc.text === "string" && Number.isInteger(doc.rev) && typeof doc.updatedAt === "string") throw new ProgressError("Conflict", 409, doc as NoteDoc);
    throw new ProgressError("ProgressFailed", 409);
  }
  if (!res.ok) throw new ProgressError(res.status === 401 ? "NotSignedIn" : "ProgressFailed", res.status);
  return res.status === 204 ? undefined : res.json();
}

export const httpProgressApi: ProgressApi = {
  async list() {
    const r = (await call("GET", "/api/progress")) as Partial<ProgressSnapshot>;
    return { records: r.records ?? [], quizzes: r.quizzes ?? [], notes: r.notes ?? [] };
  },
  async putQuiz(termId, body) {
    return ((await call("PUT", `/api/quiz/${encodeURIComponent(termId)}`, body)) as { quiz: QuizRecord }).quiz;
  },
  async getNote(termId) {
    return ((await call("GET", `/api/notes/${encodeURIComponent(termId)}`)) as { note: NoteDoc | null }).note;
  },
  async putNote(termId, text, baseRev) {
    return ((await call("PUT", `/api/notes/${encodeURIComponent(termId)}`, { text, baseRev })) as { note: NoteSaved }).note;
  },
  async put(termId, read, source) {
    await call("PUT", `/api/progress/${encodeURIComponent(termId)}`, { read, source });
  },
  async withdraw() {
    await call("DELETE", "/api/account");
  },
  async listRecent() {
    return ((await call("GET", "/api/activity")) as { recent: ViewRecord[] }).recent;
  },
  async recordView(termId) {
    await call("PUT", `/api/activity/${encodeURIComponent(termId)}`);
  },
};
