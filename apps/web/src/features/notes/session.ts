// 노트 자동 저장 상태 기계(docs/11 4절). React와 따로 두어 타이밍·재시도·충돌을 단위 테스트로 고정한다(session.test.ts).
// 규칙: 입력을 멈추고 SAVE_DELAY_MS 뒤 한 번 저장(blur·다른 탭은 flush로 바로). 요청은 한 번에 하나, 끝난 뒤 바뀐 글이 있으면 마지막 값만 다시 보낸다.
// 429·네트워크 오류는 RETRY_DELAYS_MS 간격(점점 늘어남)으로 자동 재시도하고, 다 쓰면 failed(수동 [다시 저장]). 다른 실패는 바로 failed.
// 409(다른 창이 먼저 저장)는 내 글을 지우지 않고 conflict로 멈춘다: takeServer(서버 것으로 바꾸기) 또는 overwrite(내 것으로 덮어쓰기, 서버의 지금 rev로 다시 저장).
// 노트 본문은 화면 상태로만 다룬다: 로그·콘솔·URL·저장소·오류 메시지에 쓰지 않는다
import { ProgressError, type NoteDoc, type NoteSaved } from "../progress/api.ts";
import { checkNote, type NoteProblem } from "./rules.ts";

/** 입력을 멈춘 뒤 저장까지 기다리는 시간 */
export const SAVE_DELAY_MS = 1500;
/** 429·네트워크 오류 뒤 자동 재시도 간격. 길이가 재시도 횟수 상한(3번, 합 35초)이다 */
export const RETRY_DELAYS_MS = [5000, 10_000, 20_000] as const;

/**
 * saved 서버와 같음 · dirty 저장 전(입력 중, 멈추면 저장) · saving 보내는 중 · retrying 백오프 대기 · failed 저장하지 못함(수동 재시도)
 * conflict 다른 창이 먼저 저장 · signin 로그인 만료 · withdrawn 탈퇴 · invalid 저장할 수 없는 글(상한 초과 등)
 */
export type NoteStatus = "saved" | "dirty" | "saving" | "retrying" | "failed" | "conflict" | "signin" | "withdrawn" | "invalid";

export type NoteSnapshot = {
  text: string;
  status: NoteStatus;
  /** status가 invalid일 때 이유 */
  problem: NoteProblem | null;
  /** status가 conflict일 때 서버의 지금 노트(서버에 노트가 없으면 null) */
  server: NoteDoc | null;
  /** 서버에 아직 반영되지 않은 글이 있음(떠나기 전 확인 대상) */
  unsaved: boolean;
};

export type PutNote = (termId: string, text: string, baseRev: number) => Promise<NoteSaved>;

export class NoteSession {
  private text: string;
  private savedText: string;
  private rev: number;
  private status: NoteStatus = "saved";
  private problem: NoteProblem | null = null;
  private server: NoteDoc | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inflight = false;
  private attempt = 0;
  private readonly listeners = new Set<() => void>();
  private snap: NoteSnapshot;
  private readonly put: PutNote;
  private readonly termId: string;
  private readonly onSaved: ((nonEmpty: boolean, updatedAt: string) => void) | undefined;

  /** onSaved: 저장에 성공했을 때(노트 있음 표시를 맞추는 데 쓴다) */
  constructor(put: PutNote, termId: string, initial: NoteDoc | null, onSaved?: (nonEmpty: boolean, updatedAt: string) => void) {
    this.put = put;
    this.termId = termId;
    this.onSaved = onSaved;
    this.text = this.savedText = initial?.text ?? "";
    this.rev = initial?.rev ?? 0;
    this.snap = this.build();
  }

  readonly subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  readonly getSnapshot = () => this.snap;

  private build(): NoteSnapshot {
    return { text: this.text, status: this.status, problem: this.problem, server: this.server, unsaved: this.status !== "saved" };
  }
  private emit() {
    this.snap = this.build();
    for (const l of this.listeners) l();
  }
  private stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
  /** 자동 저장을 하지 않는 상태(사용자가 고르거나 로그인해야 풀린다). 글은 계속 받는다 */
  private held() {
    return this.status === "conflict" || this.status === "signin" || this.status === "withdrawn";
  }

  /** 글이 바뀜(입력). 저장 요청은 여기서 보내지 않고, 멈춘 뒤 한 번 보낸다 */
  edit(text: string) {
    this.text = text;
    if (this.held()) return this.emit();
    const problem = checkNote(text);
    if (problem) {
      this.stop();
      this.status = "invalid";
      this.problem = problem;
      return this.emit();
    }
    this.problem = null;
    if (this.inflight) {
      // 보내는 중: 끝나면 마지막 값이 다시 간다
      this.status = "saving";
      return this.emit();
    }
    if (this.status === "retrying") return this.emit(); // 백오프 중: 기다리는 동안 입력해도 요청을 앞당기지 않고, 때가 되면 그때의 마지막 값을 보낸다
    this.stop();
    this.attempt = 0;
    if (text === this.savedText) this.status = "saved";
    else {
      this.status = "dirty";
      this.timer = setTimeout(() => void this.run(), SAVE_DELAY_MS);
    }
    this.emit();
  }

  /** 입력 칸을 떠남·다른 탭으로 바꿈·쪽을 나감: 기다리지 않고 지금 저장(저장 전 글이 있을 때만) */
  flush() {
    if (this.status === "dirty") void this.run();
  }

  /** [다시 저장]: 실패·백오프 대기·로그인 만료 뒤 사용자가 누름 */
  retryNow() {
    if (this.status !== "failed" && this.status !== "retrying" && this.status !== "signin") return;
    this.attempt = 0;
    this.status = "dirty";
    void this.run();
  }

  /** 충돌: 다른 창의 내용으로 바꾼다(내 글은 버려진다. 사용자가 고른 경우만) */
  takeServer() {
    if (this.status !== "conflict") return;
    const s = this.server;
    this.text = this.savedText = s?.text ?? "";
    this.rev = s?.rev ?? 0;
    this.server = null;
    this.attempt = 0;
    this.status = "saved";
    this.emit();
    if (s) this.onSaved?.(s.text !== "", s.updatedAt);
  }

  /** 충돌: 내 글로 덮어쓴다. 서버의 지금 rev를 baseRev로 해서 다시 저장한다(그 사이 또 바뀌면 다시 충돌) */
  overwrite() {
    if (this.status !== "conflict") return;
    this.rev = this.server?.rev ?? 0;
    this.server = null;
    this.attempt = 0;
    this.status = "dirty";
    void this.run(true);
  }

  private async run(force = false) {
    this.stop();
    if (this.inflight || this.held()) return;
    const text = this.text;
    const problem = checkNote(text);
    if (problem) {
      this.status = "invalid";
      this.problem = problem;
      return this.emit();
    }
    if (!force && text === this.savedText) {
      this.status = "saved";
      return this.emit();
    }
    this.inflight = true;
    this.status = "saving";
    this.emit();
    try {
      const saved = await this.put(this.termId, text, this.rev);
      this.inflight = false;
      this.rev = saved.rev;
      this.savedText = text;
      this.attempt = 0;
      this.onSaved?.(text !== "", saved.updatedAt);
      if (this.text === this.savedText) this.status = "saved";
      else if (checkNote(this.text)) {
        this.status = "invalid";
        this.problem = checkNote(this.text);
      } else {
        this.status = "dirty"; // 보내는 동안 바뀐 글: 마지막 값만 한 번 더
        this.timer = setTimeout(() => void this.run(), SAVE_DELAY_MS);
      }
      this.emit();
    } catch (e) {
      this.inflight = false;
      this.failed(e);
    }
  }

  private failed(e: unknown) {
    const name = e instanceof ProgressError ? e.name : "ProgressFailed";
    if (name === "Conflict") {
      this.status = "conflict";
      this.server = e instanceof ProgressError ? e.conflict : null;
    } else if (name === "NotSignedIn") this.status = "signin";
    else if (name === "Withdrawn") this.status = "withdrawn";
    else if (name === "RateLimited" || (e instanceof ProgressError && e.status === 0)) {
      const delay = RETRY_DELAYS_MS[this.attempt];
      if (delay === undefined) this.status = "failed";
      else {
        this.attempt++;
        this.status = "retrying";
        this.timer = setTimeout(() => void this.run(), delay);
      }
    } else this.status = "failed";
    this.emit();
  }
}
