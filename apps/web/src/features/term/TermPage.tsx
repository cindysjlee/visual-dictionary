// 표제어 한 쪽(/terms/:id): 쪽 머리(색인으로) → 머리 영역(표제어 + 원어 표기 + 「분야」 〔단계, 방어〕 | 오른쪽에 큰 完 도장: 날짜·완독 취소) → 그 아래 카드 폭 전체에 설명(설명 틀)
// → [그림 1] 3D 플레이어 → 방어(해결) 방법 → 참고 문헌 → "→ 참조" 관련 표제어.
// 본문은 표시 문법(==형광펜==·`코드`)을 Marked로 그린다. 내용 묶음은 종이색 카드, 넓은 화면에서는 옆에 차례(TOC)
import { Link, useLocation, useNavigationType, useParams } from "react-router";
import type { BuiltTerm, IndexEntry } from "@app/content-schema";
import { defenseCounts } from "@app/content-schema/scene";
import NotFoundPage from "../../NotFoundPage.tsx";
import { ErrorNotice } from "../../ErrorNotice.tsx";
import { usePageMeta } from "../../pageMeta.ts";
import { useJson } from "../../useJson.ts";
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/store.ts";
import { entryMeta, Field, SeeAlso } from "../dictionary/Dictionary.tsx";
import { Marked } from "../dictionary/Marked.tsx";
import { StampNote, TitleStamp, useStudy } from "../progress/StudyMark.tsx";
import { DefenseCompare } from "./DefenseCompare.tsx";
import { Explanation } from "./Explanation.tsx";
import { hasNote, progress, useProgress } from "../progress/store.ts";
import type { PlayerJump } from "../../players/Player.tsx"; // 타입만이라 묶음에 들어가지 않는다
import { PAGE_TURN_MS, TAB_WAIT_MS, availableTabs, notesEnabled, panelId, tabId, TermTabList, useTermTab, type TabId } from "./TermTabs.tsx";

// 플레이어(Motion 포함)는 상세 페이지에서만 받는다. 홈 묶음을 가볍게 유지
const Player = lazy(() => import("../../players/Player.tsx"));
// 퀴즈·노트 탭: 각 탭을 처음 고를 때만 받는다(퀴즈는 문제 파일도 그때). 홈 묶음에 없다(check:bundle)
const QuizPanel = lazy(() => import("../quiz/QuizPanel.tsx"));
const NotePanel = lazy(() => import("../notes/NotePanel.tsx"));

/** 참고 자료의 출처 이름(주소의 도메인으로) */
export function sourceOf(url: string) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  const known: [RegExp, string][] = [
    [/owasp\.org$/, "OWASP"],
    [/mozilla\.org$/, "MDN"],
    [/amazon\.com$|aws\.amazon/, "AWS"],
    [/ietf\.org$|rfc-editor\.org$/, "IETF"],
    [/w3\.org$/, "W3C"],
    [/microsoft\.com$/, "Microsoft"],
    [/oracle\.com$/, "Oracle"],
    [/python\.org$/, "Python"],
    [/cloudflare\.com$/, "Cloudflare"],
    [/portswigger\.net$/, "PortSwigger"],
    [/cwe\.mitre\.org$|mitre\.org$/, "MITRE"],
    [/kernel\.org$/, "Linux kernel"],
    [/wikipedia\.org$/, "Wikipedia"],
  ];
  return known.find(([re]) => re.test(host))?.[1] ?? host;
}

/** 이 쪽 차례(넓은 화면에서만 보인다): 화면에 들어온 구역을 aria-current로 표시 */
function Toc({ items }: { items: { id: string; label: string }[] }) {
  const [current, setCurrent] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [items]);
  return (
    <nav className="la-toc" aria-label="이 페이지 목차">
      <ol>
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} aria-current={current === i.id ? "location" : undefined}>
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function TermDetail({ term }: { term: BuiltTerm }) {
  const index = useJson<IndexEntry[]>("/content/index.json");
  usePageMeta(term.name, term.summary); // 탭 제목·설명(용어 이름과 한 줄 요약)
  // JSON에 적은 순서대로, 배포된(published, 목록에 있는) 용어만 링크한다
  const related = index.state === "ok" ? term.related.flatMap((id) => index.data.find((t) => t.id === id) ?? []) : [];
  const prerequisites = index.state === "ok" ? term.prerequisites.flatMap((id) => index.data.find((t) => t.id === id) ?? []) : [];
  const isSecurity = term.category === "web-security";
  const auth = useAuth();
  const study = useStudy(term.id); // 플레이어가 마지막 단계에 도착하면 도장이 자동으로 찍힌다
  const { hash } = useLocation();
  const navType = useNavigationType();
  // 탭(FR-DTL-06, docs/11 3절): 퀴즈 탭은 index.json의 quiz(내보낼 문제가 있음)로 정한다(공개 문제가 있는 용어만). 노트 탭은 공개 스위치(NOTES_ENABLED)가 켜졌을 때 모든 용어에 있다
  const hasQuiz = index.state === "ok" && !!index.data.find((t) => t.id === term.id)?.quiz;
  const notes = notesEnabled();
  const tabs = useMemo(() => availableTabs({ hasQuiz, notes }), [hasQuiz, notes]);
  const noteDot = hasNote(useProgress(), term.id) ? (["note"] as const) : []; // 노트에 내용이 있으면 탭 이름 옆 점
  const { tab, select, requested } = useTermTab(tabs);
  const many = tabs.length > 1;
  // 주소가 아직 없는 탭(퀴즈)을 불렀고 index.json을 기다리는 중이면 설명을 그리지 않고 자리만 보인다(설명이 잠깐 보였다 바뀌는 깜빡임 방지).
  // 받지 못해도(실패·느림) 영원히 비워 두지 않는다: 실패하면 바로, 느리면 TAB_WAIT_MS 뒤에 설명으로 돌아온다
  const [gaveUp, setGaveUp] = useState(false);
  const waiting = requested !== null && !tabs.includes(requested) && index.state === "loading" && !gaveUp;
  useEffect(() => {
    if (!waiting) return;
    const id = setTimeout(() => setGaveUp(true), TAB_WAIT_MS);
    return () => clearTimeout(id);
  }, [waiting]);
  // 퀴즈·노트 패널은 처음 고를 때 그리고, 그 뒤로는 숨기기만 한다(푸는 중·쓰는 중인 내용이 탭을 바꿔도 남게)
  const opened = useRef(new Set<TabId>());
  opened.current.add(tab);
  // 책장 넘김(CH-79): 뒤 탭으로 가면 옛 쪽이 책등(왼쪽)을 축으로 넘어가며 새 쪽이 드러나고, 앞 탭으로 가면 새 쪽이 넘어와 덮인다.
  // 넘기는 동안만 옛 쪽을 숨기지 않고 둔다. 동작 줄이기·테스트(__noPageTurn)에서는 건너뛴다
  const prevTab = useRef(tab);
  const [turn, setTurn] = useState<{ from: TabId; to: TabId } | null>(null);
  const settled = useRef(false); // 기다림이 끝난 첫 화면은 기준만 잡는다(주소가 부른 탭으로 처음 정해지는 것이지 책장을 넘기는 게 아니다)
  useLayoutEffect(() => {
    if (waiting) return;
    if (!settled.current) {
      settled.current = true;
      prevTab.current = tab;
      return;
    }
    const from = prevTab.current;
    if (from === tab) return;
    prevTab.current = tab;
    if (!many || (globalThis as { __noPageTurn?: boolean }).__noPageTurn || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setTurn({ from, to: tab });
    const id = setTimeout(() => setTurn(null), PAGE_TURN_MS);
    return () => clearTimeout(id);
  }, [tab, many, waiting]);
  const turning = turn?.to === tab ? turn : null; // 넘기는 중(가장 마지막 고른 탭 기준)
  const turnOf = (t: TabId) => (!turning ? undefined : turning.from === t ? (tabs.indexOf(turning.to) > tabs.indexOf(t) ? "out" : "under") : turning.to === t ? (tabs.indexOf(t) < tabs.indexOf(turning.from) ? "in" : "under") : undefined);
  // 퀴즈·노트 패널은 안에 초점 받을 요소가 없을 수 있어 패널 자체가 초점을 받는다(APG tabs). 설명 패널은 각주·플레이어가 있어 그대로
  const panel = (t: TabId) => (many ? { role: "tabpanel", id: panelId(t), "aria-labelledby": tabId(t), hidden: (t !== tab && t !== turning?.from) || (waiting && t === "explain"), "data-turn": turnOf(t), tabIndex: t === "explain" ? undefined : 0 } : {});
  // 용어 쪽은 늘 맨 위(용어 이름)에서 시작한다(Layout의 ScrollRestoration). 주소에 #term-fig처럼 가리키는 곳이 있을 때만 거기서 시작한다.
  // 내용이 늦게 도착한 첫 방문은 라우터가 그 자리를 아직 모르므로 여기서 한 번 옮긴다. 뒤로 가기(POP)는 라우터가 먼저 떠난 위치를 복원하므로(앞선 형제 효과),
  // 이미 맨 위가 아니면 건드리지 않는다. 주소를 직접 열었을 때도 POP이지만 그때는 맨 위라 해시로 간다. 해시가 가리키는 곳은 설명 탭에 있으므로 설명일 때만
  useLayoutEffect(() => {
    if (!hash || tab !== "explain" || (navType === "POP" && window.scrollY > 0)) return;
    try {
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    } catch {
      // 해석할 수 없는 해시는 무시한다(맨 위에서 시작)
    }
    // 처음 그려질 때만: 쪽 안 차례 링크로 해시가 바뀌는 것은 라우터가 처리한다
  }, []);
  // 최근 본 용어(FR-PRG-06): 로그인 상태로 상세를 열면 한 번 기록한다. 실패해도 화면은 그대로
  useEffect(() => {
    if (auth.status === "user") progress.recordView(term.id);
  }, [auth.status, term.id]);
  const meta = entryMeta({ stepCount: term.scenario.steps.length, defenseCount: defenseCounts(term).defenseCount, category: term.category });
  const original = [term.englishName, ...term.aliases].filter(Boolean).join(" · ");
  // "¶ n단계"를 누르면 그림 1로 올라가 그 방어 모드의 n단계를 보인다
  const [jump, setJump] = useState<PlayerJump>();
  const showDefense = (defense: number | null, step: number) => {
    setJump((j) => ({ defense, step, n: (j?.n ?? 0) + 1 }));
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("term-fig")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };
  const toc = useState(() => [
    { id: "term-def", label: "설명" },
    { id: "term-fig", label: "애니메이션" },
    ...(term.defenses.length > 0 ? [{ id: "term-defense", label: isSecurity ? "방어" : "해결" }] : []),
    { id: "term-refs", label: "참고" },
  ])[0];

  return (
    <div className="la la-page la-term">
      <header className="la-runhead">
        <span className="la-runhead-name">
          <Link to="/terms">← 용어 색인으로</Link>
        </span>
        <span />
        <span className="la-guide">
          <Field category={term.category} />
        </span>
      </header>

      <div className="la-term-layout">
        {/* 왼쪽 세로 차례는 설명 탭에서만(다른 탭에서는 칸만 비워 본문이 옆으로 움직이지 않는다, CSS grid-column) */}
        {tab === "explain" && !waiting && <Toc items={toc} />}
        <article className="la-term-page" aria-labelledby="term-hw">
          {/* 머리 카드: 제목 블록 | 오른쪽 큰 도장(제목과 원어 두 줄 높이) + 아랫단 탭 줄(탭이 둘 이상일 때). 아래 첫 패널 카드와 이어 붙어 한 장으로 보인다.
              Tab 순서(문서 순서): 완독 취소 → 탭 → 본문(각주) → 플레이어 → 도장 알림의 취소 */}
          <div className={`la-term-head la-card${many ? " la-term-head-flags" : ""}`}>
            <div className="la-term-top">
              <div className="la-term-title">
                <h1 id="term-hw" className="la-headword term-title">
                  {term.name}
                </h1>
                {original && (
                  <p className="la-hanja term-sub" lang={term.englishName ? "en" : undefined}>
                    {original}
                  </p>
                )}
                <p className="la-pos">
                  <Field category={term.category} /> <span className="la-num">{meta}</span>
                </p>
                {prerequisites.length > 0 && <SeeAlso list={prerequisites} className="la-see la-term-pre" label="먼저 보면 좋은 용어" />}
              </div>
              <TitleStamp study={study} />
            </div>
            {many && !waiting && <TermTabList tabs={tabs} current={tab} onSelect={select} marked={noteDot} />}
          </div>

          <div className="la-term-pages">
          {/* 설명 탭: 지금까지의 쪽 내용 그대로. 다른 탭으로 가도 지우지 않고 숨긴다(플레이어 단계·모드 유지, 숨으면 일시정지) */}
          {waiting && (
            <div className="la-term-panel" data-waiting="">
              <section className="la-card" aria-busy="true">
                <p className="la-quiz-loading">불러오는 중…</p>
              </section>
            </div>
          )}
          <div className="la-term-panel" {...panel("explain")} {...(waiting ? { hidden: true } : {})}>
            <div id="term-def" className="la-term-explain la-card">
              {typeof term.description === "string" ? (
                // 초안 자리 표시("(설명 준비 중)", draft만): 문단 하나
                <p className="la-term-def term-desc">
                  <Marked text={term.description} />
                </p>
              ) : (
                <Explanation term={term} data={term.description} />
              )}
            </div>

            <figure id="term-fig" className="la-term-fig la-card" aria-labelledby="term-fig-cap">
              <Suspense fallback={<PlayerSkeleton />}>
                <Player term={term} jump={jump} onComplete={study.onComplete} active={tab === "explain" && !waiting} />
              </Suspense>
              <StampNote study={study} />
              <figcaption id="term-fig-cap">
                <b>그림 1.</b> {term.name}의 단계별 장면. 무대를 끌면 돌려 볼 수 있다.
              </figcaption>
            </figure>
            {term.defenses.length > 0 && (
              <section id="term-defense" className="la-term-sec la-card la-card-defense" aria-labelledby="term-def-h">
                <h2 id="term-def-h">{isSecurity ? "방어 방법" : "해결 방법"}</h2>
                <DefenseCompare term={term} onJump={showDefense} />
                <ol className="la-defenses">
                  {term.defenses.map((d, i) => {
                    const at = d.blockedAtStep ?? d.branchAtStep;
                    return (
                      <li key={d.name}>
                        <h3 className="defense-title">{d.name}</h3>
                        {at && (
                          <p className="la-defense-at">
                            ¶{" "}
                            {/* 누르면 그림 1이 이 방어의 모드로 그 단계를 보여 준다 */}
                            <button type="button" className="la-defense-jump" onClick={() => showDefense(i, at)}>
                              <span className="la-num">{at}</span>
                              {d.blockedAtStep ? "단계에서 막힌다." : "단계부터 다른 흐름으로 간다."}
                              <span className="visually-hidden"> 그림 1에서 보기</span>
                            </button>
                          </p>
                        )}
                        <p>
                          <Marked text={d.description} />
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            <section id="term-refs" className="la-term-sec la-card" aria-labelledby="term-ref-h">
              <h2 id="term-ref-h">참고 자료</h2>
              <ul className="link-list la-refs">
                {term.references.map((r) => (
                  <li key={r.url}>
                    <span className="la-ref-src">{sourceOf(r.url)}</span>
                    <a href={r.url} rel="noopener noreferrer">
                      {r.title}
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            {related.length > 0 && <SeeAlso list={related} className="la-see la-term-see related" />}
          </div>

          {/* 퀴즈·노트 탭: 처음 고를 때 그리고, 그 뒤로는 숨기기만 한다(쓰던 노트·푸는 퀴즈가 탭을 바꿔도 남는다) */}
          {tabs
            .filter((t) => t !== "explain" && opened.current.has(t))
            .map((t) => (
              <div key={t} className="la-term-panel" {...panel(t)}>
                <Suspense fallback={null}>
                  {t === "quiz" ? <QuizPanel termId={term.id} /> : <NotePanel termId={term.id} termName={term.name} active={tab === "note"} />}
                </Suspense>
              </div>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
}

/** 불러오는 동안에도 플레이어 크기만큼 자리를 잡아 레이아웃이 밀리지 않게 한다(CLS) */
const PlayerSkeleton = () => (
  <section className="glass card player player-skeleton" aria-label="애니메이션 플레이어" aria-busy="true">
    <p className="muted">플레이어를 불러오는 중…</p>
  </section>
);

function TermSkeleton() {
  return (
    <div className="la la-page la-term" aria-busy="true">
      <div className="la-term-head detail-skeleton">
        <p className="muted">불러오는 중…</p>
      </div>
      <PlayerSkeleton />
    </div>
  );
}

export default function TermPage() {
  const { id } = useParams();
  const load = useJson<BuiltTerm>(`/content/terms/${id}.json`);

  if (load.state === "loading") return <TermSkeleton />;
  if (load.state === "notfound") return <NotFoundPage message="찾는 용어가 없습니다." />;
  if (load.state === "error") return <ErrorNotice title="용어를 불러오지 못했습니다." />;
  // key: 다른 용어로 바뀌면 재생 상태·완독 안내 같은 이 쪽의 상태를 처음부터 다시 시작한다(캐시된 용어는 "불러오는 중"을 거치지 않는다)
  return <TermDetail key={load.data.id} term={load.data} />;
}
