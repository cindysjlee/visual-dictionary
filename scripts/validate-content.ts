// content/terms/*.json을 모두 검증한다. 오류가 있으면 파일명과 위치를 출력하고 exit 1 (FR-CNT-02)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { glossarySchema, pathsSchema, termSchema, type GlossaryEntry, type LearningPath, type Term } from "@app/content-schema";
import { SENTENCE_WARN, explanationNoteWords, explanationParagraphs, sentencesOf } from "@app/content-schema/explain";
import { checkFigureSvg } from "@app/content-schema/figure";
import { QUIZ_PUBLISHED_MAX, QUIZ_PUBLISHED_MIN, quizFileSchema, quizWarnings, type QuizFile } from "@app/content-schema/quiz";

export const TERMS_DIR = fileURLToPath(new URL("../content/terms/", import.meta.url));
/** 한 번이라도 공개(published)한 용어 id. 학습 기록의 키라 바꾸거나 지우지 않는다(FR-CNT-05). 용어를 내리려면 status를 retired로 */
export const PUBLISHED_IDS = fileURLToPath(new URL("../content/published-ids.json", import.meta.url));
const readPublishedIds = () => JSON.parse(readFileSync(PUBLISHED_IDS, "utf8")) as string[];
/** 각주 풀이 사전(docs/04 "각주"): 본문의 [[단어]]가 이 목록의 word를 가리킨다 */
export const GLOSSARY_FILE = fileURLToPath(new URL("../content/glossary.json", import.meta.url));
/** 용어 옆 그림 SVG(docs/04 "그림"): content/figures/<id>.svg. 직접 그린 것만 */
export const FIGURES_DIR = fileURLToPath(new URL("../content/figures/", import.meta.url));

/** 퀴즈 문제 파일(docs/11 2절): content/quizzes/<termId>.json, 공개한 문제 ID 장부, 겹치는 방어 묶음 */
export const QUIZZES_DIR = fileURLToPath(new URL("../content/quizzes/", import.meta.url));
export const QUIZ_IDS_FILE = fileURLToPath(new URL("../content/quiz-ids.json", import.meta.url));
export const QUIZ_OVERLAPS_FILE = fileURLToPath(new URL("../content/quiz-overlaps.json", import.meta.url));

/** 추천 학습 경로(docs/04): 처음 배우는 사람을 위한 읽는 순서 */
export const PATHS_FILE = fileURLToPath(new URL("../content/paths.json", import.meta.url));

const formatPath = (path: PropertyKey[]) =>
  path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, "") || "(전체)";

/** 풀이 사전을 읽고 형식을 검사한다. 파일이 없으면 오류 */
export function loadGlossary(file = GLOSSARY_FILE): { entries: GlossaryEntry[]; errors: string[] } {
  const name = basename(file);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8").replace(/^/, ""));
  } catch (e) {
    return { entries: [], errors: [`${name}: 읽을 수 없습니다 - ${(e as Error).message}`] };
  }
  const result = glossarySchema.safeParse(raw);
  if (!result.success) return { entries: [], errors: result.error.issues.map((i) => `${name}: ${formatPath(i.path)} - ${i.message}`) };
  return { entries: result.data, errors: [] };
}

/** 경로 파일을 읽고 형식을 검사한다. 파일이 없으면 오류 */
export function loadPaths(file = PATHS_FILE): { paths: LearningPath[]; errors: string[] } {
  const name = basename(file);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    return { paths: [], errors: [`${name}: 읽을 수 없습니다 - ${(e as Error).message}`] };
  }
  const result = pathsSchema.safeParse(raw);
  if (!result.success) return { paths: [], errors: result.error.issues.map((i) => `${name}: ${formatPath(i.path)} - ${i.message}`) };
  return { paths: result.data, errors: [] };
}

/**
 * glossaryFile을 주면(실제 content/terms는 항상) 각주 단어를 풀이 사전과 맞춰 본다:
 * 사전에 없는 단어, 어느 용어에서도 안 쓰이는 사전 항목, 없는 용어를 가리키는 term, 자기 자신으로 가는 각주는 오류
 */
export function loadTerms(
  dir = TERMS_DIR,
  publishedIds: string[] | undefined = dir === TERMS_DIR ? readPublishedIds() : undefined,
  glossaryFile: string | undefined = dir === TERMS_DIR ? GLOSSARY_FILE : undefined,
  figuresDir: string | undefined = dir === TERMS_DIR ? FIGURES_DIR : undefined,
  pathsFile: string | undefined = dir === TERMS_DIR ? PATHS_FILE : undefined,
) {
  const terms: Term[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const fileById = new Map<string, string>();

  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    let raw: unknown;
    try {
      // Windows 편집기가 붙이는 BOM은 JSON.parse가 거부하므로 떼어 낸다
      raw = JSON.parse(readFileSync(join(dir, file), "utf8").replace(/^﻿/, ""));
    } catch (e) {
      errors.push(`${file}: JSON 문법 오류 - ${(e as Error).message}`);
      continue;
    }

    const result = termSchema.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) errors.push(`${file}: ${formatPath(issue.path)} - ${issue.message}`);
      continue;
    }
    const term = result.data;

    if (term.id !== basename(file, ".json")) errors.push(`${file}: id - 파일명과 id("${term.id}")가 다릅니다`);
    const other = fileById.get(term.id);
    if (other) errors.push(`${file}: id - "${term.id}"가 ${other}에도 있습니다`);
    fileById.set(term.id, file);

    // 설명 틀: 문장은 짧게(권장). 길면 경고만
    if (typeof term.description !== "string") {
      for (const p of explanationParagraphs(term.description)) {
        const long = sentencesOf(p.text).find((s) => [...s].length > SENTENCE_WARN);
        if (long) warnings.push(`${file}: description.${p.part}[${p.index}] - ${SENTENCE_WARN}자가 넘는 문장(짧게 나누세요): "${long.slice(0, 24)}…"`);
      }
    }

    const stepCount = term.scenario.steps.length;
    if (stepCount < 2 || stepCount > 10) warnings.push(`${file}: scenario.steps - 단계 ${stepCount}개 (권장 2~10개)`);
    if (term.category === "web-security" && !term.defenses.some((d) => d.kind === "defense")) {
      warnings.push(`${file}: defenses - 보안 용어는 방어 기법 1개 이상 권장`);
    }
    terms.push(term);
  }

  // 임시 폴더로 도는 단위 테스트는 목록을 넘길 때만 검사한다
  for (const id of publishedIds ?? []) {
    if (!fileById.has(id)) errors.push(`published-ids.json: "${id}" - 공개했던 용어의 파일이 없습니다. id는 바꾸지 말고, 내리려면 status를 retired로 두세요`);
  }
  for (const term of terms) {
    if (publishedIds && term.status === "published" && !publishedIds.includes(term.id)) {
      errors.push(`${fileById.get(term.id)}: id - 공개하는 용어는 content/published-ids.json에 "${term.id}"를 추가하세요(한 번 넣으면 지우지 않음)`);
    }
  }

  if (glossaryFile) {
    const { entries, errors: glossaryErrors } = loadGlossary(glossaryFile);
    errors.push(...glossaryErrors);
    const byWord = new Map(entries.map((e) => [e.word, e]));
    const used = new Set<string>();
    for (const term of terms) {
      for (const word of explanationNoteWords(term.description)) {
        used.add(word);
        const entry = byWord.get(word);
        if (glossaryErrors.length === 0 && !entry) errors.push(`${fileById.get(term.id)}: description - 각주 단어 "${word}"가 glossary.json에 없습니다`);
        else if (entry?.term === term.id) errors.push(`${fileById.get(term.id)}: description - 각주 "${word}"가 이 용어 자신을 가리킵니다(자기 쪽으로 가는 링크)`);
      }
    }
    entries.forEach((e, i) => {
      if (!used.has(e.word)) errors.push(`glossary.json: [${i}].word - "${e.word}"는 어떤 용어의 설명에서도 쓰이지 않습니다(쓰지 않는 항목은 지웁니다)`);
      if (e.term && !fileById.has(e.term)) errors.push(`glossary.json: [${i}].term - 없는 용어 id: ${e.term}`);
    });
  }

  // 그림: 파일이 있고 규칙(직접 그린 SVG, 색 토큰 클래스만, 표식 글자만)을 지키며, 한 용어만 쓰고, 쓰이지 않는 파일은 없다
  if (figuresDir) {
    const owner = new Map<string, string>();
    for (const term of terms) {
      term.figures.forEach((fig, i) => {
        const where = `${fileById.get(term.id)}: figures[${i}]`;
        const first = owner.get(fig.id);
        if (first) errors.push(`${where}.id - 그림 "${fig.id}"는 이미 ${first}에서 씁니다(그림 하나는 용어 하나만)`);
        owner.set(fig.id, fileById.get(term.id)!);
        const path = join(figuresDir, `${fig.id}.svg`);
        if (!existsSync(path)) {
          errors.push(`${where}.id - 그림 파일이 없습니다: content/figures/${fig.id}.svg`);
          return;
        }
        for (const issue of checkFigureSvg(readFileSync(path, "utf8"))) errors.push(`${fig.id}.svg: ${issue}`);
      });
    }
    const files = existsSync(figuresDir) ? readdirSync(figuresDir).filter((f) => f.endsWith(".svg")) : [];
    for (const f of files) {
      if (!owner.has(basename(f, ".svg"))) errors.push(`${f}: 어떤 용어의 figures에서도 쓰이지 않는 그림 파일입니다(쓰지 않는 파일은 지웁니다)`);
    }
  }

  // 추천 학습 경로: 단계는 공개(published)된 용어만(초안·내린 용어가 공개 빌드에 새지 않게)
  if (pathsFile) {
    const { paths, errors: pathErrors } = loadPaths(pathsFile);
    errors.push(...pathErrors);
    const status = new Map(terms.map((t) => [t.id, t.status]));
    paths.forEach((p, i) =>
      p.steps.forEach((stepId, j) => {
        if (status.get(stepId) !== "published") errors.push(`paths.json: [${i}].steps[${j}] - 공개된(published) 용어가 아닙니다: ${stepId}`);
        // 같은 경로에 선수 용어가 함께 있으면 먼저 나와야 한다(경로 순서와 "먼저 보면 좋은 용어"가 서로 반대로 말하지 않게, CH-106)
        const pre = terms.find((t) => t.id === stepId)?.prerequisites ?? [];
        for (const q of pre) if (p.steps.indexOf(q) > j) errors.push(`paths.json: [${i}].steps[${j}] - 선수 용어 ${q}가 이 경로에서 ${stepId}보다 뒤에 있습니다`);
      }),
    );
  }

  // 선수 용어: 공개된 용어만(draft·없는 id 금지), 순환 금지(A→B→A)
  const preOf = new Map(terms.map((t) => [t.id, t.prerequisites]));
  const statusOf = new Map(terms.map((t) => [t.id, t.status]));
  for (const term of terms) {
    term.prerequisites.forEach((pid, i) => {
      if (!statusOf.has(pid)) errors.push(`${term.id}.json: prerequisites[${i}] - 없는 용어 id: ${pid}`);
      else if (term.status === "published" && statusOf.get(pid) !== "published") errors.push(`${term.id}.json: prerequisites[${i}] - 공개된(published) 용어가 아닙니다: ${pid}`);
    });
    const seen = new Set<string>();
    const walk = (id: string): boolean => (id === term.id && seen.size > 0) || (!seen.has(id) && (seen.add(id), (preOf.get(id) ?? []).some(walk)));
    if ((term.prerequisites ?? []).some(walk)) errors.push(`${term.id}.json: prerequisites - 순환합니다(선수 용어가 다시 이 용어를 선수로 둠)`);
  }

  for (const term of terms) {
    term.related.forEach((relatedId, i) => {
      if (!fileById.has(relatedId)) warnings.push(`${term.id}.json: related[${i}] - 없는 용어 id: ${relatedId}`);
    });
  }
  return { terms, errors, warnings };
}


const readJson = (file: string): { value?: unknown; error?: string } => {
  try {
    return { value: JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) };
  } catch (e) {
    return { error: `${basename(file)}: 읽을 수 없습니다 - ${(e as Error).message}` };
  }
};

/** "description.how.3"·"scenario.steps.2"·"defenses.CSRF 토큰"이 그 용어에 실제로 있는 자리인지(없으면 이유를 돌려준다) */
function basisProblem(term: Term, basis: string): string | undefined {
  const [head, ...rest] = basis.split(".");
  const tail = rest.join(".");
  if (head === "defenses") return term.defenses.some((d) => d.name === tail) ? undefined : `방어 "${tail}"가 ${term.id}에 없습니다`;
  if (head === "scenario" && rest[0] === "steps") {
    const n = Number(rest[1]);
    return Number.isInteger(n) && n >= 1 && n <= term.scenario.steps.length ? undefined : `장면 단계 ${rest[1]}가 없습니다`;
  }
  if (head === "description" && typeof term.description !== "string") {
    const part = rest[0] as "definition" | "analogy" | "how" | "why";
    const n = Number(rest[1]);
    const body = term.description[part];
    const size = typeof body === "string" ? 1 : Array.isArray(body) ? body.length : 0;
    return Number.isInteger(n) && n >= 1 && n <= size ? undefined : `설명 ${rest[0]} ${rest[1]}번 문단이 없습니다`;
  }
  return "basis는 description.<부분>.<문단 번호>, scenario.steps.<n>, defenses.<방어 이름> 중 하나여야 합니다";
}

/**
 * 퀴즈 파일 검증(docs/11 2.4). 파일 하나 안의 규칙은 스키마가, 용어·장부·방어 겹침처럼 파일 사이 규칙은 여기서 본다.
 * 오류는 빌드를 실패시키고 경고는 출력만 한다. 임시 폴더 단위 테스트는 ledger·overlaps를 넘길 때만 그 검사를 한다
 */
export function loadQuizzes(
  terms: Term[],
  dir = QUIZZES_DIR,
  ledgerFile: string | undefined = dir === QUIZZES_DIR ? QUIZ_IDS_FILE : undefined,
  overlapsFile: string | undefined = dir === QUIZZES_DIR ? QUIZ_OVERLAPS_FILE : undefined,
) {
  const quizzes: QuizFile[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const byId = new Map(terms.map((t) => [t.id, t]));
  const allQuestionIds = new Map<string, string>();

  let overlaps: Record<string, string[]> = {};
  if (overlapsFile) {
    const r = readJson(overlapsFile);
    if (r.error) errors.push(r.error);
    else if (typeof r.value !== "object" || r.value === null || Array.isArray(r.value) || !Object.values(r.value).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"))) {
      errors.push('quiz-overlaps.json: { 묶음 이름: ["<용어 id>:<방어 이름>", …] } 꼴이어야 합니다');
    } else {
      overlaps = r.value as Record<string, string[]>;
      for (const [group, members] of Object.entries(overlaps)) {
        for (const m of members) {
          const [tid, ...n] = m.split(":");
          const t = byId.get(tid!);
          if (t && !t.defenses.some((d) => d.name === n.join(":"))) errors.push(`quiz-overlaps.json: ${group} - "${m}"의 방어 이름이 ${tid}에 없습니다`);
        }
      }
    }
  }
  const groupsOf = (ref: string) => Object.entries(overlaps).filter(([, m]) => m.includes(ref)).map(([g]) => g);

  if (existsSync(dir)) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      const r = readJson(join(dir, file));
      if (r.error) {
        errors.push(r.error);
        continue;
      }
      const result = quizFileSchema.safeParse(r.value);
      if (!result.success) {
        for (const issue of result.error.issues) errors.push(`${file}: ${formatPath(issue.path)} - ${issue.message}`);
        continue;
      }
      const quiz = result.data;
      const termId = basename(file, ".json");
      const term = byId.get(termId);
      if (quiz.termId !== termId) errors.push(`${file}: termId - 파일명과 termId("${quiz.termId}")가 다릅니다`);
      if (!term) {
        errors.push(`${file}: 용어 파일 content/terms/${termId}.json이 없습니다`);
        continue;
      }
      for (const w of quizWarnings(quiz)) warnings.push(`${file}: ${w}`);
      const published = quiz.questions.filter((q) => q.status === "published");
      if (published.length === 1 || published.length > QUIZ_PUBLISHED_MAX) errors.push(`${file}: questions - 공개(published) 문제는 ${QUIZ_PUBLISHED_MIN}~${QUIZ_PUBLISHED_MAX}개여야 합니다(지금 ${published.length}개, 0개는 괜찮음)`);
      quiz.questions.forEach((q, i) => {
        const where = `${file}: questions[${i}]`;
        const first = allQuestionIds.get(q.id);
        if (first) errors.push(`${where}.id - 문제 ID "${q.id}"가 ${first}에도 있습니다`);
        allQuestionIds.set(q.id, file);
        if (q.status === "published" && term.status !== "published") errors.push(`${where}.status - 공개된(published) 용어가 아닌 ${termId}에 공개 문제를 붙일 수 없습니다`);
        const bad = basisProblem(term, q.basis);
        if (bad) errors.push(`${where}.basis - ${bad}`);
        for (const ref of q.refs ?? []) {
          if (ref === termId) errors.push(`${where}.refs - 자기 자신(${ref})을 가리킬 수 없습니다`);
          else if (byId.get(ref)?.status !== "published") errors.push(`${where}.refs - 공개된(published) 용어가 아닙니다: ${ref}`);
        }
        if (q.kind === "defense") {
          const own = term.defenses.map((d) => `${termId}:${d.name}`);
          const ownGroups = new Set(own.flatMap(groupsOf));
          q.choices.forEach((c, j) => {
            const ref = c.defense!;
            const [tid, ...n] = ref.split(":");
            if (!byId.get(tid!)?.defenses.some((d) => d.name === n.join(":"))) {
              errors.push(`${where}.choices[${j}].defense - 실제 방어가 아닙니다: "${ref}"`);
              return;
            }
            if (c.id === q.answer) {
              if (!own.includes(ref)) errors.push(`${where}.choices[${j}].defense - 정답 보기의 방어는 이 용어(${termId})의 방어여야 합니다`);
            } else if (own.includes(ref)) {
              errors.push(`${where}.choices[${j}].defense - 오답 보기에 이 용어의 방어("${ref}")를 넣을 수 없습니다(정답이 둘로 읽힙니다)`);
            } else if (groupsOf(ref).some((g) => ownGroups.has(g))) {
              errors.push(`${where}.choices[${j}].defense - "${ref}"는 이 용어의 방어와 겹치는 묶음(quiz-overlaps.json)에 있습니다`);
            }
          });
        } else {
          for (const c of q.choices.filter((c) => c.id !== q.answer)) {
            const hit = term.defenses.find((d) => c.text.includes(d.name));
            if (hit) warnings.push(`${where}.choices - 오답 "${c.id}"가 이 용어의 방어 이름("${hit.name}")을 포함합니다(맞는 말이 되지 않는지 검수)`);
          }
        }
      });
      quizzes.push(quiz);
    }
  }

  if (ledgerFile) {
    const r = readJson(ledgerFile);
    const shape = typeof r.value === "object" && r.value !== null && !Array.isArray(r.value) && Object.values(r.value).every((v) => v === "active" || v === "removed");
    if (r.error) errors.push(r.error);
    else if (!shape) errors.push('quiz-ids.json: { "<문제 id>": "active" | "removed" } 꼴이어야 합니다');
    else {
      const ledger = r.value as Record<string, "active" | "removed">;
      const status = new Map(quizzes.flatMap((q) => q.questions.map((x) => [x.id, x.status] as const)));
      for (const [id, st] of status) {
        if (st === "published" && ledger[id] !== "active") errors.push(`quiz-ids.json: 공개(published) 문제 "${id}"를 "active"로 올리세요(한 번 넣으면 지우지 않음)`);
        if (ledger[id] === "removed") errors.push(`quiz-ids.json: "${id}"는 없앤(removed) 문제 ID라 다시 쓸 수 없습니다`);
      }
      for (const [id, st] of Object.entries(ledger)) if (st === "active" && !status.has(id)) errors.push(`quiz-ids.json: "${id}"는 active인데 문제 파일에 없습니다(없애려면 "removed"로)`);
    }
  }
  return { quizzes, errors, warnings };
}

/** 검증 결과를 출력하고, 오류가 있으면 프로세스를 끝낸다 */
export function validateOrExit(dir?: string): Term[] {
  const { terms, errors, warnings } = loadTerms(dir);
  if (dir === undefined) {
    const q = loadQuizzes(terms);
    errors.push(...q.errors);
    warnings.push(...q.warnings);
  }
  for (const w of warnings) console.warn(`경고  ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`오류  ${e}`);
    console.error(`콘텐츠 검증 실패: 오류 ${errors.length}개`);
    process.exit(1);
  }
  console.log(`콘텐츠 검증 통과: ${terms.length}개 파일`);
  return terms;
}

if (import.meta.main) validateOrExit();
