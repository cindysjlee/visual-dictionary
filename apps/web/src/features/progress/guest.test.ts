// 로그인 전 완독 기록(guest.ts, FR-PRG-07): 저장 형식 검사와 옮길 목록 규칙
import { beforeEach, describe, expect, it } from "vitest";

const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const { addGuestRead, guestReads, planMigration, setGuestReads } = await import("./guest.ts");

beforeEach(() => setGuestReads([]));

describe("로그인 전 완독 기록", () => {
  it("끝까지 본 용어를 한 번만 남기고, 비우면 저장소 키가 사라진다", () => {
    addGuestRead("csrf", "2026-12-12T00:00:00.000Z");
    addGuestRead("csrf", "2026-12-13T00:00:00.000Z");
    addGuestRead("xss", "2026-12-12T01:00:00.000Z");
    expect(guestReads()).toEqual([
      { termId: "csrf", at: "2026-12-12T00:00:00.000Z" },
      { termId: "xss", at: "2026-12-12T01:00:00.000Z" },
    ]);
    setGuestReads([]);
    expect(store.has("vd-guest-reads")).toBe(false);
  });

  it("손으로 고친 값(형식이 틀린 ID·날짜, 배열이 아님, 깨진 JSON)은 버린다", () => {
    store.set("vd-guest-reads", JSON.stringify([{ termId: "../x", at: "2026-12-12" }, { termId: "csrf", at: "언제" }, { termId: "xss", at: "2026-12-12T00:00:00Z" }, null]));
    setGuestReads(guestReads()); // 캐시를 비우고 다시 읽게 한다
    expect(guestReads().map((r) => r.termId)).toEqual(["xss"]);
    store.set("vd-guest-reads", "{깨짐");
    setGuestReads(JSON.parse("[]"));
    store.set("vd-guest-reads", "{깨짐");
    expect(() => guestReads()).not.toThrow();
  });

  it("옮길 목록: 서버에 기록이 있는 용어(완독·취소 모두)는 건너뛰고, 공개되지 않은 용어는 뺀다", () => {
    const guest = [
      { termId: "csrf", at: "2026-12-12T00:00:00Z" },
      { termId: "xss", at: "2026-12-12T00:00:00Z" },
      { termId: "deadlock", at: "2026-12-12T00:00:00Z" },
      { termId: "gone-term", at: "2026-12-12T00:00:00Z" },
    ];
    const records = { xss: { read: true }, deadlock: { read: false } };
    const plan = planMigration(guest, records, new Set(["csrf", "xss", "deadlock"]));
    expect(plan.toSave.map((g) => g.termId)).toEqual(["csrf"]);
    expect(plan).toMatchObject({ skipped: 2, dropped: 1 });
  });
});
