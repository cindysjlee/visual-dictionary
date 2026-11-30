// 가짜 기록 API(테스트·개발 빌드 전용, 배포 묶음에 없음). 가짜 인증의 토큰("fake-token:<이메일>")으로 사용자를 나눠 localStorage에 둔다.
// localStorage "fake-progress-fail"이 "1"이면 모든 요청이 실패한다(API 장애에도 재생은 그대로인지 E2E로 확인, NFR-02).
// 퀴즈 저장(putQuiz)만 실패시키려면 "fake-quiz-fail"에 상태 코드("401"·"403"·"429"·"500"·"offline")를 둔다(E2E가 오류 화면을 만든다, docs/11 10.2).
// 퀴즈 기록은 "fake-quiz" 키(이메일 → 용어 → 기록)에 둔다: E2E가 옛 버전 기록을 미리 넣어 "문제가 바뀐 경우"를 만든다
// 노트는 "fake-notes" 키(이메일 → 용어 → {text, rev, updatedAt})에 둔다. E2E가 이 값의 rev를 올려 "다른 창에서 바뀐" 충돌(409)을 만든다.
// 노트 저장(putNote)만 실패시키려면 "fake-note-fail"에, 노트 불러오기(getNote)만 실패시키려면 "fake-note-load-fail"에 상태 코드("401"·"403"·"429"·"500"·"offline")를 둔다
import { auth } from "../auth/store.ts";
import { checkNote } from "../notes/rules.ts";
import { ProgressError, type NoteDoc, type ProgressApi, type ProgressRecord, type QuizRecord } from "./api.ts";

const KEY = "fake-progress";
const VIEWS = "fake-activity";
type Views = Record<string, Record<string, string>>; // 이메일 → 용어 → 본 시각
type Store = Record<string, Record<string, ProgressRecord>>;
const QUIZ = "fake-quiz";
type Quizzes = Record<string, Record<string, QuizRecord>>;
const NOTES = "fake-notes";
type Notes = Record<string, Record<string, NoteDoc>>;
const readNotes = (): Notes => JSON.parse(localStorage.getItem(NOTES) ?? "{}") as Notes;
const TERM_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 흉내 낸 오류 값("401"·"403"·"429"·"500"·"offline") → 실제 서버 응답과 같은 오류 이름 */
function forcedFailure(value: string | null): ProgressError | null {
  if (!value) return null;
  if (value === "offline") return new ProgressError("ProgressFailed");
  if (value === "401") return new ProgressError("NotSignedIn", 401);
  if (value === "403") return new ProgressError("Withdrawn", 403);
  if (value === "429") return new ProgressError("RateLimited", 429);
  return new ProgressError("ProgressFailed", Number(value) || 500);
}
const readQuizzes = (): Quizzes => JSON.parse(localStorage.getItem(QUIZ) ?? "{}") as Quizzes;
const read = (): Store => JSON.parse(localStorage.getItem(KEY) ?? "{}") as Store;
const write = (s: Store) => localStorage.setItem(KEY, JSON.stringify(s));

async function user(): Promise<string> {
  if (localStorage.getItem("fake-progress-fail") === "1") throw new ProgressError("ProgressFailed", 503);
  const token = await auth.accessToken();
  if (!token?.startsWith("fake-token:")) throw new ProgressError("NotSignedIn", 401);
  return token.slice("fake-token:".length);
}

/** 실제 서버(docs/11 5.5)와 같은 형식 검사. 어긋나면 400이라 화면은 저장 실패로 본다 */
/** 서버는 strictObject라 정해진 필드 밖의 것(userId·score 등)이 있으면 400이다 */
const onlyKeys = (o: object, keys: string[]) => Object.keys(o).sort().join() === [...keys].sort().join();
const validSubmission = (termId: string, b: { version?: unknown; answers?: unknown }) =>
  onlyKeys(b, ["version", "answers"]) &&
  typeof b.version === "string" &&
  /^[0-9a-f]{12}$/.test(b.version) &&
  Array.isArray(b.answers) &&
  b.answers.length >= 1 &&
  b.answers.length <= 3 &&
  new Set(b.answers.map((a: { q: string }) => a.q)).size === b.answers.length &&
  b.answers.every(
    (a: { q: string; rev: number; choice: string; correct: boolean }) =>
      onlyKeys(a, ["q", "rev", "choice", "correct"]) &&
      a.q.startsWith(`${termId}-`) && a.q.length <= 64 && Number.isInteger(a.rev) && a.rev >= 1 && a.rev <= 999 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.choice) && a.choice.length <= 24 && typeof a.correct === "boolean",
  );

export const fakeProgressApi: ProgressApi = {
  async list() {
    const email = await user();
    // 노트는 본문 없이 "있음" 표시만(빈 노트는 뺀다), 서버와 같다
    const notes = Object.entries(readNotes()[email] ?? {})
      .filter(([, n]) => n.text !== "")
      .map(([termId, n]) => ({ termId, updatedAt: n.updatedAt }));
    return { records: Object.values(read()[email] ?? {}), quizzes: Object.values(readQuizzes()[email] ?? {}), notes };
  },
  async getNote(termId) {
    const email = await user();
    const failure = forcedFailure(localStorage.getItem("fake-note-load-fail"));
    if (failure) throw failure;
    if (termId.length > 64 || !TERM_FORMAT.test(termId)) throw new ProgressError("ProgressFailed", 404);
    return readNotes()[email]?.[termId] ?? null;
  },
  async putNote(termId, text, baseRev) {
    const email = await user();
    const failure = forcedFailure(localStorage.getItem("fake-note-fail"));
    if (failure) throw failure;
    // 실제 서버(docs/11 5.5)와 같은 순서: 용어 ID 형식(404) → 본문 12KB(413) → 본문 형식(400) → 글 규칙(400) → baseRev 조건(409)
    if (termId.length > 64 || !TERM_FORMAT.test(termId)) throw new ProgressError("ProgressFailed", 404);
    if (new TextEncoder().encode(JSON.stringify({ text, baseRev })).length > 12 * 1024) throw new ProgressError("ProgressFailed", 413);
    if (typeof text !== "string" || !Number.isInteger(baseRev) || baseRev < 0 || baseRev > 1_000_000) throw new ProgressError("ProgressFailed", 400);
    if (checkNote(text)) throw new ProgressError("ProgressFailed", 400);
    const all = readNotes();
    const current = all[email]?.[termId];
    // 조건부 쓰기: 새 노트(baseRev 0)는 항목이 없을 때만, 고치는 노트는 항목이 있고 rev가 같을 때만
    if (baseRev === 0 ? current : current?.rev !== baseRev) throw new ProgressError("Conflict", 409, current ?? null);
    const normalized = text.replace(/\r\n?/g, "\n");
    const saved: NoteDoc = { text: normalized, rev: (current?.rev ?? 0) + 1, updatedAt: new Date().toISOString() };
    localStorage.setItem(NOTES, JSON.stringify({ ...all, [email]: { ...all[email], [termId]: saved } }));
    return { rev: saved.rev, updatedAt: saved.updatedAt, length: [...normalized].length };
  },
  async putQuiz(termId, body) {
    const email = await user();
    const forced = localStorage.getItem("fake-quiz-fail");
    if (forced === "offline") throw new ProgressError("ProgressFailed");
    if (forced === "401") throw new ProgressError("NotSignedIn", 401);
    if (forced === "403") throw new ProgressError("Withdrawn", 403);
    if (forced === "429") throw new ProgressError("RateLimited", 429);
    if (forced) throw new ProgressError("ProgressFailed", Number(forced) || 500);
    // 실제 서버(docs/11 5.5)와 같은 순서: 용어 ID 형식(404) → 본문 1KB(413) → 본문 형식(400). 공개 용어 목록은 가짜가 모르므로 형식만 본다
    if (termId.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(termId)) throw new ProgressError("ProgressFailed", 404);
    if (JSON.stringify(body).length > 1024) throw new ProgressError("ProgressFailed", 413);
    if (!validSubmission(termId, body)) throw new ProgressError("ProgressFailed", 400);
    const record: QuizRecord = { termId, version: body.version, answers: body.answers, score: body.answers.filter((a) => a.correct).length, total: body.answers.length, submittedAt: new Date().toISOString() };
    const all = readQuizzes();
    localStorage.setItem(QUIZ, JSON.stringify({ ...all, [email]: { ...all[email], [termId]: record } }));
    return record;
  },
  async put(termId, read_, source) {
    const email = await user();
    const s = read();
    write({ ...s, [email]: { ...s[email], [termId]: { termId, read: read_, source, updatedAt: new Date().toISOString() } } });
  },
  async withdraw() {
    const email = await user();
    const s = read();
    delete s[email];
    write(s);
    const quizzes = readQuizzes();
    delete quizzes[email];
    localStorage.setItem(QUIZ, JSON.stringify(quizzes));
    const notes = readNotes();
    delete notes[email];
    localStorage.setItem(NOTES, JSON.stringify(notes));
    const views = JSON.parse(localStorage.getItem(VIEWS) ?? "{}") as Views;
    delete views[email];
    localStorage.setItem(VIEWS, JSON.stringify(views));
    const users = JSON.parse(localStorage.getItem("fake-auth-users") ?? "{}") as Record<string, unknown>;
    delete users[email];
    localStorage.setItem("fake-auth-users", JSON.stringify(users));
  },
  async listRecent() {
    const mine = (JSON.parse(localStorage.getItem(VIEWS) ?? "{}") as Views)[await user()] ?? {};
    return Object.entries(mine)
      .map(([termId, viewedAt]) => ({ termId, viewedAt }))
      .sort((a, b) => b.viewedAt.localeCompare(a.viewedAt))
      .slice(0, 10);
  },
  async recordView(termId) {
    const email = await user();
    const views = JSON.parse(localStorage.getItem(VIEWS) ?? "{}") as Views;
    views[email] = { ...views[email], [termId]: new Date().toISOString() };
    localStorage.setItem(VIEWS, JSON.stringify(views));
  },
};
