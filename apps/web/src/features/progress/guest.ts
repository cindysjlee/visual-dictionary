// 로그인 전 완독 기록(FR-PRG-07, CH-106): 비회원이 애니메이션을 끝까지 보면 이 브라우저(localStorage)에만 용어 ID와 시각을 임시로 남긴다.
// 로그인하면 계정으로 옮길지 묻는다(GuestMigrate). 서버에는 아무것도 보내지 않으며, 옮기거나 지우면 이 저장소를 비운다
import { useSyncExternalStore } from "react";

export type GuestRead = { termId: string; at: string };

const KEY = "vd-guest-reads";
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/; // 용어 ID 형식(content-schema). 손으로 고친 값은 버린다
const MAX = 200; // 용어 수보다 넉넉히. 비정상적으로 큰 값은 자른다

function read(): GuestRead[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is GuestRead => typeof x?.termId === "string" && ID.test(x.termId) && typeof x.at === "string" && !Number.isNaN(Date.parse(x.at)))
      .slice(0, MAX);
  } catch {
    return [];
  }
}

let cache: GuestRead[] | undefined;
const listeners = new Set<() => void>();
const snapshot = () => (cache ??= read());
const notify = () => {
  cache = undefined;
  for (const l of listeners) l();
};

/** 지금 남아 있는 로그인 전 완독 기록 */
export const guestReads = (): readonly GuestRead[] => snapshot();

/** 비회원이 끝까지 본 용어를 남긴다(이미 있으면 그대로) */
export function addGuestRead(termId: string, at = new Date().toISOString()) {
  const list = snapshot();
  if (list.some((r) => r.termId === termId)) return;
  setGuestReads([...list, { termId, at }]);
}

/** 남길 목록으로 바꾼다. 비면 저장소에서 지운다 */
export function setGuestReads(list: readonly GuestRead[]) {
  try {
    if (list.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면(사생활 보호 모드 등) 임시 기록 없이 지나간다
  }
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && notify(); // 다른 탭에서 바뀐 것도 따라간다
  addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    removeEventListener("storage", onStorage);
  };
};
export const useGuestReads = () => useSyncExternalStore(subscribe, snapshot);

/**
 * 로그인 뒤 옮길 목록: 서버에 이미 기록이 있는 용어(완독 또는 취소)는 계정의 결정을 따라 건너뛰고, 지금 공개된 용어(known)만 옮긴다.
 * skipped = 이미 기록이 있어 그대로 둔 수, dropped = 더 이상 없는 용어
 */
export function planMigration(guest: readonly GuestRead[], records: Readonly<Record<string, unknown>>, known: ReadonlySet<string>) {
  const fresh = guest.filter((g) => known.has(g.termId));
  const toSave = fresh.filter((g) => !(g.termId in records));
  return { toSave, skipped: fresh.length - toSave.length, dropped: guest.length - fresh.length };
}
