// 서버가 허용하는 용어 ID(TERM_IDS)는 infra/bin/app.ts가 content/terms의 published 용어에서 만든다. 이 테스트는 같은 규칙으로 목록을 만들어
// 공개 전환(CH-103·CH-104, 용어 40개)이 서버 검사를 통과하는지 본다: 새 용어는 받고, draft는 거절하고, 공개 문제의 ID는 퀴즈 저장 규칙(`<용어 id>-…`, 64자 이하)에 맞는다
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getNote, type NoteRepo } from "./note.ts";
import { putProgress, type ProgressRepo } from "./progress.ts";
import { putQuiz, type QuizRepo } from "./quiz.ts";

const termsDir = new URL("../../../content/terms/", import.meta.url);
const quizzesDir = new URL("../../../content/quizzes/", import.meta.url);
const terms = readdirSync(termsDir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(new URL(f, termsDir), "utf8")) as { id: string; status: string });
// infra/bin/app.ts와 같은 규칙
const termIds = new Set(terms.filter((t) => t.status === "published").map((t) => t.id));

const NEW_TERMS = ["dns-resolution", "dns-amplification", "port-scan", "path-traversal", "jwt-forgery", "password-hashing", "buffer-overflow", "use-after-free", "mutex-semaphore", "process-thread", "priority-inversion", "system-call", "toctou", "starvation", "integer-overflow", "double-free", "memory-leak", "command-injection", "cors", "slowloris"];

const progressRepo: ProgressRepo = {
  async list() {
    return { records: [], quizzes: [], notes: [], withdrawn: false };
  },
  async put() {
    return "saved";
  },
};
const noteRepo: NoteRepo = {
  async getNote() {
    return { note: null, withdrawn: false };
  },
  async putNote() {
    return { status: "saved", rev: 1, updatedAt: "2026-12-06T00:00:00.000Z" };
  },
};
const quizRepo: QuizRepo = {
  async putQuiz() {
    return "saved";
  },
};

describe("공개 용어 40개가 서버 검사를 통과한다", () => {
  it("published 용어는 40개이고 새 용어 20개를 포함하며, 공개하지 않은 id는 빠진다", () => {
    expect(termIds.size).toBe(40);
    for (const id of NEW_TERMS) expect(termIds.has(id), id).toBe(true);
    expect(termIds.has("no-such-term")).toBe(false);
  });

  it("학습 기록·노트: 공개 용어는 받고, 공개하지 않은 용어는 404(unknown-term)다", async () => {
    for (const id of termIds) {
      expect((await putProgress("u", id, JSON.stringify({ read: true, source: "manual" }), termIds, progressRepo)).status, `progress ${id}`).toBe(200);
      expect((await getNote("u", id, termIds, noteRepo)).status, `note ${id}`).toBe(200);
    }
    expect((await putProgress("u", "no-such-term", JSON.stringify({ read: true, source: "manual" }), termIds, progressRepo)).status).toBe(404);
    expect((await getNote("u", "no-such-term", termIds, noteRepo)).status).toBe(404);
  });

  it("퀴즈 저장: 공개된 문제 전부가 그 용어의 `<용어 id>-…` 규칙과 64자 제한을 지켜 저장된다(공개 문제 102개)", async () => {
    let total = 0;
    for (const id of termIds) {
      const file = new URL(`${id}.json`, quizzesDir);
      let quiz: { questions: { id: string; status: string }[] };
      try {
        quiz = JSON.parse(readFileSync(file, "utf8"));
      } catch {
        continue; // 문제 파일이 없는 용어
      }
      const published = quiz.questions.filter((q) => q.status === "published");
      total += published.length;
      if (published.length === 0) continue;
      const answers = published.map((q) => ({ q: q.id, rev: 1, choice: "a", correct: true }));
      const r = await putQuiz("u", id, JSON.stringify({ version: "0123456789ab", answers }), termIds, quizRepo);
      expect(r.status, `quiz ${id}`).toBe(200);
    }
    expect(total).toBe(102);
  });
});
