import { describe, expect, it } from "vitest";
import { isStaleChunkError, shouldReload } from "./reloadOnStaleChunk.ts";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("옛 청크 새로고침 1회 제한", () => {
  it("처음엔 새로고침, 1분 안에 다시 실패하면 안 함, 1분 뒤엔 다시 허용", () => {
    const s = memory();
    expect(shouldReload(s, 1_000_000)).toBe(true);
    expect(shouldReload(s, 1_030_000)).toBe(false);
    expect(shouldReload(s, 1_070_000)).toBe(true);
  });

  it("저장소가 없거나, 던지거나, 쓰기가 무시되면 새로고침하지 않는다", () => {
    expect(shouldReload(undefined, 1)).toBe(false);
    const throwing = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} };
    expect(shouldReload(throwing, 1)).toBe(false);
    const setThrows = { getItem: () => null, setItem: () => { throw new Error("QuotaExceeded"); } };
    expect(shouldReload(setThrows, 1)).toBe(false);
    const ignored = { getItem: () => null, setItem: () => {} };
    expect(shouldReload(ignored, 1)).toBe(false);
  });
});

describe("새로고침 대상 오류", () => {
  it("옛 청크·네트워크 오류는 새로고침, 인증 설정을 못 읽은 AuthUnavailable은 새로고침하지 않는다(안내 화면이 보인다)", () => {
    expect(isStaleChunkError(new TypeError("Failed to fetch dynamically imported module: /assets/Player-abc.js"))).toBe(true);
    expect(isStaleChunkError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(isStaleChunkError(undefined)).toBe(true);
    expect(isStaleChunkError(Object.assign(new Error("AuthUnavailable"), { name: "AuthUnavailable" }))).toBe(false);
  });
});
