// 플레이어 진입점: 엔진·공통 UI는 항상, 3D 장면은 WebGL이 있을 때만 동적 import한다(홈 묶음에 three.js가 들어가지 않게)
import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { MotionConfig } from "motion/react";
import type { Term } from "@app/content-schema";
import { stepView } from "@app/content-schema/scene";
import PlayerShell from "./PlayerShell.tsx";
import StepList2D from "./StepList2D.tsx";
import type { StageProps } from "./stage.ts";
import { usePlayback } from "./usePlayback.ts";
import { canUseWebGL } from "./webgl.ts";

// 플레이어 유형별 3D 장면(용어별 코드 없음). 아직 3D 장면이 없는 유형은 2D 대체 화면
const SCENES = {
  flow: lazy(() => import("./three/FlowScene.tsx")),
  stack: lazy(() => import("./three/stack/StackScene.tsx")),
  lock: lazy(() => import("./three/lock/LockScene.tsx")),
} as const;

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (cb: () => void) => {
  const q = matchMedia(REDUCED_QUERY);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
};
const useReducedMotionPref = () => useSyncExternalStore(subscribeReduced, () => matchMedia(REDUCED_QUERY).matches);

/** 3D 묶음을 불러오지 못하거나 장면에서 오류가 나면 2D 대체 화면으로 */
class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("3D 장면을 띄우지 못해 2D 대체 화면으로 바꿉니다:", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// 좁은 화면(휴대폰)에서는 3D 묶음(three.js)을 무대가 화면 가까이 왔을 때 받는다. 설명이 길어 무대가 첫 화면 밖이라
// 첫 화면의 JS 실행(TBT)이 줄어든다(CH-106). 넓은 화면은 무대가 곧 보이므로 바로 받는다
const DEFER_QUERY = "(max-width: 820px)";
function useNearViewport(ref: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(() => !matchMedia(DEFER_QUERY).matches);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near, ref]);
  return near;
}

/** 본문의 "¶ n단계에서 막힌다"·비교표 칸을 눌렀을 때: 그 방어(term.defenses 번호, null이면 방어 없음)의 모드로 n단계(1부터)에 간다. n이 바뀔 때마다 한 번 */
export type PlayerJump = { defense: number | null; step: number; n: number };

/** active: 이 플레이어가 화면에 보이는 탭에 있는지(docs/11 3.4). 숨겨지면 재생 중이라도 일시정지해 보이지 않는 사이에 끝나 완독이 찍히지 않게 한다 */
export default function Player({ term, onComplete, jump, active = true }: { term: Term; onComplete?: () => void; jump?: PlayerJump; active?: boolean }) {
  const reducedMotion = useReducedMotionPref();
  const Scene = SCENES[term.scenario.playerType as keyof typeof SCENES] as (typeof SCENES)[keyof typeof SCENES] | undefined;
  const [use3d] = useState(() => Scene !== undefined && canUseWebGL());
  const playback = usePlayback(term, onComplete);
  const [freeView, setFreeView] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const near = useNearViewport(stageRef);
  const { state, dispatch } = playback;
  useEffect(() => {
    if (!jump) return;
    dispatch({ type: "setDefense", defense: jump.defense });
    dispatch({ type: "goTo", step: jump.step - 1 });
    stageRef.current?.focus({ preventScroll: true });
  }, [jump, dispatch]);
  useEffect(() => {
    if (!active) dispatch({ type: "pause" });
  }, [active, dispatch]);
  const view = useMemo(() => stepView(term, state.defense, state.step), [term, state.defense, state.step]);
  const onStepDone = useCallback(() => dispatch({ type: "stepDone" }), [dispatch]);

  const stage: StageProps = { term, state, view, reducedMotion, freeView, onStepDone, stageRef };
  const fallback = <StepList2D {...stage} />;

  return (
    <MotionConfig reducedMotion="user">
      <PlayerShell
        term={term}
        playback={playback}
        view={view}
        freeView={freeView}
        onFreeViewChange={use3d ? setFreeView : undefined}
        stageRef={stageRef}
        stageClassName={use3d ? "is-3d" : "is-2d"}
      >
        {use3d ? (
          <SceneBoundary fallback={fallback}>
            <Suspense fallback={<p className="stage-loading">3D 장면을 불러오는 중…</p>}>
              {Scene && near ? <Scene {...stage} /> : <p className="stage-loading">3D 장면을 불러오는 중…</p>}
            </Suspense>
          </SceneBoundary>
        ) : (
          fallback
        )}
      </PlayerShell>
    </MotionConfig>
  );
}
