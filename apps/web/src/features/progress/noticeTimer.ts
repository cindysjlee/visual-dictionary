// 완독 알림(플레이어 아래 role=status)이 사라지는 규칙. React 밖의 순수 로직이라 단위 테스트(noticeTimer.test.ts, 가짜 타이머)가 시간을 고정한다.
// 규칙: 알림이 뜬 순간부터 NOTICE_MS 뒤 사라진다. 그때 취소 버튼에 키보드 포커스나 마우스가 있으면 사라지지 않고 두고, 포커스·마우스가 모두 떠나는 순간에 사라진다.
/** 알림이 떠 있는 시간(ms) */
export const NOTICE_MS = 6000;

export type NoticeHold = { focus: boolean; hover: boolean; expired: boolean };
export const newHold = (): NoticeHold => ({ focus: false, hover: false, expired: false });

/** 알림이 떴다: NOTICE_MS 뒤 사라지게 한다. 돌려주는 함수는 타이머를 취소한다(알림이 바뀌거나 화면을 떠날 때) */
export function startNotice(hold: NoticeHold, clear: () => void, ms = NOTICE_MS): () => void {
  hold.expired = false;
  const timer = setTimeout(() => {
    if (hold.focus || hold.hover) hold.expired = true; // 떠나는 순간에 사라진다(releaseNotice)
    else clear();
  }, ms);
  return () => clearTimeout(timer);
}

/** 취소 버튼 영역에 포커스·마우스가 들어왔거나(on) 떠났다. 시간이 이미 지났고 둘 다 떠났으면 지금 사라진다 */
export function releaseNotice(hold: NoticeHold, part: "focus" | "hover", on: boolean, clear: () => void) {
  hold[part] = on;
  if (!on && hold.expired && !hold.focus && !hold.hover) clear();
}
