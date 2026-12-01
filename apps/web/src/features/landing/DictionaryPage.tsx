// 랜딩 "사전 지면": 종이 사전의 한 쪽을 펼친 것처럼 '시각화 사전'을 표제어로 풀이한다.
// 쪽 머리(찾아보기) → 표제어 + 입구 버튼(예시 용어부터 보기·학습 경로) → [그림 1](예시 용어의 공격/방어 단계, 손그림) → 풀이 「명사」 ①②③ → 가나다 색인 → 책갈피(가입).
// 完 도장·책갈피: 로그인해 기록을 불러왔으면(/about) 실제 기록만 색인에 보인다. 로그인 전에는 색인에 넣지 않고(이미 기록이 있는 것처럼 보이지 않게), 맨 아래 장부 구역에만 "예시"라고 밝힌 견본을 둔다(지어낸 진행률 없음)
import { useMemo, useState } from "react";
import { Form, Link } from "react-router";
import type { Category } from "@app/content-schema";
import { CATEGORY_LABELS } from "@app/content-schema/labels";
import { IndexColumns, Ledger, Thumbs, useInView } from "../dictionary/Dictionary.tsx";
import { bookmarkIds } from "../progress/bookmarks.ts";
import { isRead, readAt, useProgress, useRecent } from "../progress/store.ts";
import SketchFigure from "./SketchFigure.tsx";
import { josa, type LandingData } from "./LandingPage.tsx";

type Props = { data: LandingData | null; failed: boolean };
const NO_STAMPS: ReadonlySet<string> = new Set();

export default function DictionaryPage({ data, failed }: Props) {
  const [cat, setCat] = useState<Category | "all">("all");
  const progress = useProgress();
  const mine = progress.status === "ready"; // 로그인해 기록을 불러왔다(/about)
  const total = data?.index.length;
  const fields = data?.groups.map(([c]) => CATEGORY_LABELS[c]) ?? [];
  const demo = data?.demo ?? null;
  const demoEntry = demo ? data?.index.find((t) => t.id === demo.id) : undefined;
  const byId = useMemo(() => new Map(data?.index.map((t) => [t.id, t])), [data]);

  // 完 도장: 내 기록이면 다 읽은 표제어, 아니면 장부 구역의 예시(예시 용어와 그 첫 참조 용어)
  const lined = useMemo(() => {
    if (!data) return new Set<string>();
    if (mine) return new Set(data.index.filter((t) => isRead(progress, t.id)).map((t) => t.id));
    const first = demoEntry ?? data.index[0];
    return new Set([first?.id, first?.related.find((id) => byId.has(id))].filter((id): id is string => !!id));
  }, [data, mine, progress, demoEntry, byId]);

  // 책갈피: 내 기록이면 최근 본 것 중 아직 다 읽지 않은 표제어, 아니면 장부 구역 예시의 도장과 겹치지 않는 참조 용어
  const recent = useRecent();
  const resumeId = useMemo(() => {
    if (!data) return undefined;
    if (mine) return progress.status === "ready" ? bookmarkIds(progress.records, recent).find((id) => byId.has(id)) : undefined;
    return (demoEntry ?? data.index[0])?.related.find((id) => byId.has(id) && !lined.has(id));
  }, [data, mine, recent, progress, demoEntry, byId, lined]);

  const shown = (data?.index ?? []).filter((t) => cat === "all" || t.category === cat);

  // 색인·책갈피가 화면에 들어오면 장부 막대를 한 번 채운다(동작 줄이기면 처음부터 채워져 있다, dictionary.css)
  const [indexRef, inView] = useInView(!!data);
  const [bookRef, bookInView] = useInView(!!data);

  return (
    <div className="la">
      <header className="la-runhead la-runhead-landing">
        {/* 좁은 화면에서는 숨긴다: 상단바 로고와 표제어가 이미 이름을 두 번 보인다(CSS .la-runhead-name) */}
        <span className="la-runhead-name">시각화 사전</span>
        <Form method="get" action="/terms" role="search" className="la-lookup">
          <label htmlFor="la-q">검색</label>
          <input id="la-q" name="q" type="search" placeholder="예: XSS, 데드락" autoComplete="off" />
          <button type="submit">찾기</button>
        </Form>
        {data && (
          <span className="la-guide">
            용어 <span className="la-num">{data.index.length}</span>, 분야 <span className="la-num">{data.groups.length}</span>
          </span>
        )}
      </header>

      <div className="la-spread">
        <article className="la-entry" aria-labelledby="la-hw">
          <h1 id="la-hw" className="la-headword">
            시각화 사전
            <span className="la-hanja">
              <span lang="ko-Hani">[視覺化辭典]</span> <span lang="en">visual dictionary</span>
            </span>
          </h1>
          <p className="la-gloss">
            단계별 그림으로 보는 <span className="la-nobr">보안·CS</span> 용어 사전
          </p>
          {/* 처음 온 사람의 입구: 가장 설득력 있는 데모(예시 용어)의 용어 쪽(3D 장면)과, 순서대로 읽는 학습 경로(색인 맨 위) */}
          <p className="la-actions">
            <Link className="la-btn la-btn-ink" to={demoEntry ? `/terms/${demoEntry.id}` : "/terms"}>
              {demoEntry ? `${demoEntry.name}부터 보기` : "용어 둘러보기"}
            </Link>
            <Link className="la-btn" to="/terms">
              학습 경로 보기
            </Link>
          </p>
          <p className="la-signup-note">
            {mine ? (
              <Link to="/me">내 단어장 보기</Link>
            ) : (
              <>
                {total !== undefined ? `용어 ${total}개 모두 로그인 없이 볼 수 있어요. ` : "로그인 없이 모든 용어를 볼 수 있어요. "}읽은 기록을 남기려면 <Link to="/auth/signup">회원가입</Link>
              </>
            )}
          </p>
          {failed && (
            <p className="la-note" role="alert">
              용어 목록을 불러오지 못했습니다. 새로고침하거나 용어 둘러보기로 가 주세요.
            </p>
          )}
        </article>

        {demo ? <SketchFigure term={demo} mine={mine} /> : <figure className="la-fig la-fig-wait" aria-busy="true" aria-label="그림을 불러오는 중" />}

        {/* 사전 형식의 풀이(「명사」, ①②③)는 컨셉으로 두되 입구와 그림 1 뒤에 둔다(좁은 화면에서 데모가 먼저 보이게). 完 도장 설명은 아래 책갈피 구역으로 미뤘다 */}
        <div className="la-sense-block">
          <p className="la-pos">「명사」</p>
          <ol className="la-senses">
            <li>
              보안 공격과 컴퓨터 과학 개념을 단계별 그림으로 풀어 쓴 용어 사전.
              {total !== undefined && (
                <>
                  {" "}
                  {fields.join(", ")} 분야의 용어 <span className="la-num">{total}</span>개를 싣는다.
                </>
              )}
            </li>
            <li>
              공격이 어떻게 진행되는지, 방어를 켜면 어느 단계에서 막히는지를 같은 장면으로 견주어 보인다. 그림 1은 손으로 그린 맛보기이고, 각 용어 쪽에서는 같은 흐름을 3D 장면으로 돌려 볼 수 있다.
              {demoEntry && demoEntry.blockedAt.length > 0 && (
                <span className="la-example">
                  ¶ {josa(demoEntry.name, "은", "는")} 방어를 켜면 <span className="la-num">{demoEntry.blockedAt[0]}</span>단계에서 막힌다.
                </span>
              )}
            </li>
            <li>로그인하면 읽은 용어와 진행률이 기록으로 남는, 나만의 사전. 로그인 없이도 모든 용어를 볼 수 있다.</li>
          </ol>
        </div>
      </div>

      <section ref={indexRef} id="la-index" className={inView ? "la-index is-inview" : "la-index"} aria-labelledby="la-index-title">
        <div className="la-index-head">
          <h2 id="la-index-title">용어 색인</h2>
          <p>
            {total === undefined
              ? "용어를 불러오는 중입니다."
              : mine
                ? `가나다순 ${total}개. 完 도장은 내가 끝까지 읽은 용어다.`
                : `가나다순 ${total}개, 모두 로그인 없이 볼 수 있다.`}
          </p>
        </div>
        {/* 엄지 색인: 분야별로 색인을 좁힌다 */}
        {data && <Thumbs label="분야로 걸러 보기" groups={data.groups} total={data.index.length} value={cat} onChange={setCat} />}
        {/* 로그인 전에는 도장·책갈피·"미리보기" 표지를 색인에 넣지 않는다(이미 기록이 있는 것처럼 보이지 않게). 예시는 아래 장부 구역에서 "예시"라고 밝히고 보인다 */}
        <IndexColumns terms={shown} byId={byId} lined={mine ? lined : NO_STAMPS} readAt={mine ? (id) => readAt(progress, id) : undefined} resumeId={mine ? resumeId : undefined} />
      </section>

      <section ref={bookRef} className={bookInView ? "la-bookmark is-inview" : "la-bookmark"} aria-labelledby="la-bm-title">
        <span className="la-ribbon" aria-hidden="true" />
        <div className="la-bm-text">
          <h2 id="la-bm-title">{mine ? "내 사전의 完 도장" : "읽은 만큼 完 도장이 쌓이는 사전"}</h2>
          <p>
            {mine
              ? "끝까지 본 용어에 完 도장이 찍히고, 분야마다 몇 개를 완독했는지 쌓인다. 다른 브라우저에서도 같다."
              : "완독한 책에 도장을 찍듯, 끝까지 본 용어에 完 도장이 남습니다. 찍은 날짜도 함께 남고, 기록은 계정에 저장되어 다른 브라우저에서 열어도 같은 곳에서 이어집니다."}
          </p>
          <dl className="la-bm-list">
            <div>
              <dt>完 도장</dt>
              <dd>끝까지 본 용어에 완독한 날짜와 함께 도장이 찍힌다.</dd>
            </div>
            <div>
              <dt>분야별 진행률</dt>
              <dd>분야마다 도장 찍힌 용어가 몇 개인지 쌓인다.</dd>
            </div>
            <div>
              <dt>책갈피</dt>
              <dd>읽다 만 용어에 책갈피가 꽂히고, 최근 본 용어가 목록 첫머리에 남는다.</dd>
            </div>
          </dl>
          <p className="la-actions">
            {mine ? (
              <Link className="la-btn la-btn-ink" to="/me">
                내 단어장 보기
              </Link>
            ) : (
              <>
                <Link className="la-btn la-btn-mark" to="/auth/signup">
                  회원가입
                </Link>
                <Link className="la-btn" to="/auth/login">
                  로그인
                </Link>
              </>
            )}
          </p>
        </div>
        {data && (
          <Ledger
            groups={data.groups}
            lined={lined}
            caption={mine ? "분야별 진행률" : "예시 (내 기록이 아니에요)"}
            note={!mine && lined.size > 0 ? `예를 들어 ${[...lined].map((id) => byId.get(id)?.name).join("·")}를 완독했다면` : undefined}
            resume={resumeId ? byId.get(resumeId) : undefined}
            resumeNote={mine ? undefined : " (예시)"}
          />
        )}
      </section>
    </div>
  );
}
