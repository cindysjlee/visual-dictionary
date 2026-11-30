// 학습 기록 API의 경계. 배포 빌드는 /api/*(http.ts), 테스트·개발 빌드는 가짜 구현(fake.ts, 배포 묶음에 없음: check:bundle)

export type ReadSource = "completed" | "manual";
export type ProgressRecord = { termId: string; read: boolean; source: ReadSource; updatedAt: string };
/** 최근 본 용어(7단계, 서버가 최신순 10개, 30일 보존) */
export type ViewRecord = { termId: string; viewedAt: string };

/** 퀴즈 답 하나(docs/11 5.3): 문제 ID·그때의 개정 번호·고른 보기 ID(순번 아님)·정답 여부(브라우저가 채점) */
export type QuizAnswer = { q: string; rev: number; choice: string; correct: boolean };
/** 퀴즈 기록(용어마다 하나, 다시 제출하면 덮어씀). score·total·submittedAt은 서버가 정한다 */
export type QuizRecord = { termId: string; version: string; score: number; total: number; submittedAt: string; answers: QuizAnswer[] };
/** PUT /api/quiz/{termId} 요청 본문. 이 밖의 필드(userId·score 등)는 서버가 400으로 거부한다 */
export type QuizSubmission = { version: string; answers: QuizAnswer[] };
/** 노트가 있다는 표시만(본문은 노트 탭을 열 때 받는다). 빈 노트는 표시가 없다 */
export type NoteMark = { termId: string; updatedAt: string };
/** 서버의 노트 하나(GET /api/notes/{termId}, 409의 서버 쪽 노트). rev는 저장할 때마다 1씩 늘어난다 */
export type NoteDoc = { text: string; rev: number; updatedAt: string };
/** PUT /api/notes/{termId} 응답(본문은 돌려주지 않는다) */
export type NoteSaved = { rev: number; updatedAt: string; length: number };
/** GET /api/progress 응답. 옛 서버는 quizzes·notes가 없을 수 있어 빈 목록으로 본다 */
export type ProgressSnapshot = { records: ProgressRecord[]; quizzes: QuizRecord[]; notes: NoteMark[] };

export interface ProgressApi {
  list(): Promise<ProgressSnapshot>;
  /** 퀴즈 결과 저장(덮어씀). 응답은 서버가 정한 값이 든 기록 */
  putQuiz(termId: string, body: QuizSubmission): Promise<QuizRecord>;
  /** 내 노트 하나(없으면 null). 탈퇴한 계정은 Withdrawn */
  getNote(termId: string): Promise<NoteDoc | null>;
  /** 노트 저장: baseRev는 내가 마지막으로 받은 rev(새 노트는 0). 서버의 지금 rev와 다르면 Conflict(error.conflict에 서버의 노트) */
  putNote(termId: string, text: string, baseRev: number): Promise<NoteSaved>;
  put(termId: string, read: boolean, source: ReadSource): Promise<void>;
  /** 회원 탈퇴(계정과 기록 삭제, FR-AUTH-06) */
  withdraw(): Promise<void>;
  listRecent(): Promise<ViewRecord[]>;
  /** 상세 페이지를 열었음(본 시각은 서버가 정한다) */
  recordView(termId: string): Promise<void>;
}

/** 기록 API 오류. name: NotSignedIn(토큰 없음), Withdrawn(탈퇴한 계정, 403), RateLimited(429 요청 제한), Conflict(노트 409), ProgressFailed(그 밖) */
export class ProgressError extends Error {
  /** ReauthRequired: 탈퇴 API가 거부함(재확인한 지 5분이 지남) */
  override readonly name: "NotSignedIn" | "Withdrawn" | "ReauthRequired" | "RateLimited" | "Conflict" | "ProgressFailed";
  readonly status: number;
  /** Conflict일 때 서버의 지금 노트(서버에 노트가 없으면 null) */
  readonly conflict: NoteDoc | null;
  constructor(name: ProgressError["name"], status = 0, conflict: NoteDoc | null = null) {
    super(name); // 메시지는 이름뿐이다: 노트 본문이 오류 메시지·로그로 새지 않게
    this.name = name;
    this.status = status;
    this.conflict = conflict;
  }
}

let impl: Promise<ProgressApi> | undefined;
export function progressApi(): Promise<ProgressApi> {
  // MODE를 이 파일에서 직접 비교한다: 다른 파일의 상수(FAKE_AUTH)로 나누면 번들러가 가짜 청크를 배포 묶음에 만든다(check:bundle이 잡음)
  impl ??=
    import.meta.env.MODE !== "production" ? import("./fake.ts").then((m) => m.fakeProgressApi) : import("./http.ts").then((m) => m.httpProgressApi);
  return impl;
}
