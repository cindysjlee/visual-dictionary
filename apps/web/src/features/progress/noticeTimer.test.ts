// 완독 알림이 사라지는 규칙(noticeTimer.ts): 뜬 순간부터 6초, 취소 버튼에 포커스·마우스가 있으면 떠나는 순간까지. 시간은 가짜 타이머로 고정한다
// (E2E progress.e2e.ts는 알림이 나타났다 사라지는 상태만 기다리고, 정확한 시간은 여기서만 본다: CI가 느려도 흔들리지 않게)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTICE_MS, newHold, releaseNotice, startNotice } from "./noticeTimer.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("알림이 사라지는 시간", () => {
  it("6초(NOTICE_MS)다", () => {
    expect(NOTICE_MS).toBe(6000);
  });

  it("뜬 순간부터 6초 직전까지 남아 있고, 6초가 되면 사라진다", () => {
    const clear = vi.fn();
    startNotice(newHold(), clear);
    vi.advanceTimersByTime(NOTICE_MS - 1);
    expect(clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clear).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(clear).toHaveBeenCalledTimes(1); // 한 번만
  });

  it("돌려준 함수로 타이머를 취소하면(알림이 바뀌거나 화면을 떠남) 사라지지 않는다", () => {
    const clear = vi.fn();
    const stop = startNotice(newHold(), clear);
    vi.advanceTimersByTime(3000);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(clear).not.toHaveBeenCalled();
  });

  it("새 알림은 처음부터 6초를 센다(이전 알림의 시간을 이어받지 않는다)", () => {
    const clear = vi.fn();
    const hold = newHold();
    const stopFirst = startNotice(hold, clear);
    vi.advanceTimersByTime(5000);
    stopFirst(); // 알림이 새것으로 바뀜(효과 정리)
    startNotice(hold, clear);
    vi.advanceTimersByTime(5999);
    expect(clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe("취소 버튼에 포커스·마우스가 있는 동안", () => {
  it("포커스가 있으면 6초가 지나도 남아 있고, 포커스가 떠나는 순간에 사라진다", () => {
    const clear = vi.fn();
    const hold = newHold();
    startNotice(hold, clear);
    releaseNotice(hold, "focus", true, clear);
    vi.advanceTimersByTime(NOTICE_MS * 5);
    expect(clear).not.toHaveBeenCalled();
    expect(hold.expired).toBe(true);
    releaseNotice(hold, "focus", false, clear);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("마우스가 있어도 같다. 포커스와 마우스가 둘 다 떠나야 사라진다", () => {
    const clear = vi.fn();
    const hold = newHold();
    startNotice(hold, clear);
    releaseNotice(hold, "focus", true, clear);
    releaseNotice(hold, "hover", true, clear);
    vi.advanceTimersByTime(NOTICE_MS);
    releaseNotice(hold, "focus", false, clear);
    expect(clear).not.toHaveBeenCalled(); // 마우스가 아직 있다
    releaseNotice(hold, "hover", false, clear);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("6초가 지나기 전에 포커스가 떠나면 아무 일도 없고, 6초에 사라진다", () => {
    const clear = vi.fn();
    const hold = newHold();
    startNotice(hold, clear);
    releaseNotice(hold, "focus", true, clear);
    vi.advanceTimersByTime(2000);
    releaseNotice(hold, "focus", false, clear);
    expect(clear).not.toHaveBeenCalled(); // 아직 시간이 안 됐다
    vi.advanceTimersByTime(NOTICE_MS - 2000);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("새 알림이 뜨면 지난 알림의 '시간 지남' 표시는 지워진다", () => {
    const clear = vi.fn();
    const hold = newHold();
    startNotice(hold, clear);
    releaseNotice(hold, "hover", true, clear);
    vi.advanceTimersByTime(NOTICE_MS);
    expect(hold.expired).toBe(true);
    releaseNotice(hold, "hover", false, clear);
    expect(clear).toHaveBeenCalledTimes(1);
    startNotice(hold, clear); // 새 알림
    expect(hold.expired).toBe(false);
  });
});
