// check:aws의 호출이 CI 역할 범위를 벗어나지 않게 고정한다(2026-12-05: 접두 목록 조회가 CI에서 AccessDenied였다, docs/12 13절).
// 표는 scripts/check-aws-calls.ts 한 곳에 있고 check-aws.ts의 aws()도 같은 표를 쓴다. 이 테스트는 소스 텍스트를 읽을 뿐 AWS를 부르지 않는다
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertCallAllowed, CI_CALLS, LOCAL_ONLY_CALLS, PREFIX_LIST_CALLS } from "./check-aws-calls.ts";

const src = readFileSync(new URL("./check-aws.ts", import.meta.url), "utf8");
const ciStack = readFileSync(new URL("../infra/lib/ci-stack.ts", import.meta.url), "utf8");

// "서비스", "명령" 쌍(서비스 뒤에 describe-/get-/list- 명령). 줄이 나뉘어도 잡는다
const PAIR = /"([a-z0-9]+(?:-[a-z0-9]+)*)",\s*"((?:describe|get|list)-[a-z-]+)"/g;
const pairs = [...src.matchAll(PAIR)]
  .filter((m) => !src.slice(Math.max(0, m.index! - 12), m.index!).includes('"git", [')) // git remote get-url 같은 git 인자는 AWS 호출이 아니다
  .map((m) => ({ key: `${m[1]} ${m[2]}`, index: m.index! }));
const used = new Set(pairs.map((p) => p.key));
const split = (key: string) => key.split(" ") as [string, string];

describe("check-aws.ts의 AWS 호출 분류", () => {
  it("소스에서 호출을 찾았다(정규식이 깨져도 아래 검사가 빈 채로 통과하지 않게)", () => {
    expect(used.size).toBeGreaterThanOrEqual(20);
  });
  it("모든 호출이 CI 허용 표 또는 로컬 전용 표 중 정확히 하나에 있다", () => {
    expect([...used].filter((k) => !(k in CI_CALLS) && !(k in LOCAL_ONLY_CALLS))).toEqual([]);
    expect(Object.keys(CI_CALLS).filter((k) => k in LOCAL_ONLY_CALLS)).toEqual([]);
  });
  it("표에 쓰이지 않는 항목이 없다(삭제한 호출이 표에 남지 않게)", () => {
    expect([...Object.keys(CI_CALLS), ...Object.keys(LOCAL_ONLY_CALLS)].filter((k) => !used.has(k))).toEqual([]);
  });
  it("aws()가 호출 전에 같은 표로 검사한다", () => {
    expect(src).toContain("assertCallAllowed(service, command, !!process.env.CI)");
    expect(src).toContain('from "./check-aws-calls.ts"');
  });
});

describe("CI 역할 정책(infra/lib/ci-stack.ts)과의 대조", () => {
  it("CI 허용 표의 액션은 모두 CI 역할 정책에 있다", () => {
    expect([...new Set(Object.values(CI_CALLS))].filter((a) => !ciStack.includes(`"${a}"`))).toEqual([]);
  });
  it("로컬 전용 표의 액션은 CI 역할 정책에 없다(역할을 넓혔다면 표를 옮긴다)", () => {
    expect(Object.values(LOCAL_ONLY_CALLS).filter((a) => ciStack.includes(`"${a}"`))).toEqual([]);
  });
});

describe("접두 목록 조회 금지", () => {
  it("--alarm-name-prefix를 쓰지 않는다(alarm:* 권한이 필요해 CI 역할에서 거부된다)", () => {
    expect(src).not.toContain("--alarm-name-prefix");
    expect(src).toContain('"--alarm-names"');
  });
  it("접두 목록 조회 옵션은 허용된 호출(와일드카드 정책 리소스)이나 로컬 전용 호출에서만 쓴다", () => {
    const flags = [...src.matchAll(/"--[a-z-]*prefix"/g)];
    expect(flags.length).toBeGreaterThan(0);
    for (const f of flags) {
      const owner = pairs.filter((p) => p.index < f.index!).at(-1)!.key; // 이 옵션 앞의 가장 가까운 호출
      expect(owner in PREFIX_LIST_CALLS || owner in LOCAL_ONLY_CALLS, `${f[0]}를 쓰는 호출 ${owner}`).toBe(true);
    }
  });
});

describe("로컬 전용 호출은 CI에서 건너뛴다", () => {
  it("assertCallAllowed: CI 허용 호출은 CI·로컬 모두 통과한다", () => {
    for (const k of Object.keys(CI_CALLS)) {
      expect(() => assertCallAllowed(...split(k), true)).not.toThrow();
      expect(() => assertCallAllowed(...split(k), false)).not.toThrow();
    }
  });
  it("assertCallAllowed: 로컬 전용 호출은 로컬에서만 통과하고 CI에서는 던진다", () => {
    for (const k of Object.keys(LOCAL_ONLY_CALLS)) {
      expect(() => assertCallAllowed(...split(k), false)).not.toThrow();
      expect(() => assertCallAllowed(...split(k), true)).toThrow(/로컬 전용 호출이 CI에서/);
    }
  });
  it("assertCallAllowed: 분류되지 않은 호출은 어디서든 던진다", () => {
    expect(() => assertCallAllowed("sns", "list-topics", false)).toThrow(/분류되지 않은 호출/);
    expect(() => assertCallAllowed("cloudwatch", "describe-alarm-history", true)).toThrow(/분류되지 않은 호출/);
  });
  it("소스: 각 로컬 전용 호출 앞에 CI 분기(process.env.CI)가 있다", () => {
    // 거친 정적 검사다. 실제 보장은 위 assertCallAllowed(CI에서 로컬 전용 호출에 닿으면 던짐)
    for (const p of pairs.filter((x) => x.key in LOCAL_ONLY_CALLS)) {
      expect(src.slice(0, p.index).lastIndexOf("process.env.CI"), `${p.key}의 CI 분기`).toBeGreaterThan(-1);
    }
  });
});
