// 용어 쪽 탭(FR-DTL-06, docs/11 3절): 머리 아래 내용을 설명 / 퀴즈 / 노트로 바꾼다. 상태는 주소 ?tab=quiz·note(설명은 매개변수 없음).
// 탭을 고를 때마다 기록에 하나 쌓고(뒤로 가기 = 전 탭), 방향키는 초점만 옮긴다(수동 활성화: 지나가기만 해도 기록이 쌓이지 않게).
// 내용이 없는 탭은 나오지 않는다: 퀴즈는 공개 문제가 있는 용어에만, 노트는 공개 스위치(NOTES_ENABLED)가 켜졌을 때. 탭이 설명 하나면 탭 줄이 없다
import { useRef, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router";

export type TabId = "explain" | "quiz" | "note";
export const TAB_LABELS: Record<TabId, string> = { explain: "설명", quiz: "퀴즈", note: "노트" };

/** 노트 화면을 공개했는지(공개 스위치). 끄면 운영 빌드에 노트 탭도, 개인정보 안내의 노트 문구도 나오지 않는다(PrivacyPage·TermPage가 notesEnabled()로 함께 따른다) */
export const NOTES_ENABLED = true;
/**
 * 지금 노트가 켜져 있는지. 운영 빌드는 NOTES_ENABLED 그대로(아래 테스트용 조건은 빌드가 상수로 지운다: check:bundle).
 * 개발·테스트 빌드에서는 테스트가 __noNotes로 끌 수 있다("노트가 꺼진 운영"의 탭·개인정보 문구 확인)
 */
export const notesEnabled = () => NOTES_ENABLED && !(import.meta.env.MODE !== "production" && (globalThis as { __noNotes?: boolean }).__noNotes);

/** 이 용어 쪽에 보일 탭. 설명은 늘, 퀴즈는 내보낼 문제가 있을 때(index.json의 quiz: 운영은 published만, 개발은 draft도), 노트는 공개했을 때(notes, 문제가 없는 용어도 설명·노트) */
export function availableTabs(opts: { hasQuiz: boolean; notes: boolean }): TabId[] {
  return ["explain", ...(opts.hasQuiz ? (["quiz"] as const) : []), ...(opts.notes ? (["note"] as const) : [])];
}

/** 주소의 값 → 탭. 모르는 값·보이지 않는 탭·없음은 설명 */
export const parseTab = (value: string | null, tabs: readonly TabId[]): TabId => (tabs.includes(value as TabId) ? (value as TabId) : "explain");

export function useTermTab(tabs: readonly TabId[]) {
  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get("tab"), tabs);
  const select = (next: TabId) => {
    if (next === tab) return;
    const p = new URLSearchParams(params);
    if (next === "explain") p.delete("tab");
    else p.set("tab", next);
    // 같은 화면 안의 바꿈이라 맨 위로 보내지 않는다(라우터 ScrollRestoration). 기록에는 하나 쌓인다(push)
    setParams(p, { preventScrollReset: true });
  };
  /** 주소가 요청한 탭(보이는 탭이 아니어도): quiz·note가 아니면 null. 퀴즈 탭은 index.json을 받은 뒤에 생기므로 그때까지 기다릴지 정하는 데 쓴다 */
  const asked = params.get("tab");
  const requested: TabId | null = asked === "quiz" || asked === "note" ? asked : null;
  return { tab, select, requested };
}

/** 주소가 퀴즈 탭을 불렀는데 index.json이 안 와서 설명을 먼저 그리면 깜빡이므로, 이만큼(ms)까지만 자리를 비우고 기다린다. 넘으면 설명으로 돌아온다 */
export const TAB_WAIT_MS = 4000;

/** 책장 넘김 시간(ms). dictionary.css의 .la-term-panel[data-turn] animation 시간과 같아야 한다 */
export const PAGE_TURN_MS = 900;

export const tabId = (t: TabId) => `term-tab-${t}`;
export const panelId = (t: TabId) => `term-panel-${t}`;

/** 인덱스 플래그 모양의 탭 줄(스타일은 dictionary.css .la-term-tabs) */
export function TermTabList({ tabs, current, onSelect, marked = [] }: { tabs: readonly TabId[]; current: TabId; onSelect: (t: TabId) => void; marked?: readonly TabId[] }) {
  const listRef = useRef<HTMLDivElement>(null);
  const focusTab = (i: number) => listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[(i + tabs.length) % tabs.length]?.focus();
  // 방향키·Home·End는 초점만 옮긴다(수동 활성화). 고르기는 Enter·Space(버튼의 기본 동작)와 클릭
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.indexOf((e.target as HTMLElement).dataset.tab as TabId);
    if (i < 0) return;
    const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    focusTab(to);
  };
  const choose = (t: TabId) => {
    onSelect(t);
    // 긴 설명 아래에서 짧은 탭으로 바꿔도 내용 시작이 보이게: 탭 줄이 화면 위로 지나가 있었으면 맨 위로 올린다
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
    });
  };
  return (
    <div ref={listRef} className="la-term-tabs" role="tablist" aria-label="용어 쪽 보기" onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          id={tabId(t)}
          data-tab={t}
          className="la-term-tab"
          aria-selected={t === current}
          aria-controls={panelId(t)}
          tabIndex={t === current ? 0 : -1}
          onClick={() => choose(t)}
        >
          {TAB_LABELS[t]}
          {/* 내용이 있는 탭의 작은 점(지금은 노트). 화면 읽기에는 "노트 있음"으로 읽힌다 */}
          {marked.includes(t) && (
            <>
              <span className="la-term-tab-dot" aria-hidden="true" />
              <span className="visually-hidden"> 있음</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
