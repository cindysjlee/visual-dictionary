// 퀴즈 파일 검증(docs/11 2.4)·빌드 산출물(2.10) 단위 테스트: 규칙마다 거부 예 하나씩. 견본은 content/quizzes/csrf.json
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { quizFileSchema, quizWarnings, type QuizFile } from "@app/content-schema/quiz";
import { builtQuiz } from "./build-index.ts";
import { loadQuizzes, loadTerms } from "./validate-content.ts";

/** CSRF 견본 3문제를 모두 draft로 되돌려 쓴다(실제 파일은 문 1·2가 공개 상태라, 규칙 테스트가 공개 여부와 무관하게 같은 출발점을 갖도록) */
const sample = (): QuizFile => {
  const f = JSON.parse(readFileSync(new URL("../content/quizzes/csrf.json", import.meta.url), "utf8")) as QuizFile;
  for (const q of f.questions) q.status = "draft";
  return f;
};
const terms = loadTerms().terms;
const messages = (f: unknown) => {
  const r = quizFileSchema.safeParse(f);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};
/** 견본을 고쳐서 스키마에 넣고 오류 문장에 want가 들어 있는지 */
const rejects = (edit: (f: QuizFile) => void, want: string) => {
  const f = sample();
  edit(f);
  expect(messages(f).join("\n")).toContain(want);
};
/** 임시 폴더에 퀴즈 파일 하나를 두고 파일 사이 검증(겹침 제외)을 돌린다 */
const load = (f: QuizFile, ledger?: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "quiz-"));
  writeFileSync(join(dir, `${f.termId}.json`), JSON.stringify(f));
  let ledgerFile: string | undefined;
  if (ledger) {
    ledgerFile = join(dir, "..", `ledger-${Date.now()}-${Math.random()}.json`);
    writeFileSync(ledgerFile, JSON.stringify(ledger));
  }
  return loadQuizzes(terms, dir, ledgerFile, undefined);
};

describe("퀴즈 스키마", () => {
  it("견본(CSRF 3문제, draft)은 통과한다", () => {
    expect(messages(sample())).toEqual([]);
    expect(load(sample()).errors).toEqual([]);
  });
  it("장면 단계 번호(n단계)는 오류", () => rejects((f) => (f.questions[0]!.explanation += " 5단계에서 막힌다."), "장면 단계 번호"));
  it("보기는 정확히 4개", () => rejects((f) => f.questions[0]!.choices.pop(), "questions.0.choices"));
  it("answer가 보기에 없으면 오류", () => rejects((f) => (f.questions[0]!.answer = "nothing"), "answer"));
  it("정답 보기에 why가 있으면 오류", () => rejects((f) => (f.questions[0]!.choices[1]!.why = "정답에 틀린 이유를 달았다 정말로."), "정답 보기에는 why"));
  it("오답 보기에 why가 없으면 오류", () => rejects((f) => delete f.questions[0]!.choices[0]!.why, "틀린 이유"));
  it("보기 ID 중복은 오류", () => rejects((f) => (f.questions[0]!.choices[2]!.id = "password"), "중복"));
  it("문제 ID는 용어 ID로 시작해야 한다", () => rejects((f) => (f.questions[0]!.id = "other-trust-cookie"), "csrf-"));
  it("문제 ID가 겹치면 오류", () => rejects((f) => (f.questions[1]!.id = f.questions[0]!.id), "중복"));
  it("rev는 1 이상 정수", () => rejects((f) => (f.questions[0]!.rev = 0), "questions.0.rev"));
  it("길이 범위·앞뒤 공백", () => {
    rejects((f) => (f.questions[0]!.stem = "짧다"), "10~120자");
    rejects((f) => (f.questions[0]!.stem = " 앞에 공백이 있는 질문입니다 정말로 그렇습니다"), "앞뒤 공백");
  });
  it('"모두 정답"·"위의" 같은 위치 의존 보기는 오류', () => rejects((f) => (f.questions[0]!.choices[0]!.text = "위의 보기 모두가 맞다"), "위치"));
  it("보기 길이 균형: 2배 초과, 정답만 긴 보기는 오류", () => {
    rejects((f) => (f.questions[0]!.choices[0]!.text = "짧은 보기네"), "2배");
    rejects((f) => (f.questions[0]!.choices[1]!.text = "브라우저가 은행 쿠키를 요청에 자동으로 붙여서 보내기 때문이다 정말"), "1.25배");
  });
  it("본문 표시는 `코드`만: 형광펜(==)·각주([[ ]])는 오류", () => {
    rejects((f) => (f.questions[0]!.stem = "CSRF 공격에서 ==위조된== 송금 요청을 믿는 까닭은?"), "`코드`");
    rejects((f) => (f.questions[0]!.stem = "CSRF 공격에서 [[쿠키]]를 믿는 까닭은 무엇일까요?"), "`코드`");
  });
  it("defense가 kind defense 밖에 있거나, kind defense인데 없으면 오류", () => {
    rejects((f) => (f.questions[0]!.choices[0]!.defense = "csrf:CSRF 토큰"), "kind defense 문제에서만");
    rejects((f) => (f.questions[0]!.kind = "defense"), "defense(");
  });
  it("경고: 절대어가 오답에만 나옴", () => {
    const f = sample();
    f.questions[0]!.choices[0]!.text = "공격자가 비밀번호를 항상 알아내서";
    expect(quizWarnings(f).join("\n")).toContain("항상");
  });
});

describe("실제 content/quizzes", () => {
  it("오류도 경고도 없고, 공개 문제는 장부와 정확히 같으며, draft는 csrf 문 3뿐이고 장부에 없다, 문제는 모두 rev 1", () => {
    const r = loadQuizzes(terms);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    const all = r.quizzes.flatMap((q) => q.questions);
    const published = all.filter((q) => q.status === "published").map((q) => q.id).sort();
    expect(published.length).toBe(44); // 공개 용어 20개(csrf는 문 1·2만, 나머지 19개는 2~3문제)
    const drafts = all.filter((q) => q.status === "draft").map((q) => q.id);
    // 검수 전인 것: csrf 문 3과, 새 draft 용어 10개(CH-100·101)의 문제 27개. 새 draft를 넣으면 이 줄과 아래 장부 검사를 의도적으로 고친다
    expect([...drafts].sort()).toEqual(
      [
        "csrf-token-where",
        "dns-amplification-close-resolver",
        "dns-amplification-why-victim",
        "dns-resolution-root-answer",
        "dns-resolution-ttl-expiry",
        "jwt-forgery-alg-none",
        "jwt-forgery-payload-readable",
        "jwt-forgery-verify-pick",
        "path-traversal-canonical-pick",
        "path-traversal-strip-fails",
        "path-traversal-why-opens",
        "port-scan-firewall-pick",
        "port-scan-rst-meaning",
        "password-hashing-same-hash",
        "password-hashing-salt-table",
        "password-hashing-slow-salt-pick",
        "buffer-overflow-no-length-check",
        "buffer-overflow-vs-stack-overflow",
        "buffer-overflow-canary-pick",
        "use-after-free-pointer-left",
        "use-after-free-wrong-data",
        "use-after-free-null-pick",
        "mutex-semaphore-owner-count",
        "mutex-semaphore-zero-wait",
        "mutex-semaphore-lock-order",
        "process-thread-shared",
        "process-thread-switch-cost",
        "process-thread-ipc",
      ].sort(),
    );
    expect(new Set([...published, ...drafts]).size).toBe(all.length); // 모든 문제는 published 아니면 draft이고 겹치지 않는다
    expect(all.every((q) => q.rev === 1)).toBe(true);
    // 장부는 공개한 문제만(한 번 넣으면 지우지 않음)
    const ledger = JSON.parse(readFileSync(new URL("../content/quiz-ids.json", import.meta.url), "utf8")) as Record<string, string>;
    expect(Object.keys(ledger).sort()).toEqual(published);
    for (const id of drafts) expect(ledger[id]).toBeUndefined(); // draft는 장부에 없다
    expect(Object.values(ledger).every((v) => v === "active")).toBe(true);
  });

  it("공개 빌드에는 공개 문제만 나가고(csrf는 2문제), 공개 문제가 없는 용어에는 퀴즈가 없다", () => {
    const r = loadQuizzes(terms);
    const built = Object.fromEntries(r.quizzes.map((q) => [q.termId, builtQuiz(q, false)]));
    const publishedTerms = terms.filter((t) => t.status === "published").map((t) => t.id).sort();
    expect(Object.keys(built).filter((id) => built[id]).sort()).toEqual(publishedTerms); // 공개 용어는 모두 퀴즈 탭이 생긴다
    for (const b of Object.values(built)) if (b) expect(b.questions.every((q) => q.status === "published")).toBe(true); // draft는 새지 않는다(공개 문제가 없는 draft 용어는 undefined)
    expect(built.csrf!.questions.map((q) => q.id)).toEqual(["csrf-trust-cookie", "csrf-token-why"]);
    expect(builtQuiz(r.quizzes.find((q) => q.termId === "csrf")!, true)!.questions).toHaveLength(3); // 개발 빌드에는 draft도
    // 공개 문제가 없는 용어(priority-inversion: draft 용어)는 문제 파일도 퀴즈 탭도 없다
    expect(r.quizzes.find((q) => q.termId === "priority-inversion")).toBeUndefined();
    expect(terms.find((t) => t.id === "priority-inversion")!.status).toBe("draft");
  });
});

describe("퀴즈 파일 사이 검증", () => {
  it("공개 문제가 1개뿐이거나 4개 이상이면 오류(2~3개), 0개는 괜찮다", () => {
    const f = sample();
    f.questions[0]!.status = "published";
    expect(load(f).errors.join("\n")).toContain("2~3개");
    f.questions[1]!.status = "published";
    f.questions[2]!.status = "published";
    f.questions.push({ ...f.questions[2]!, id: "csrf-extra-one" });
    expect(load(f).errors.join("\n")).toContain("2~3개");
  });
  it("장부: 공개 문제는 active, removed ID는 다시 쓸 수 없고, active는 파일에 있어야 한다", () => {
    const f = sample();
    f.questions[0]!.status = "published";
    f.questions[1]!.status = "published";
    const ok = { "csrf-trust-cookie": "active", "csrf-token-why": "active" };
    expect(load(f, ok).errors).toEqual([]);
    expect(load(f, { "csrf-trust-cookie": "active" }).errors.join("\n")).toContain('"csrf-token-why"를 "active"로');
    expect(load(f, { ...ok, "csrf-token-where": "removed" }).errors.join("\n")).toContain("없앤(removed)");
    expect(load(f, { ...ok, "csrf-gone": "active" }).errors.join("\n")).toContain("파일에 없습니다");
  });
  it("basis가 용어에 없는 자리면 오류", () => {
    const f = sample();
    f.questions[0]!.basis = "description.how.9";
    f.questions[1]!.basis = "defenses.없는 방어";
    f.questions[2]!.basis = "scenario.steps.99";
    const e = load(f).errors.join("\n");
    expect(e).toContain("how 9번 문단");
    expect(e).toContain('방어 "없는 방어"');
    expect(e).toContain("장면 단계 99");
  });
  it("refs는 존재하는 공개 용어, 자기 자신은 안 된다", () => {
    const f = sample();
    f.questions[0]!.refs = ["csrf", "nothing"];
    const e = load(f).errors.join("\n");
    expect(e).toContain("자기 자신");
    expect(e).toContain("공개된(published) 용어가 아닙니다: nothing");
  });
  it("용어 파일이 없으면 오류", () => {
    expect(load({ ...sample(), termId: "nothing" }).errors.join("\n")).toContain("nothing");
  });
  it("defense 문제: 정답은 이 용어의 방어, 오답은 이 용어·겹치는 묶음의 방어가 아니어야 한다", () => {
    const dir = mkdtempSync(join(tmpdir(), "quiz-"));
    const overlaps = join(dir, "overlaps.json");
    writeFileSync(overlaps, JSON.stringify({ samesite: ["csrf:SameSite 쿠키", "clickjacking:SameSite 쿠키 (보조)"] }));
    const make = (wrong: string): QuizFile => ({
      termId: "csrf",
      questions: [
        {
          id: "csrf-defense-pick",
          rev: 1,
          status: "draft",
          kind: "defense",
          basis: "defenses.CSRF 토큰",
          stem: "CSRF의 위조 요청을 막으려고 폼마다 넣는 것은 무엇인가요?",
          choices: [
            { id: "token", text: "예측할 수 없는 토큰 값", defense: "csrf:CSRF 토큰" },
            { id: "other", text: "다른 사이트의 보조 쿠키 설정", why: "이 설정은 다른 공격의 보조 방어라서 이 문제의 답이 아니다.", defense: wrong },
            { id: "httponly", text: "스크립트가 못 읽는 쿠키 설정", why: "쿠키를 읽지 못하게 막는 설정은 쿠키 탈취의 방어다.", defense: "xss:HttpOnly 쿠키" },
            { id: "https", text: "통신을 암호화하는 보안 연결", why: "암호화는 중간에서 엿보는 공격을 막는 방어다.", defense: "arp-spoofing:암호화 통신 (HTTPS)" },
          ],
          answer: "token",
          explanation: "폼마다 넣는 예측 불가능한 토큰은 CSRF 토큰 방어다. 함정 페이지는 이 값을 알 수 없다.",
        },
      ],
    });
    const run = (f: QuizFile) => {
      writeFileSync(join(dir, "csrf.json"), JSON.stringify(f));
      return loadQuizzes(terms, dir, undefined, overlaps).errors.join("\n");
    };
    expect(run(make("clickjacking:SameSite 쿠키 (보조)"))).toContain("겹치는 묶음");
    expect(run(make("csrf:SameSite 쿠키"))).toContain("이 용어의 방어");
    const wrongAnswer = make("ssrf:허용 목록");
    wrongAnswer.questions[0]!.choices[0]!.defense = "xss:HttpOnly 쿠키";
    expect(run(wrongAnswer)).toContain("정답 보기의 방어는 이 용어");
  });
});

describe("빌드 산출물", () => {
  it("공개 빌드에는 draft 문제가 없고(없으면 undefined), 개발 빌드에는 있다", () => {
    expect(builtQuiz(sample(), false)).toBeUndefined();
    expect(builtQuiz(sample(), true)?.questions).toHaveLength(3);
    expect(builtQuiz(undefined, true)).toBeUndefined();
  });
  it("version: 12자리, 같은 문제는 같고 rev가 오르면 달라진다, 문제 순서와 무관", () => {
    const a = builtQuiz(sample(), true)!.version;
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    const rev = sample();
    rev.questions[1]!.rev = 2;
    expect(builtQuiz(rev, true)!.version).not.toBe(a);
    const order = sample();
    order.questions.reverse();
    expect(builtQuiz(order, true)!.version).toBe(a);
  });
});
