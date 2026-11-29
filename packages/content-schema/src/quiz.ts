// 퀴즈 문제 파일(content/quizzes/<termId>.json)의 유일한 스키마(docs/11 2절). 빌드 검증기(scripts)와 프론트엔드가 함께 쓴다.
// 한 파일 안에서 끝나는 규칙은 여기, 용어·장부·겹침 같은 파일 사이 규칙은 scripts/validate-content.ts에 둔다
import { z } from "zod";
import { parseMarks } from "./marks.ts";

export const QUIZ_KINDS = ["concept", "mechanism", "defense"] as const;
export const QUIZ_STATUS = ["draft", "published"] as const;
export const QUIZ_CHOICES = 4;
/** 한 용어에서 공개할 수 있는 문제 수(1개나 4개 이상은 오류, 0개는 퀴즈 탭이 없을 뿐) */
export const QUIZ_PUBLISHED_MIN = 2;
export const QUIZ_PUBLISHED_MAX = 3;

const len = (s: string) => [...s].length;
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "소문자·숫자·하이픈만 쓸 수 있습니다");
/** 앞뒤 공백 없는 글, 길이는 글자 수(유니코드 문자) */
const prose = (min: number, max: number) =>
  z
    .string()
    .refine((s) => s === s.trim(), "앞뒤 공백이 있습니다")
    .refine((s) => len(s) >= min && len(s) <= max, `${min}~${max}자여야 합니다`)
    .refine((s) => !/\d+\s*단계/.test(s), "장면 단계 번호(\"n단계\")를 쓸 수 없습니다. 번호 대신 사건(\"은행 서버가 요청을 받을 때\")으로 쓰세요")
    .superRefine((s, ctx) => {
      // 본문 표시는 `코드`만(형광펜·각주는 안 됨)
      const r = parseMarks(s);
      if (r.error) ctx.addIssue({ code: "custom", message: r.error });
      else if (r.segments.some((seg) => seg.kind !== "text" && seg.kind !== "code")) ctx.addIssue({ code: "custom", message: "문제에서는 `코드` 표시만 쓸 수 있습니다(형광펜·각주 안 됨)" });
    });

export const choiceSchema = z.strictObject({
  id: slug.max(24),
  text: prose(4, 60),
  why: prose(10, 160).optional(),
  /** kind defense 문제의 보기: 실제 방어를 "<termId>:<방어 이름>"으로 가리킨다(docs/11 2.5) */
  defense: z.string().min(3).optional(),
});

export const questionSchema = z.strictObject({
  id: slug.max(64),
  rev: z.number().int().min(1),
  status: z.enum(QUIZ_STATUS),
  kind: z.enum(QUIZ_KINDS),
  /** 근거가 된 용어 JSON의 자리: description.<부분>.<문단 번호(1부터)>, scenario.steps.<n>, defenses.<방어 이름> */
  basis: z.string().min(3),
  stem: prose(10, 120),
  choices: z.array(choiceSchema).length(QUIZ_CHOICES),
  answer: slug,
  explanation: prose(20, 300),
  refs: z.array(slug).optional(),
});
export type QuizChoice = z.output<typeof choiceSchema>;
export type QuizQuestion = z.output<typeof questionSchema>;

/** 보기가 "모두 정답"처럼 위치·전체에 기대는 표현이면 섞었을 때 뜻을 잃는다 */
export const POSITIONAL_CHOICE = /모두\s*정답|정답\s*없음|위의|앞의\s*보기|보기\s*모두|모든\s*보기/;
const ABSOLUTE_WORDS = /항상|절대|반드시|전혀|모든/;

export const quizFileSchema = z
  .strictObject({
    termId: slug,
    questions: z.array(questionSchema).min(1).max(8),
  })
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    file.questions.forEach((q, i) => {
      const at = (...rest: (string | number)[]) => ["questions", i, ...rest];
      if (!new RegExp(`^${file.termId}-[a-z0-9]+(-[a-z0-9]+)*$`).test(q.id)) ctx.addIssue({ code: "custom", path: at("id"), message: `문제 ID는 "${file.termId}-<영문 소문자·하이픈>" 꼴이어야 합니다` });
      if (seen.has(q.id)) ctx.addIssue({ code: "custom", path: at("id"), message: `문제 ID "${q.id}"가 중복입니다` });
      seen.add(q.id);
      const ids = q.choices.map((c) => c.id);
      ids.forEach((cid, j) => {
        if (ids.indexOf(cid) !== j) ctx.addIssue({ code: "custom", path: at("choices", j, "id"), message: `보기 ID "${cid}"가 중복입니다` });
      });
      if (!ids.includes(q.answer)) ctx.addIssue({ code: "custom", path: at("answer"), message: `answer "${q.answer}"가 보기 ID 중 하나가 아닙니다` });
      q.choices.forEach((c, j) => {
        const right = c.id === q.answer;
        if (right && c.why !== undefined) ctx.addIssue({ code: "custom", path: at("choices", j, "why"), message: "정답 보기에는 why를 두지 않습니다(정답 이유는 explanation)" });
        if (!right && c.why === undefined) ctx.addIssue({ code: "custom", path: at("choices", j, "why"), message: "오답 보기에는 틀린 이유(why)가 필요합니다" });
        if (POSITIONAL_CHOICE.test(c.text)) ctx.addIssue({ code: "custom", path: at("choices", j, "text"), message: "\"모두 정답\"·\"위의\" 같은 위치·전체에 기대는 보기는 쓸 수 없습니다(섞으면 뜻을 잃습니다)" });
        if (q.kind === "defense" && c.defense === undefined) ctx.addIssue({ code: "custom", path: at("choices", j, "defense"), message: "kind defense 문제의 보기는 defense(\"<termId>:<방어 이름>\")가 필요합니다" });
        if (q.kind !== "defense" && c.defense !== undefined) ctx.addIssue({ code: "custom", path: at("choices", j, "defense"), message: "defense는 kind defense 문제에서만 씁니다" });
      });
      // 보기 길이 균형: 가장 긴 ÷ 가장 짧은 ≤ 2.0, 정답 ≤ 오답 평균 × 1.25
      const lens = q.choices.map((c) => len(c.text));
      if (Math.max(...lens) / Math.min(...lens) > 2) ctx.addIssue({ code: "custom", path: at("choices"), message: "가장 긴 보기가 가장 짧은 보기의 2배를 넘습니다(길이를 고르게)" });
      const right = q.choices.find((c) => c.id === q.answer);
      const wrong = q.choices.filter((c) => c.id !== q.answer);
      if (right && wrong.length > 0 && len(right.text) > (wrong.reduce((n, c) => n + len(c.text), 0) / wrong.length) * 1.25) ctx.addIssue({ code: "custom", path: at("choices"), message: "정답이 오답 평균 길이의 1.25배를 넘습니다(정답만 길면 티가 납니다)" });
    });
  });
export type QuizFile = z.output<typeof quizFileSchema>;

/** 오류는 아니지만 정답 티가 나기 쉬운 것: 정답이 혼자 가장 긴 보기, "항상·절대…"가 오답에만 나옴 */
export function quizWarnings(file: QuizFile): string[] {
  const out: string[] = [];
  file.questions.forEach((q, i) => {
    const right = q.choices.find((c) => c.id === q.answer);
    const others = q.choices.filter((c) => c.id !== q.answer);
    if (right && others.every((c) => len(right.text) > len(c.text))) out.push(`questions[${i}].choices - 정답이 혼자 가장 긴 보기입니다(${q.id})`);
    if (right && !ABSOLUTE_WORDS.test(right.text) && others.some((c) => ABSOLUTE_WORDS.test(c.text))) out.push(`questions[${i}].choices - "항상·절대·반드시·전혀·모든"이 오답에만 나옵니다(${q.id})`);
  });
  return out;
}

/** index.json의 그 용어 항목에 붙는 퀴즈 요약: 문제 수와 버전(공개 문제의 id:rev 해시 앞 12자리) */
export type QuizIndexInfo = { count: number; version: string };
/** /content/quizzes/<termId>.json */
export type BuiltQuiz = { termId: string; version: string; questions: QuizQuestion[] };
