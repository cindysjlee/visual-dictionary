// 용어 쪽 퀴즈 탭(FR-QZ-02~07, docs/11 10.2). 퀴즈 탭을 처음 고를 때만 받는 조각(TermPage가 lazy로 부른다): 문제 파일(/content/quizzes/<id>.json)도 그때 받는다.
// 상태: 불러오는 중 · 불러오기 실패 · 비로그인 맛보기(문 1만, 정답·해설까지, 저장 안 함) · 푸는 중 · 제출 결과(저장 중·저장함·실패) · 지난 기록 · 다시 풀기 · 문제가 바뀐 경우.
// 제출할 때 한 번만 저장한다. 풀다가 나가면 저장하지 않고, [다시 풀기]를 눌러도 새로 제출하기 전까지 서버 기록은 그대로다
import { useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { BuiltQuiz, QuizQuestion } from "@app/content-schema/quiz";
import { useJson } from "../../useJson.ts";
import { loginPath } from "../auth/safeNext.ts";
import { useAuth } from "../auth/store.ts";
import { Marked } from "../dictionary/Marked.tsx";
import { ProgressError, type QuizAnswer } from "../progress/api.ts";
import { progress, quizOf, useProgress } from "../progress/store.ts";
import { compareRecord, type Judged } from "./compare.ts";
import { gradeAnswers } from "./grade.ts";
import { inOrder, shuffledOrders } from "./shuffle.ts";

const MARKS = ["①", "②", "③", "④"];
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });

type Save = "saving" | "saved" | "failed" | "rate-limited" | "signin" | "withdrawn";
type Local = { answers: QuizAnswer[]; score: number; total: number; save: Save };

const saveMessage: Record<Save, string> = {
  saving: "기록을 저장하는 중이에요.",
  saved: "기록을 저장했어요.",
  failed: "기록을 저장하지 못했어요.",
  "rate-limited": "요청이 많아 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  signin: "로그인이 풀렸어요. 다시 로그인하면 기록을 저장할 수 있어요.",
  withdrawn: "탈퇴한 계정이라 기록을 저장할 수 없어요.",
};

function saveStatus(e: unknown): Save {
  if (!(e instanceof ProgressError)) return "failed";
  return e.name === "RateLimited" ? "rate-limited" : e.name === "NotSignedIn" ? "signin" : e.name === "Withdrawn" ? "withdrawn" : "failed";
}

/** 보기 하나가 어떻게 보이는지(결과 화면): 정답·내 답 표지는 글자로도 있다 */
function ChoiceRow({ n, text, right, mine }: { n: string; text: string; right: boolean; mine: boolean }) {
  return (
    <li className={`la-quiz-choice is-result${right ? " is-right" : ""}${mine ? " is-mine" : ""}`}>
      <span className="la-quiz-no" aria-hidden="true">
        {n}
      </span>
      <span className="la-quiz-text">
        <Marked text={text} />
      </span>
      {(right || mine) && (
        <span className="la-quiz-tags">
          {right && <b className="la-quiz-tag is-right">정답</b>}
          {mine && <b className="la-quiz-tag is-mine">내 답</b>}
        </span>
      )}
    </li>
  );
}

/** 채점된 문제 하나: 맞음/틀림, 보기(파일 순서, 표지는 ID로), 정답 해설, 다른 보기가 틀린 이유 */
function Reviewed({ n, q, choice }: { n: number; q: QuizQuestion; choice: string }) {
  const ok = choice === q.answer;
  return (
    <article className="la-quiz-q is-reviewed" aria-labelledby={`${q.id}-h`}>
      <h3 id={`${q.id}-h`} className="la-quiz-stem">
        <span className="la-quiz-n">문 {n}</span> <Marked text={q.stem} />
      </h3>
      <p className={`la-quiz-verdict ${ok ? "is-ok" : "is-no"}`}>
        <span aria-hidden="true">{ok ? "○" : "✕"}</span> {ok ? "맞음" : "틀림"}
      </p>
      <ol className="la-quiz-choices" aria-label="보기">
        {q.choices.map((c, i) => (
          <ChoiceRow key={c.id} n={MARKS[i]!} text={c.text} right={c.id === q.answer} mine={c.id === choice} />
        ))}
      </ol>
      <div className="la-quiz-why">
        <p>
          <b>정답 해설</b> <Marked text={q.explanation} />
        </p>
        <ul>
          {q.choices
            .filter((c) => c.id !== q.answer)
            .map((c) => (
              <li key={c.id}>
                <b>{MARKS[q.choices.indexOf(c)]} 왜 틀렸나</b> <Marked text={c.why ?? ""} />
              </li>
            ))}
        </ul>
      </div>
    </article>
  );
}

/** 기록에 맞는 답이 없는 문제(바뀐 문제·새 문제): 지금 문제의 문장만 보이고 이유를 적는다 */
function Unmatched({ n, j }: { n: number; j: Extract<Judged, { kind: "changed" | "new" }> }) {
  return (
    <article className="la-quiz-q is-unmatched" aria-labelledby={`${j.question.id}-h`}>
      <h3 id={`${j.question.id}-h`} className="la-quiz-stem">
        <span className="la-quiz-n">문 {n}</span> <Marked text={j.question.stem} />
      </h3>
      <p className="la-quiz-note">{j.kind === "changed" ? "지난번에 푼 뒤 고쳐진 문제예요. 지난 답은 보여 드릴 수 없어요." : "새 문제예요. 아직 푼 기록이 없어요."}</p>
    </article>
  );
}

/** 푸는 문제 하나: 라디오 그룹(방향키로 이동, Space로 선택). value는 보기 ID */
function Asking({ n, q, order, value, onPick }: { n: number; q: QuizQuestion; order: readonly string[] | undefined; value: string | undefined; onPick: (id: string) => void }) {
  return (
    <fieldset className="la-quiz-q is-asking">
      <legend className="la-quiz-stem">
        <span className="la-quiz-n">문 {n}</span> <Marked text={q.stem} />
      </legend>
      <div className="la-quiz-choices">
        {inOrder(q, order).map((c, i) => (
          <label key={c.id} className="la-quiz-choice">
            <input type="radio" name={q.id} value={c.id} checked={value === c.id} onChange={() => onPick(c.id)} />
            <span className="la-quiz-no" aria-hidden="true">
              {MARKS[i]}
            </span>
            <span className="la-quiz-text">
              <Marked text={c.text} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const Draft = ({ show }: { show: boolean }) => (show ? <p className="la-quiz-draft">검수 전 문제(개발·테스트 빌드에서만 보여요)</p> : null);

function QuizBody({ quiz }: { quiz: BuiltQuiz }) {
  const auth = useAuth();
  const state = useProgress();
  const here = useLocation();
  const termId = quiz.termId;
  const questions = quiz.questions;
  const rec = quizOf(state, termId);
  const [order, setOrder] = useState(() => shuffledOrders(questions));
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [retaking, setRetaking] = useState(false);
  const [local, setLocal] = useState<Local | null>(null);
  const [revealed, setRevealed] = useState(false); // 맛보기: 정답 확인을 눌렀음
  const [announce, setAnnounce] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const draft = questions.some((q) => q.status === "draft");
  const next = `${here.pathname}${here.search}`;

  if (auth.status === "loading" || (auth.status === "user" && state.status === "loading")) return <p className="la-quiz-loading">문제를 준비하는 중…</p>;

  // ── 비로그인: 맛보기. 문 1만 실제 문제이고, 나머지는 문장을 DOM에 넣지 않은 회색 줄만 둔다(화면 읽기에 안 읽힘)
  if (auth.status !== "user") {
    const first = questions[0]!;
    const rest = questions.length - 1;
    return (
      <>
        <Draft show={draft} />
        {revealed && picks[first.id] ? (
          <Reviewed n={1} q={first} choice={picks[first.id]!} />
        ) : (
          <>
            <Asking n={1} q={first} order={order[first.id]} value={picks[first.id]} onPick={(id) => setPicks({ [first.id]: id })} />
            <div className="la-quiz-actions">
              <button type="button" className="la-btn la-btn-ink" disabled={!picks[first.id]} onClick={() => setRevealed(true)}>
                정답 확인
              </button>
              <span className="la-quiz-sub">맛보기라서 기록은 저장되지 않아요.</span>
            </div>
          </>
        )}
        {rest > 0 && (
          <div className="la-quiz-lock">
            <div className="la-quiz-ghost" aria-hidden="true" inert>
              {Array.from({ length: rest }, (_, i) => (
                <div key={i} className="la-quiz-ghost-q">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
            <div className="la-quiz-lock-note">
              <p>로그인하면 퀴즈를 풀 수 있어요. 나머지 {rest}문제를 풀고 기록을 남길 수 있어요.</p>
              <p className="la-quiz-lock-links">
                <Link className="la-btn la-btn-mark" to={loginPath(next)}>
                  로그인
                </Link>
                <Link className="la-btn" to={`/auth/signup?next=${encodeURIComponent(next)}`}>
                  회원가입
                </Link>
              </p>
            </div>
          </div>
        )}
      </>
    );
  }

  const save = async (answers: QuizAnswer[]) => {
    setLocal((l) => l && { ...l, save: "saving" });
    let result: Save = "saved";
    try {
      await progress.saveQuiz(termId, quiz.version, answers);
    } catch (e) {
      result = saveStatus(e);
    }
    setLocal((l) => l && { ...l, save: result });
    setAnnounce((a) => `${a.split(". ")[0]!.replace(/\.$/, "")}. ${saveMessage[result]}`);
  };
  const submit = () => {
    const g = gradeAnswers(questions, picks);
    setLocal({ ...g, save: "saving" });
    setRetaking(false);
    setAnnounce(`${g.total}문제 중 ${g.score}문제 맞았어요.`);
    void save(g.answers);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const retake = () => {
    setPicks({});
    setOrder(shuffledOrders(questions));
    setRetaking(true);
    setLocal(null);
  };

  const answered = questions.filter((q) => picks[q.id]).length;
  const live = (
    <p role="status" aria-live="polite" className="visually-hidden">
      {announce}
    </p>
  );

  // ── 방금 제출한 결과(저장 상태와 함께). 지금 문제 기준이라 모두 채점된 문제로 보인다
  if (local && !retaking) {
    return (
      <>
        <Draft show={draft} />
        {live}
        <h3 ref={heading} tabIndex={-1} className="la-quiz-score">
          {local.total}문제 중 {local.score}문제 맞았어요
        </h3>
        <p className={`la-quiz-save is-${local.save}`}>
          {saveMessage[local.save]}{" "}
          {(local.save === "failed" || local.save === "rate-limited") && (
            <button type="button" className="la-btn la-btn-sm" onClick={() => void save(local.answers)}>
              다시 저장
            </button>
          )}
          {local.save === "signin" && (
            <Link className="la-btn la-btn-sm" to={loginPath(next)}>
              로그인
            </Link>
          )}
        </p>
        {questions.map((q, i) => (
          <Reviewed key={q.id} n={i + 1} q={q} choice={local.answers.find((a) => a.q === q.id)!.choice} />
        ))}
        <div className="la-quiz-actions">
          <button type="button" className="la-btn la-btn-ink" onClick={retake}>
            다시 풀기
          </button>
        </div>
      </>
    );
  }

  // ── 지난 기록(다시 방문). 문제가 바뀌었으면 같은 문제만 기록을 보이고 나머지는 이유를 적는다
  if (rec && !retaking) {
    const cmp = compareRecord(questions, rec);
    return (
      <>
        <Draft show={draft} />
        <h3 ref={heading} tabIndex={-1} className="la-quiz-score">
          지난 기록: {rec.total}문제 중 {rec.score}문제 맞았어요
        </h3>
        <p className="la-quiz-sub">
          {day(rec.submittedAt)}에 풀었어요.{!cmp.allSame && " (바뀌기 전 문제 기준 점수)"}
        </p>
        {!cmp.allSame && (
          <p className="la-quiz-changed" role="note">
            문제가 바뀌었어요. 다시 풀면 새 기록으로 바뀌어요.
            {cmp.removed > 0 && ` 없어진 문제 ${cmp.removed}개.`}
          </p>
        )}
        {cmp.items.map((j, i) => (j.kind === "same" ? <Reviewed key={j.question.id} n={i + 1} q={j.question} choice={j.answer.choice} /> : <Unmatched key={j.question.id} n={i + 1} j={j} />))}
        <div className="la-quiz-actions">
          <button type="button" className="la-btn la-btn-ink" onClick={retake}>
            다시 풀기
          </button>
        </div>
      </>
    );
  }

  // ── 푸는 중(처음이거나 [다시 풀기] 뒤)
  return (
    <>
      <Draft show={draft} />
      {live}
      {state.status === "error" && (
        <p className="la-quiz-note">
          지난 기록을 불러오지 못했어요.{" "}
          <button type="button" className="la-btn la-btn-sm" onClick={() => progress.reload()}>
            다시 불러오기
          </button>
        </p>
      )}
      {retaking && rec && (
        <p className="la-quiz-note">
          새로 제출하면 지난 기록({rec.score}/{rec.total}, {day(rec.submittedAt)})이 바뀌어요.{" "}
          <button type="button" className="la-btn la-btn-sm" onClick={() => setRetaking(false)}>
            지난 기록 보기
          </button>
        </p>
      )}
      {questions.map((q, i) => (
        <Asking key={q.id} n={i + 1} q={q} order={order[q.id]} value={picks[q.id]} onPick={(id) => setPicks((p) => ({ ...p, [q.id]: id }))} />
      ))}
      <div className="la-quiz-actions">
        <button type="button" className="la-btn la-btn-ink" disabled={answered < questions.length} onClick={submit}>
          제출
        </button>
        <span className="la-quiz-sub">
          {questions.length}문제 중 {answered}문제 골랐어요
        </span>
      </div>
    </>
  );
}

export default function QuizPanel({ termId }: { termId: string }) {
  const [attempt, setAttempt] = useState(0);
  const load = useJson<BuiltQuiz>(`/content/quizzes/${encodeURIComponent(termId)}.json${attempt ? `?try=${attempt}` : ""}`);
  return (
    <section className="la-card la-quiz" aria-labelledby="quiz-h">
      <h2 id="quiz-h">확인 문제</h2>
      {load.state === "loading" && <p className="la-quiz-loading">문제를 불러오는 중…</p>}
      {(load.state === "error" || load.state === "notfound") && (
        <p className="la-quiz-note">
          문제를 불러오지 못했어요.{" "}
          <button type="button" className="la-btn la-btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            다시 불러오기
          </button>
        </p>
      )}
      {load.state === "ok" && <QuizBody quiz={load.data} />}
    </section>
  );
}
