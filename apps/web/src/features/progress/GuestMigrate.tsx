// 로그인 전 완독 기록 옮기기(FR-PRG-07, CH-106): 로그인 뒤 이 브라우저에 남은 기록이 있으면 화면 위에 묻는다.
// [내 기록으로 옮기기]: 기존 PUT /api/progress/{termId}로 하나씩 저장(새 API 없음). 서버에 이미 기록이 있는 용어(완독·취소)는 계정의 결정을 따라 그대로 둔다.
// [옮기지 않고 지우기]: 이 브라우저의 임시 기록만 지운다. [나중에]: 이번 방문 동안 숨긴다. Layout이 필요할 때만 불러온다(홈 묶음에 없음)
import { useEffect, useRef, useState } from "react";
import type { IndexEntry } from "@app/content-schema";
import { useJson } from "../../useJson.ts";
import { planMigration, setGuestReads, useGuestReads, type GuestRead } from "./guest.ts";
import { progress, useProgress } from "./store.ts";

type Phase = { kind: "ask" } | { kind: "moving"; done: number; total: number } | { kind: "done"; moved: number; skipped: number } | { kind: "failed"; failed: number };

let later = false; // [나중에]: 이 탭에서 다시 열 때까지(새로고침하면 다시 묻는다)

export default function GuestMigrate() {
  const guest = useGuestReads();
  const state = useProgress();
  const index = useJson<IndexEntry[]>("/content/index.json");
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const [closed, setClosed] = useState(later);
  // 누른 버튼이 사라지므로 포커스를 잃지 않게: 옮기는 동안은 띠에, 끝나면 남은 버튼(닫기·다시 시도)에 둔다
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (phase.kind === "moving") box.current?.focus();
    else if (phase.kind !== "ask") box.current?.querySelector<HTMLButtonElement>(".la-guest-actions button")?.focus();
  }, [phase.kind]);

  const ready = state.status === "ready" && index.state === "ok";
  const plan = ready ? planMigration(guest, state.records, new Set(index.data.map((t) => t.id))) : undefined;
  // 옮길 것이 없으면(모두 이미 기록이 있거나 없어진 용어) 묻지 않고 임시 기록만 비운다
  const nothing = phase.kind === "ask" && plan !== undefined && guest.length > 0 && plan.toSave.length === 0;
  useEffect(() => {
    if (nothing) setGuestReads([]);
  }, [nothing]);

  if (closed || !ready || !plan || nothing) return null;
  if (phase.kind === "ask" && guest.length === 0) return null;

  const move = async () => {
    const failed: GuestRead[] = [];
    setPhase({ kind: "moving", done: 0, total: plan.toSave.length });
    for (const [i, g] of plan.toSave.entries()) {
      try {
        await progress.setRead(g.termId, true, "completed");
      } catch {
        failed.push(g);
      }
      setPhase({ kind: "moving", done: i + 1, total: plan.toSave.length });
    }
    setGuestReads(failed); // 옮긴 것·이미 있던 것·없어진 용어는 지우고, 실패한 것만 남겨 다시 시도한다
    setPhase(failed.length > 0 ? { kind: "failed", failed: failed.length } : { kind: "done", moved: plan.toSave.length, skipped: plan.skipped });
  };
  const discard = () => {
    setGuestReads([]);
    setClosed(true);
  };
  const postpone = () => {
    later = true;
    setClosed(true);
  };

  return (
    <section ref={box} className="la-guest" aria-labelledby="guest-h" tabIndex={-1}>
      <h2 id="guest-h" className="la-guest-title">
        로그인 전 완독 기록
      </h2>
      <div role="status" className="la-guest-body">
        {phase.kind === "ask" && <p>로그인하기 전에 이 브라우저에서 끝까지 본 용어 {plan.toSave.length}개가 아직 내 기록에 없어요. 내 기록으로 옮길까요?</p>}
        {phase.kind === "moving" && (
          <p>
            옮기는 중… ({phase.done}/{phase.total})
          </p>
        )}
        {phase.kind === "done" && (
          <p>
            {phase.moved > 0 ? `${phase.moved}개를 내 기록으로 옮겼어요.` : "옮길 새 기록이 없었어요."}
            {phase.skipped > 0 && ` 이미 기록이 있던 ${phase.skipped}개는 그대로 뒀어요.`}
          </p>
        )}
        {phase.kind === "failed" && <p className="form-error">{phase.failed}개를 옮기지 못했어요. 잠시 후 다시 시도해 주세요.</p>}
      </div>
      <div className="la-guest-actions">
        {(phase.kind === "ask" || phase.kind === "failed") && (
          <>
            <button type="button" className="btn btn-sm btn-cta" onClick={() => void move()}>
              {phase.kind === "failed" ? "다시 시도" : "내 기록으로 옮기기"}
            </button>
            <button type="button" className="btn btn-sm" onClick={discard}>
              옮기지 않고 지우기
            </button>
            <button type="button" className="btn btn-sm" onClick={postpone}>
              나중에
            </button>
          </>
        )}
        {phase.kind === "done" && (
          <button type="button" className="btn btn-sm" onClick={() => setClosed(true)}>
            닫기
          </button>
        )}
      </div>
    </section>
  );
}
