// 퀴즈·노트 서버(docs/11 5절) 단위 테스트: 저장소는 실제(dynamo.ts)와 같은 규칙의 메모리 구현(탈퇴 표시면 거부, 노트는 baseRev 조건부 쓰기)
import { describe, expect, it, vi } from "vitest";
import { cleanup, deletable } from "./cleanup.ts";
import { progressHandler } from "./handlers.ts";
import { noteKey, quizKey, splitItems, type Item } from "./items.ts";
import { getNote, NOTE_MAX_BODY_BYTES, NOTE_MAX_CHARS, normalizeNote, putNote, type NoteDoc, type NoteRepo } from "./note.ts";
import { sweepOrphans } from "./orphans.ts";
import { getProgress, putProgress, type ProgressRepo } from "./progress.ts";
import { putQuiz, type QuizRepo } from "./quiz.ts";

const TERMS = new Set(["csrf", "xss"]);
const T0 = new Date("2026-11-29T09:00:00.000Z");

function memory() {
  const items = new Map<string, Item>();
  const withdrawn = new Set<string>();
  const k = (u: string, sk: string) => `${u}\u0000${sk}`;
  const itemsOf = (u: string) => [...items.values()].filter((i) => i.userId === u);
  const progress: ProgressRepo = {
    async list(u) {
      return { withdrawn: withdrawn.has(u), ...splitItems(itemsOf(u)) };
    },
    async put(u, r) {
      if (withdrawn.has(u)) return "withdrawn";
      items.set(k(u, r.termId), { userId: u, ...r });
      return "saved";
    },
  };
  const quiz: QuizRepo = {
    async putQuiz(u, q) {
      if (withdrawn.has(u)) return "withdrawn";
      const { termId, ...rest } = q;
      items.set(k(u, quizKey(termId)), { userId: u, termId: quizKey(termId), ...rest });
      return "saved";
    },
  };
  const readNote = (u: string, termId: string): NoteDoc | null => {
    const i = items.get(k(u, noteKey(termId)));
    return i ? { text: i.text ?? "", rev: i.rev ?? 0, updatedAt: i.updatedAt ?? "" } : null;
  };
  const note: NoteRepo = {
    async getNote(u, termId) {
      return { note: readNote(u, termId), withdrawn: withdrawn.has(u) };
    },
    async putNote(u, termId, text, baseRev, now) {
      if (withdrawn.has(u)) return { status: "withdrawn" };
      const cur = readNote(u, termId);
      // dynamo.ts와 같은 조건: baseRev 0이면 항목이 없을 때만, 아니면 항목이 있고 rev가 baseRev일 때만
      if (baseRev === 0 ? cur !== null : cur === null || cur.rev !== baseRev) return { status: "conflict", note: cur };
      const rev = baseRev + 1;
      items.set(k(u, noteKey(termId)), { userId: u, termId: noteKey(termId), text, rev, updatedAt: now.toISOString() });
      return { status: "saved", rev, updatedAt: now.toISOString() };
    },
  };
  return { items, withdrawn, itemsOf, progress, quiz, note };
}

const ans = (q: string, choice: string, correct: boolean, rev = 1) => ({ q, rev, choice, correct });
const quizBody = (answers: unknown[], version = "0123456789ab") => JSON.stringify({ version, answers });
const THREE = [ans("csrf-trust-cookie", "cookie", true), ans("csrf-token-why", "drop-cookie", false), ans("csrf-token-where", "on-server-receive", true)];

describe("퀴즈 저장(PUT /api/quiz/{termId})", () => {
  it("저장하면 점수는 서버가 correct:true 수로 계산하고, 그 사용자의 GET /api/progress에만 보인다", async () => {
    const m = memory();
    const r = await putQuiz("A", "csrf", quizBody(THREE), TERMS, m.quiz, T0);
    expect(r).toEqual({ status: 200, body: { quiz: { termId: "csrf", version: "0123456789ab", score: 2, total: 3, submittedAt: T0.toISOString(), answers: THREE } } });
    expect(await getProgress("A", m.progress)).toMatchObject({ status: 200, body: { quizzes: [{ termId: "csrf", score: 2, total: 3 }] } });
    expect(await getProgress("B", m.progress)).toEqual({ status: 200, body: { records: [], quizzes: [], notes: [] } });
  });

  it("점수 계산은 가짜 API와 같다: 모두 맞음 3/3, 모두 틀림 0/3, 한 문제 1/1, 2문제 중 1", async () => {
    const vectors: [boolean[], number][] = [[[true, true, true], 3], [[false, false, false], 0], [[true], 1], [[false, true], 1]];
    for (const [flags, score] of vectors) {
      const m = memory();
      const answers = flags.map((c, i) => ans(`csrf-q${i}`, "cookie", c));
      const r = await putQuiz("A", "csrf", quizBody(answers), TERMS, m.quiz, T0);
      expect(r.body).toMatchObject({ quiz: { score, total: flags.length } });
    }
  });

  it("다시 제출하면 이전 기록을 덮어쓴다(항목은 용어당 하나, 퀴즈 버전도 새 값)", async () => {
    const m = memory();
    await putQuiz("A", "csrf", quizBody(THREE), TERMS, m.quiz, T0);
    await putQuiz("A", "csrf", quizBody([ans("csrf-trust-cookie", "password", false), ans("csrf-token-why", "unreadable", true)], "aaaaaaaaaaaa"), TERMS, m.quiz, new Date("2026-11-30T00:00:00.000Z"));
    const quizzes = (await m.progress.list("A")).quizzes;
    expect(quizzes).toHaveLength(1);
    expect(quizzes[0]).toMatchObject({ version: "aaaaaaaaaaaa", score: 1, total: 2, submittedAt: "2026-11-30T00:00:00.000Z" });
  });

  it.each([
    ["본문에 userId", JSON.stringify({ version: "0123456789ab", answers: [ans("csrf-a", "x", true)], userId: "B" })],
    ["본문에 score", JSON.stringify({ version: "0123456789ab", answers: [ans("csrf-a", "x", true)], score: 3 })],
    ["본문에 total", JSON.stringify({ version: "0123456789ab", answers: [ans("csrf-a", "x", true)], total: 3 })],
    ["답 안에 score", quizBody([{ ...ans("csrf-a", "x", true), score: 1 }])],
    ["버전이 대문자 16진수", quizBody([ans("csrf-a", "x", true)], "0123456789AB")],
    ["버전이 11자리", quizBody([ans("csrf-a", "x", true)], "0123456789a")],
    ["답이 0개", quizBody([])],
    ["답이 4개", quizBody([1, 2, 3, 4].map((i) => ans(`csrf-q${i}`, "x", true)))],
    ["문제 ID 중복", quizBody([ans("csrf-a", "x", true), ans("csrf-a", "y", false)])],
    ["다른 용어의 문제 ID", quizBody([ans("xss-a", "x", true)])],
    ["문제 ID 대문자", quizBody([ans("csrf-A", "x", true)])],
    ["문제 ID 64자 초과", quizBody([ans(`csrf-${"a".repeat(60)}`, "x", true)])],
    ["보기 ID 25자", quizBody([ans("csrf-a", "a".repeat(25), true)])],
    ["보기 ID에 공백", quizBody([ans("csrf-a", "a b", true)])],
    ["rev 0", quizBody([ans("csrf-a", "x", true, 0)])],
    ["rev 1000", quizBody([ans("csrf-a", "x", true, 1000)])],
    ["rev 실수", quizBody([ans("csrf-a", "x", true, 1.5)])],
    ["correct가 문자열", quizBody([{ q: "csrf-a", rev: 1, choice: "x", correct: "true" }])],
    ["JSON 아님", "answers=1"],
    ["빈 본문", ""],
  ])("400: %s", async (_, raw) => {
    const m = memory();
    expect((await putQuiz("A", "csrf", raw, TERMS, m.quiz, T0)).status).toBe(400);
    expect(m.items.size).toBe(0);
  });

  it("404: 없는·형식이 틀린·내부 키 같은 용어 ID", async () => {
    const m = memory();
    for (const id of ["no-such", "#deleted", "quiz:csrf", "note:csrf", "CSRF", undefined, "a".repeat(65)]) expect((await putQuiz("A", id, quizBody(THREE), TERMS, m.quiz, T0)).status).toBe(404);
    expect(m.items.size).toBe(0);
  });

  it("413: 본문이 1KB를 넘으면", async () => {
    const m = memory();
    expect((await putQuiz("A", "csrf", JSON.stringify({ version: "0123456789ab", answers: THREE, pad: "x".repeat(2000) }), TERMS, m.quiz, T0)).status).toBe(413);
  });

  it("403: 탈퇴 표시가 살아 있으면 저장하지 않는다", async () => {
    const m = memory();
    m.withdrawn.add("A");
    expect((await putQuiz("A", "csrf", quizBody(THREE), TERMS, m.quiz, T0)).status).toBe(403);
    expect(m.items.size).toBe(0);
  });
});

describe("노트 저장·읽기", () => {
  const body = (text: string, baseRev = 0) => JSON.stringify({ text, baseRev });

  it("새 노트(baseRev 0)를 저장하고 읽는다. 저장 응답에는 본문이 없다", async () => {
    const m = memory();
    const r = await putNote("A", "csrf", body("첫 노트\n둘째 줄"), TERMS, m.note, T0);
    expect(r).toEqual({ status: 200, body: { note: { rev: 1, updatedAt: T0.toISOString(), length: 9 } } });
    expect(JSON.stringify(r.body)).not.toContain("첫 노트");
    expect(await getNote("A", "csrf", TERMS, m.note)).toEqual({ status: 200, body: { note: { text: "첫 노트\n둘째 줄", rev: 1, updatedAt: T0.toISOString() } } });
  });

  it("노트가 없으면 note:null", async () => {
    expect(await getNote("A", "csrf", TERMS, memory().note)).toEqual({ status: 200, body: { note: null } });
  });

  it("baseRev가 지금 rev와 같으면 저장되어 rev가 1 오르고, 다르면 409와 서버의 지금 노트", async () => {
    const m = memory();
    await putNote("A", "csrf", body("v1"), TERMS, m.note, T0);
    expect((await putNote("A", "csrf", body("v2", 1), TERMS, m.note, T0)).body).toMatchObject({ note: { rev: 2 } });
    const stale = await putNote("A", "csrf", body("다른 창에서", 1), TERMS, m.note, T0);
    expect(stale).toEqual({ status: 409, body: { error: "conflict", note: { text: "v2", rev: 2, updatedAt: T0.toISOString() } } });
    expect((await getNote("A", "csrf", TERMS, m.note)).body).toMatchObject({ note: { text: "v2" } }); // 덮어쓰이지 않았다
  });

  it("이미 노트가 있는데 새 노트(baseRev 0)로 보내면 409", async () => {
    const m = memory();
    await putNote("A", "csrf", body("있음"), TERMS, m.note, T0);
    expect((await putNote("A", "csrf", body("새 노트인 줄 알고", 0), TERMS, m.note, T0)).status).toBe(409);
  });

  it("없는 노트에 baseRev 1 이상으로 저장하면 409(note: null) — rev를 건너뛰는 노트를 만들 수 없다", async () => {
    const m = memory();
    expect(await putNote("A", "csrf", body("x", 5), TERMS, m.note, T0)).toEqual({ status: 409, body: { error: "conflict", note: null } });
    expect(m.items.size).toBe(0);
  });

  it("비우기: 빈 본문도 저장되고(항목은 남음), GET /api/progress의 노트 있음에서는 빠진다", async () => {
    const m = memory();
    await putNote("A", "csrf", body("내용"), TERMS, m.note, T0);
    expect((await getProgress("A", m.progress)).body).toMatchObject({ notes: [{ termId: "csrf" }] });
    expect((await putNote("A", "csrf", body("", 1), TERMS, m.note, T0)).status).toBe(200);
    expect((await getNote("A", "csrf", TERMS, m.note)).body).toMatchObject({ note: { text: "", rev: 2 } });
    expect((await getProgress("A", m.progress)).body).toMatchObject({ notes: [] });
  });

  it("GET /api/progress의 노트 있음에는 본문이 없다", async () => {
    const m = memory();
    await putNote("A", "csrf", body("비밀 메모"), TERMS, m.note, T0);
    const r = await getProgress("A", m.progress);
    expect(r.body).toMatchObject({ notes: [{ termId: "csrf", updatedAt: T0.toISOString() }] });
    expect(JSON.stringify(r.body)).not.toContain("비밀 메모");
  });

  it("글자 수 경계: 2,000자는 저장, 2,001자는 400. 코드 포인트로 센다(이모지 하나 = 1자)", async () => {
    const m = memory();
    expect(NOTE_MAX_CHARS).toBe(2000);
    expect((await putNote("A", "csrf", body("가".repeat(2000)), TERMS, m.note, T0)).status).toBe(200);
    expect((await putNote("A", "xss", body("가".repeat(2001)), TERMS, m.note, T0)).status).toBe(400);
    expect((await putNote("B", "csrf", body("😀".repeat(2000)), TERMS, m.note, T0)).status).toBe(200); // UTF-16으로는 4,000 단위
    expect((await putNote("B", "xss", body("😀".repeat(2001)), TERMS, m.note, T0)).status).toBe(400);
  });

  it.each([
    ["널 문자", "a\u0000b"],
    ["벨", "a\u0007b"],
    ["이스케이프", "a\u001bb"],
    ["백스페이스", "a\u0008b"],
    ["DEL", "a\u007fb"],
    ["수직 탭", "a\u000bb"],
    ["짝 없는 서로게이트", "a\ud800b"],
  ])("400: 제어 문자·잘못된 문자 %s", async (_, text) => {
    const m = memory();
    expect((await putNote("A", "csrf", body(text), TERMS, m.note, T0)).status).toBe(400);
    expect(m.items.size).toBe(0);
  });

  it("줄바꿈·탭은 허용하고, CRLF·CR은 줄바꿈 하나로 바꿔 저장한다", async () => {
    const m = memory();
    await putNote("A", "csrf", body("a\tb\r\nc\rd\ne"), TERMS, m.note, T0);
    expect((await getNote("A", "csrf", TERMS, m.note)).body).toMatchObject({ note: { text: "a\tb\nc\nd\ne" } });
    expect(normalizeNote("x\r\ny")).toEqual({ ok: true, text: "x\ny" });
  });

  it("HTML·스크립트도 그대로 글자로 저장한다(해석하지 않음)", async () => {
    const m = memory();
    const evil = "<script>alert(1)</script><img src=x onerror=alert(1)> javascript:alert(1)";
    await putNote("A", "csrf", body(evil), TERMS, m.note, T0);
    expect((await getNote("A", "csrf", TERMS, m.note)).body).toMatchObject({ note: { text: evil } });
  });

  it.each([
    ["본문에 userId", JSON.stringify({ text: "x", baseRev: 0, userId: "B" })],
    ["text가 숫자", JSON.stringify({ text: 5, baseRev: 0 })],
    ["text 없음", JSON.stringify({ baseRev: 0 })],
    ["baseRev 없음", JSON.stringify({ text: "x" })],
    ["baseRev 음수", body("x", -1)],
    ["baseRev 실수", body("x", 0.5)],
    ["baseRev 상한 초과", body("x", 1_000_001)],
    ["JSON 아님", "text=x"],
    ["빈 본문", ""],
  ])("400: %s", async (_, raw) => {
    const m = memory();
    expect((await putNote("A", "csrf", raw, TERMS, m.note, T0)).status).toBe(400);
    expect(m.items.size).toBe(0);
  });

  it("413: 본문이 12KB를 넘으면", async () => {
    const m = memory();
    expect(NOTE_MAX_BODY_BYTES).toBe(12 * 1024);
    expect((await putNote("A", "csrf", body("a".repeat(NOTE_MAX_BODY_BYTES)), TERMS, m.note, T0)).status).toBe(413);
  });

  it("404: 없는 용어는 읽기·쓰기 모두", async () => {
    const m = memory();
    expect((await getNote("A", "no-such", TERMS, m.note)).status).toBe(404);
    expect((await putNote("A", "note:csrf", body("x"), TERMS, m.note, T0)).status).toBe(404);
  });

  it("403: 탈퇴 표시가 살아 있으면 읽기·쓰기 모두 거부", async () => {
    const m = memory();
    m.withdrawn.add("A");
    expect((await getNote("A", "csrf", TERMS, m.note)).status).toBe(403);
    expect((await putNote("A", "csrf", body("x"), TERMS, m.note, T0)).status).toBe(403);
    expect(m.items.size).toBe(0);
  });

  it("다른 사용자의 노트·퀴즈는 읽을 수도 쓸 수도 없다(사용자는 토큰의 sub로만)", async () => {
    const m = memory();
    await putNote("A", "csrf", body("A의 노트"), TERMS, m.note, T0);
    await putQuiz("A", "csrf", quizBody(THREE), TERMS, m.quiz, T0);
    expect(await getNote("B", "csrf", TERMS, m.note)).toEqual({ status: 200, body: { note: null } });
    expect((await getProgress("B", m.progress)).body).toEqual({ records: [], quizzes: [], notes: [] });
    await putNote("B", "csrf", body("B의 노트"), TERMS, m.note, T0); // B가 baseRev 0으로 써도 A의 것은 그대로
    expect((await getNote("A", "csrf", TERMS, m.note)).body).toMatchObject({ note: { text: "A의 노트", rev: 1 } });
    // 본문의 userId는 거부되므로 대상 사용자를 바꿀 방법이 없다
    expect((await putNote("B", "csrf", JSON.stringify({ text: "x", baseRev: 1, userId: "A" }), TERMS, m.note, T0)).status).toBe(400);
  });
});

describe("항목 분리(list 버그 수정): 퀴즈·노트가 학습 기록(완독)에 섞이지 않는다", () => {
  const read = (termId: string): Item => ({ userId: "A", termId, read: true, source: "completed", updatedAt: "2026-11-01T00:00:00.000Z" });
  const quiz = (termId: string): Item => ({ userId: "A", termId: quizKey(termId), version: "0123456789ab", score: 1, total: 2, submittedAt: "2026-11-02T00:00:00.000Z", answers: [] });
  const note = (termId: string, text = "메모"): Item => ({ userId: "A", termId: noteKey(termId), text, rev: 1, updatedAt: "2026-11-03T00:00:00.000Z" });

  it("퀴즈·노트·탈퇴 표시 항목이 있어도 학습 기록의 수와 목록은 그대로다", () => {
    const base = [read("csrf"), read("xss")];
    const before = splitItems(base).records;
    const mixed = [...base, quiz("csrf"), quiz("xss"), note("csrf"), note("xss"), { userId: "A", termId: "#deleted", ttl: 1 }];
    const after = splitItems(mixed);
    expect(after.records).toEqual(before);
    expect(after.records).toHaveLength(2);
    expect(after.quizzes.map((q) => q.termId).sort()).toEqual(["csrf", "xss"]);
    expect(after.notes.map((n) => n.termId).sort()).toEqual(["csrf", "xss"]);
  });

  it("퀴즈·노트만 있는 사용자의 학습 기록은 비어 있다(완독 0)", () => {
    expect(splitItems([quiz("csrf"), note("csrf")]).records).toEqual([]);
  });

  it("빈 노트는 노트 있음이 아니고, 형식이 이상한 키는 어디에도 들어가지 않는다", () => {
    const r = splitItems([note("csrf", ""), { userId: "A", termId: "quiz:BAD ID" }, { userId: "A", termId: "note:" }, { userId: "A", termId: "weird:key" }]);
    expect(r).toEqual({ records: [], quizzes: [], notes: [] });
  });

  it("GET /api/progress의 학습 기록(records)에는 퀴즈·노트가 안 나온다", async () => {
    const m = memory();
    await putProgress("A", "csrf", JSON.stringify({ read: true, source: "completed" }), TERMS, m.progress);
    await putQuiz("A", "xss", quizBody([ans("xss-a", "x", true)]), TERMS, m.quiz, T0);
    await putNote("A", "xss", JSON.stringify({ text: "x", baseRev: 0 }), TERMS, m.note, T0);
    const r = (await getProgress("A", m.progress)).body as { records: { termId: string }[]; quizzes: unknown[]; notes: unknown[] };
    expect(r.records.map((x) => x.termId)).toEqual(["csrf"]);
    expect(r.quizzes).toHaveLength(1);
    expect(r.notes).toHaveLength(1);
  });
});

describe("탈퇴 정리·고아 정리가 퀴즈·노트 항목까지 지운다", () => {
  it("deletable: quiz:·note: 항목은 지우고 탈퇴 표시(#…)는 남긴다", () => {
    expect(deletable("csrf")).toBe(true);
    expect(deletable(quizKey("csrf"))).toBe(true);
    expect(deletable(noteKey("csrf"))).toBe(true);
    expect(deletable("#deleted")).toBe(false);
  });

  it("탈퇴 정리 작업(cleanup) 뒤 그 사용자의 기록·퀴즈·노트가 0건이고 탈퇴 표시만 남는다, 다른 사용자는 그대로", async () => {
    const m = memory();
    m.items.set("k1", { userId: "A", termId: "csrf", read: true });
    m.items.set("k2", { userId: "A", termId: quizKey("csrf"), version: "0123456789ab" });
    m.items.set("k3", { userId: "A", termId: noteKey("csrf"), text: "x", rev: 1 });
    m.items.set("k4", { userId: "A", termId: "#deleted", ttl: 9999999999 });
    m.items.set("k5", { userId: "B", termId: noteKey("csrf"), text: "B", rev: 1 });
    const removeAll = async (u: string) => {
      let n = 0;
      for (const [key, i] of [...m.items]) {
        if (i.userId === u && deletable(i.termId)) {
          m.items.delete(key); // dynamo.ts deleteAll과 같은 규칙
          n++;
        }
      }
      return n;
    };
    const r = await cleanup(JSON.stringify({ userId: "A", username: "a-name" }), { cognitoUserExists: async () => false, deleteRecords: removeAll, deleteActivity: async () => 0 });
    expect(r).toBe("done");
    expect(m.itemsOf("A").map((i) => i.termId)).toEqual(["#deleted"]);
    expect(m.itemsOf("B")).toHaveLength(1);
  });

  it("고아 기록 정리: 퀴즈·노트만 남은 사용자도 Cognito에 없으면 정리 큐에 넣는다(탈퇴 표시만 남은 사용자는 아님)", async () => {
    const queued: string[] = [];
    const r = await sweepOrphans({
      scanItems: async () => [
        { userId: "gone-quiz", termId: quizKey("csrf") },
        { userId: "gone-note", termId: noteKey("csrf") },
        { userId: "marker-only", termId: "#deleted" },
        { userId: "alive", termId: noteKey("csrf") },
      ],
      listUserSubs: async () => new Set(["alive"]),
      enqueueCleanup: async (j) => void queued.push(j.userId),
    });
    expect(r).toEqual({ status: "done", orphans: ["gone-note", "gone-quiz"] });
    expect(queued.sort()).toEqual(["gone-note", "gone-quiz"]);
  });
});

describe("진입점: 토큰·응답 헤더·로그", () => {
  const event = (routeKey: string, claims: Record<string, unknown>, body?: string, termId?: string) =>
    ({ routeKey, body, isBase64Encoded: false, pathParameters: termId ? { termId } : undefined, requestContext: { authorizer: { jwt: { claims } } } }) as unknown as Parameters<typeof progressHandler>[0];

  it.each(["PUT /api/quiz/{termId}", "GET /api/notes/{termId}", "PUT /api/notes/{termId}"])("%s: 액세스 토큰이 아니면(ID 토큰·sub 없음) 401, 응답에 nosniff·no-store, JSON", async (route) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      for (const claims of [{ sub: "u1", token_use: "id" }, {}, { token_use: "access" }]) {
        const r = (await progressHandler(event(route, claims, JSON.stringify({ text: "비밀", baseRev: 0 }), "csrf"))) as { statusCode: number; headers: Record<string, string>; body: string };
        expect(r.statusCode).toBe(401);
        expect(r.headers["x-content-type-options"]).toBe("nosniff");
        expect(r.headers["content-type"]).toBe("application/json");
        expect(r.headers["cache-control"]).toBe("no-store");
      }
      // 로그에는 경로·상태만: 본문·토큰 내용이 없다
      const logged = log.mock.calls.map((c) => String(c[0])).join("\n");
      expect(logged).not.toContain("비밀");
      expect(logged).not.toContain("u1");
    } finally {
      log.mockRestore();
    }
  });
});
