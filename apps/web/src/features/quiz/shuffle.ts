// 보기 섞기(docs/11 2.8): 풀이를 시작할 때(처음, [다시 풀기]) 문제마다 한 번 정해 그 풀이 안에서 고정한다. 저장하는 것은 순번이 아니라 보기 ID
import type { QuizChoice, QuizQuestion } from "@app/content-schema/quiz";

/** 0 이상 1 미만의 난수(crypto). 테스트는 고정 난수를 넘긴다 */
export const secureRandom = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** Fisher–Yates. 입력은 바꾸지 않는다 */
export function shuffle<T>(items: readonly T[], random: () => number = secureRandom): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** 문제 ID → 섞인 보기 ID 순서 */
export const shuffledOrders = (questions: readonly QuizQuestion[], random?: () => number): Record<string, string[]> =>
  Object.fromEntries(questions.map((q) => [q.id, shuffle(q.choices.map((c) => c.id), random)]));

/** 정한 순서대로 보기를 늘어놓는다(순서에 없는 보기는 뒤에 파일 순서로: 문제 파일이 바뀐 경우의 안전장치) */
export function inOrder(q: QuizQuestion, order: readonly string[] | undefined): QuizChoice[] {
  const byId = new Map(q.choices.map((c) => [c.id, c]));
  const first = (order ?? []).flatMap((id) => byId.get(id) ?? []);
  return [...first, ...q.choices.filter((c) => !first.includes(c))];
}
