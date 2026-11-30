// 노트 글 규칙(docs/11 4절·5.5). 서버(services/api/src/note.ts)와 같은 값·같은 순서로 저장 전에 먼저 막는다. 상한 값 하나(2,000)는 양쪽 단위 테스트가 각자 확인한다.
// 글자 수는 유니코드 코드 포인트 기준이다(textarea의 maxLength는 UTF-16 단위라 이모지를 2자로 세므로 쓰지 않는다)

/** 노트 글자 수 상한(코드 포인트) */
export const NOTE_MAX_CHARS = 2000;
/** 상한에 가까워져 "n자 남음"을 보이기 시작하는 남은 글자 수 */
export const NOTE_NEAR_LEFT = 200;

/** 허용하는 제어 문자는 줄바꿈(\n)과 탭(\t)뿐. 그 밖의 U+0000~U+001F, U+007F는 서버가 400으로 거부한다 */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;
/** 짝 없는 서로게이트는 UTF-8로 저장할 수 없어 서버가 400으로 거부한다 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const lf = (raw: string) => raw.replace(/\r\n?/g, "\n");

export const noteLength = (raw: string) => [...lf(raw)].length;

export type NoteProblem = "control" | "surrogate" | "too-long";

/** 저장할 수 없는 이유(없으면 null). 서버와 같은 순서: 제어 문자 → 서로게이트 → 글자 수 */
export function checkNote(raw: string): NoteProblem | null {
  const text = lf(raw);
  if (CONTROL.test(text)) return "control";
  if (LONE_SURROGATE.test(text)) return "surrogate";
  if ([...text].length > NOTE_MAX_CHARS) return "too-long";
  return null;
}
