// 용어 쪽 노트 탭(FR-NT-01~08, docs/11 4절·10.3). 노트 탭을 처음 고를 때만 받는 조각(TermPage가 lazy로 부른다).
// 로그인한 사용자만 쓴다(비로그인은 안내와 [로그인] [회원가입]만). 노트는 이 탭을 열 때 받고, 입력을 멈추면 자동 저장한다(session.ts).
// 표시는 항상 일반 텍스트: textarea와 React 텍스트만 쓰고 HTML·마크다운으로 해석하지 않는다. 노트 본문을 로그·콘솔·URL·저장소에 남기지 않는다
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router";
import { loginPath } from "../auth/safeNext.ts";
import { useAuth } from "../auth/store.ts";
import { ProgressError, progressApi, type NoteDoc } from "../progress/api.ts";
import { progress } from "../progress/store.ts";
import { NOTE_MAX_CHARS, NOTE_NEAR_LEFT, noteLength } from "./rules.ts";
import { NoteSession, type NoteSnapshot, type NoteStatus } from "./session.ts";

const STATUS_TEXT: Record<Exclude<NoteStatus, "invalid">, string> = {
  saved: "저장됨",
  dirty: "저장 전",
  saving: "저장 중…",
  retrying: "저장이 잠시 안 돼요. 곧 다시 시도해요.",
  failed: "저장하지 못했어요. 쓴 글은 그대로 있어요.",
  conflict: "다른 창에서 바뀌어 저장을 멈췄어요.",
  signin: "로그인이 풀렸어요. 다시 로그인하면 저장할 수 있어요. 쓴 글은 그대로 있어요.",
  withdrawn: "탈퇴한 계정이라 저장할 수 없어요.",
};

const statusText = (s: NoteSnapshot) => (s.status !== "invalid" ? STATUS_TEXT[s.status] : s.problem === "too-long" ? "글자 수를 줄이면 저장돼요." : "저장할 수 없는 글자가 들어 있어요.");

const n = (v: number) => v.toLocaleString("ko-KR");

function Counter({ id, length }: { id: string; length: number }) {
  const left = NOTE_MAX_CHARS - length;
  return (
    <p id={id} className={`la-note-count${left < 0 ? " is-over" : ""}`}>
      <span className="la-num">
        {n(length)} / {n(NOTE_MAX_CHARS)}
      </span>
      {left < 0 && ` · ${n(NOTE_MAX_CHARS)}자를 넘었어요`}
      {left >= 0 && left <= NOTE_NEAR_LEFT && ` · ${n(left)}자 남음`}
    </p>
  );
}

function NoteEditor({ termId, termName, initial, active }: { termId: string; termName: string; initial: NoteDoc | null; active: boolean }) {
  const [session] = useState(
    () =>
      new NoteSession(
        (t, text, rev) => progressApi().then((api) => api.putNote(t, text, rev)),
        termId,
        initial,
        (nonEmpty, at) => progress.noteSaved(termId, nonEmpty, at),
      ),
  );
  return <NoteView session={session} termName={termName} active={active} />;
}

/** 세션의 상태를 그린다(테스트가 세션을 직접 넣어 일반 텍스트로만 그려지는지 본다) */
export function NoteView({ session, termName, active }: { session: NoteSession; termName: string; active: boolean }) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const here = useLocation();
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  // 쪽을 나가거나(언마운트) 다른 탭으로 가면 기다리지 않고 한 번 저장한다
  useEffect(() => () => session.flush(), [session]);
  useEffect(() => {
    if (!active) session.flush();
  }, [active, session]);
  // 저장 안 된 글이 있으면 브라우저를 닫거나 새로고침할 때 "떠나시겠어요?" 확인
  useEffect(() => {
    if (!snap.unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [snap.unsaved]);

  const settle = (pick: () => void) => {
    pick();
    area.current?.focus(); // 충돌 안내가 사라져도 초점이 길을 잃지 않게
  };
  const length = noteLength(snap.text);

  return (
    <>
      <p className="la-note-sub">나만 볼 수 있는 메모예요. 서식 없이 글자만 저장돼요.</p>
      <label htmlFor={id} className="visually-hidden">
        {termName} 노트
      </label>
      <textarea
        ref={area}
        id={id}
        className="la-note-input"
        rows={10}
        value={snap.text}
        aria-describedby={`${id}-count`}
        aria-invalid={length > NOTE_MAX_CHARS || undefined}
        onChange={(e) => session.edit(e.target.value)}
        onBlur={() => session.flush()}
      />
      <div className="la-note-foot">
        <Counter id={`${id}-count`} length={length} />
        <p role="status" aria-live="polite" className={`la-note-state is-${snap.status}`}>
          {statusText(snap)}
        </p>
      </div>

      {(snap.status === "failed" || snap.status === "retrying" || snap.status === "signin") && (
        <p className="la-note-actions">
          {snap.status === "signin" && (
            <a className="la-btn la-btn-mark" href={loginPath(`${here.pathname}${here.search}`)} target="_blank" rel="noopener noreferrer">
              로그인<span className="visually-hidden"> (새 탭)</span>
            </a>
          )}
          <button type="button" className="la-btn la-btn-ink" onClick={() => session.retryNow()}>
            {snap.status === "retrying" ? "지금 저장" : "다시 저장"}
          </button>
        </p>
      )}

      {snap.status === "conflict" && (
        <div className="la-note-conflict" role="alert">
          <p>
            <b>다른 창에서 이 노트가 바뀌었어요.</b> 내가 쓴 글은 그대로 두었어요. 어느 쪽을 남길지 골라 주세요.
          </p>
          <div className="la-note-server" role="region" aria-label="다른 창에서 저장한 내용" tabIndex={0}>
            {snap.server?.text ? snap.server.text : <span className="la-note-empty">(비어 있어요)</span>}
          </div>
          <p className="la-note-actions">
            <button type="button" className="la-btn" onClick={() => settle(() => session.takeServer())}>
              다른 창의 내용으로 바꾸기
            </button>
            <button type="button" className="la-btn la-btn-ink" onClick={() => settle(() => session.overwrite())}>
              지금 내용으로 덮어쓰기
            </button>
          </p>
        </div>
      )}
    </>
  );
}

type Load = { state: "loading" } | { state: "ok"; note: NoteDoc | null } | { state: "error"; name: ProgressError["name"] | "ProgressFailed" };

function NoteLoader({ termId, termName, active, next }: { termId: string; termName: string; active: boolean; next: string }) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    setLoad({ state: "loading" });
    progressApi()
      .then((api) => api.getNote(termId))
      .then(
        (note) => alive && setLoad({ state: "ok", note }),
        (e: unknown) => alive && setLoad({ state: "error", name: e instanceof ProgressError ? e.name : "ProgressFailed" }),
      );
    return () => {
      alive = false;
    };
  }, [termId, attempt]);

  if (load.state === "loading") return <p className="la-note-sub" aria-busy="true">노트를 불러오는 중…</p>;
  if (load.state === "error") {
    // 불러오지 못하면 입력 칸을 잠근다: 서버에 있는 내용을 모른 채 빈 글로 덮어쓰지 않게
    const message = load.name === "NotSignedIn" ? "로그인이 풀렸어요. 다시 로그인한 뒤 노트를 불러와 주세요." : load.name === "Withdrawn" ? "탈퇴한 계정이라 노트를 볼 수 없어요." : "노트를 불러오지 못했어요.";
    return (
      <>
        <textarea className="la-note-input" rows={10} disabled value="" aria-label={`${termName} 노트(불러오지 못해 잠김)`} readOnly />
        <p role="alert" className="la-note-state is-failed">
          {message}
        </p>
        <p className="la-note-actions">
          {load.name === "NotSignedIn" && (
            <Link className="la-btn la-btn-mark" to={loginPath(next)}>
              로그인
            </Link>
          )}
          {load.name !== "Withdrawn" && (
            <button type="button" className="la-btn la-btn-ink" onClick={() => setAttempt((a) => a + 1)}>
              다시 불러오기
            </button>
          )}
        </p>
      </>
    );
  }
  return <NoteEditor termId={termId} termName={termName} initial={load.note} active={active} />;
}

export default function NotePanel({ termId, termName, active }: { termId: string; termName: string; active: boolean }) {
  const auth = useAuth();
  const here = useLocation();
  const next = `${here.pathname}${here.search}`;
  return (
    <section className="la-card la-note" aria-labelledby="note-h">
      <h2 id="note-h">내 노트</h2>
      {auth.status === "loading" && <p className="la-note-sub">불러오는 중…</p>}
      {auth.status === "user" && <NoteLoader key={`${auth.email}:${termId}`} termId={termId} termName={termName} active={active} next={next} />}
      {auth.status !== "user" && auth.status !== "loading" && (
        <div className="la-note-lock">
          <p>로그인하면 이 용어에 대한 내 노트를 남길 수 있어요</p>
          <p className="la-note-actions">
            <Link className="la-btn la-btn-mark" to={loginPath(next)}>
              로그인
            </Link>
            <Link className="la-btn" to={`/auth/signup?next=${encodeURIComponent(next)}`}>
              회원가입
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
