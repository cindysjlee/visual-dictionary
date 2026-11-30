// 노트 글 규칙(rules.ts): 서버(services/api/src/note.ts, 서버 테스트도 같은 2,000을 확인한다)와 같은 값·순서로 저장 전에 먼저 막는다
import { describe, expect, it } from "vitest";
import { NOTE_MAX_CHARS, checkNote, noteLength } from "./rules.ts";

describe("노트 글자 수", () => {
  it("상한은 서버와 같은 2,000자", () => {
    expect(NOTE_MAX_CHARS).toBe(2000);
  });

  it("코드 포인트로 센다: 이모지는 1자(textarea maxLength의 UTF-16 단위와 다르다)", () => {
    expect(noteLength("가나다")).toBe(3);
    expect(noteLength("😀")).toBe(1);
    expect("😀".length).toBe(2); // maxLength를 쓰면 이모지 1,000개에서 막혀 버린다
    expect(noteLength("a\r\nb")).toBe(3); // 서버처럼 \r\n은 \n 하나
  });

  it("2,000자까지 저장 가능, 2,001자부터 too-long", () => {
    expect(checkNote("가".repeat(2000))).toBeNull();
    expect(checkNote("😀".repeat(2000))).toBeNull();
    expect(checkNote("가".repeat(2001))).toBe("too-long");
    expect(checkNote("")).toBeNull(); // 비우기는 빈 노트 저장
  });
});

describe("허용하지 않는 글자(서버가 400으로 거부하는 것)", () => {
  it("제어 문자는 줄바꿈·탭만 허용", () => {
    expect(checkNote("a\nb\tc")).toBeNull();
    for (const c of ["\u0000", "\u0001", "\u0008", "\u000B", "\u001F", "\u007F"]) expect(checkNote(`a${c}b`)).toBe("control");
  });

  it("짝 없는 서로게이트는 거부, 짝이 맞는 이모지는 허용", () => {
    expect(checkNote("\uD800")).toBe("surrogate");
    expect(checkNote("a\uDC00b")).toBe("surrogate");
    expect(checkNote("😀")).toBeNull();
  });

  it("이유 순서는 서버와 같다: 제어 문자 → 서로게이트 → 글자 수", () => {
    expect(checkNote("\u0001".padEnd(2001, "가"))).toBe("control");
    expect(checkNote("\uD800".padEnd(2001, "가"))).toBe("surrogate");
  });
});

describe("12KB 본문 상한과의 차이(서버 NOTE_MAX_BODY_BYTES)", () => {
  const bytes = (text: string) => new TextEncoder().encode(JSON.stringify({ text, baseRev: 1_000_000 })).length;

  it("2,000자 이하면 JSON 본문은 어떻게 채워도 12KB 안이라, 서버의 413(body-too-large)은 화면이 먼저 막아 나올 수 없다", () => {
    // 가장 큰 경우: 4바이트 글자(이모지)로 가득, 또는 2바이트로 이스케이프되는 글자(" \ 줄바꿈 탭)로 가득
    for (const unit of ["😀", "가", '"', "\\", "\n", "\t"]) expect(bytes(unit.repeat(2000))).toBeLessThan(12 * 1024);
    expect(bytes("😀".repeat(2000))).toBeLessThan(8200); // 실제 최대는 약 8KB
  });
});
