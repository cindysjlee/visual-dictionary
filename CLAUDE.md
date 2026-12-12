모든 답변·보고·계획은 한국어로 작성한다(코드·명령어·고유명사 제외).

# 보안·CS 개념 시각화 사전

XSS, CSRF 같은 보안 공격과 콜 스택, 데드락 같은 CS 개념을 단계별 애니메이션으로 보여주는 학습용 웹서비스.
공격이 어떻게 진행되는지, 방어 모드에서는 어느 단계에서 막히는지를 보여주는 것이 핵심 가치다.
로그인 없이 모든 용어를 볼 수 있고, 로그인하면 읽은 용어와 진행률이 저장된다.

자세한 설계는 `docs/`에 있다. 작업 전에 관련 문서를 먼저 읽을 것.

| 문서 | 내용 |
| --- | --- |
| `docs/01-requirements.md` | 기능·비기능 요구사항, 제약사항 (FR-*, NFR-*, DC-* ID) |
| `docs/02-domain-model.md` | 도메인 클래스와 관계 |
| `docs/03-architecture.md` | 서브시스템, 계층 구조, 기술 스택, AWS 배치, 구현 단계 |
| `docs/04-content-format.md` | 용어 JSON 형식과 검증 규칙 (**콘텐츠 작업 전 필독**) |
| `docs/05-ui-design.md` | 화면 구조(IA), 디자인 컨셉, 색·글꼴 |
| `docs/06-3d-player.md` | 3D 플레이어 설계: 공간·카메라·효과 어휘·대체 화면 (**플레이어 작업 전 필독**) |
| `docs/07-change-log.md` | 변경 이력(CH-*, 과정 규칙 PR-*) |
| `docs/08-defect-log.md` | 결함 기록(DF-*) |
| `docs/09-traceability.md` | 요구사항 추적 매트릭스(요구사항→설계→코드→테스트) |
| `docs/10-test-report.md` | 테스트 계획·결과 보고서 |
| `docs/11-quiz.md` | 용어 쪽 탭·퀴즈·노트 설계: 탭 구조, 문제 형식·검수, API·저장, 위협 모델, 배포·비용, 화면 상태, 테스트, 구현 작업 목록(T → Q1~Q7 → N) |
| `docs/13-backup-recovery.md` | 백업·복구: 데이터별 보호 수단, 학습 기록 PITR 35일, 시나리오별 복구 절차, 복구 연습, 한계 (CH-105) |
| `docs/12-operations-monitoring.md` | 운영 감시: 경보·SNS·대시보드·저장 쿼리, 15분 GitHub 점검, 시나리오 표, 못 잡는 것, 운영자 할 일, 비용 (CH-99) |
| `docs/examples/*.json` | CSRF(흐름형), 콜 스택(스택형), 데드락(점유형) 예시 데이터 |

## 반드시 지킬 설계 원칙

1. **용어 = JSON 파일 하나.** 용어별로 애니메이션 코드를 따로 작성하지 않는다. 새 용어는 `content/terms/<id>.json`만 추가해서 재생되어야 한다 (DC-03).
2. **플레이어는 유형별 3개.** `flow`(메시지 흐름형), `stack`(스택형), `lock`(자원 점유형). 플레이어가 시나리오 JSON을 읽어 화면을 그린다. 기존 3개로 표현할 수 없는 개념이 나올 때만 플레이어를 추가한다.
3. **스키마는 하나만.** 용어 JSON의 Zod 스키마를 한 곳에 두고, 빌드 검증기와 프론트엔드 타입이 같은 스키마를 공유한다. 형식이 틀린 데이터는 빌드를 실패시킨다 (FR-CNT-02).
4. **콘텐츠는 정적 파일.** 빌드할 때 `/content/index.json`(목록·검색용)과 `/content/terms/<id>.json`(상세용)을 만들어 S3/CloudFront로 제공한다. 탐색·상세·애니메이션은 백엔드 없이 동작해야 한다 (NFR-02).
5. **백엔드는 인증과 학습 기록에만.** Cognito(인증), API Gateway + Lambda(account, progress, activity), DynamoDB. 진행률은 저장하지 않고 브라우저에서 `index.json`과 학습 기록으로 계산한다.
6. **API는 토큰의 사용자 ID로만 대상을 정한다.** 요청 본문이나 경로의 userId를 믿지 않는다 (NFR-01).
7. **용어 ID는 한 번 배포하면 바꾸지 않는다.** 학습 기록의 키이기 때문이다 (FR-CNT-05).
8. **단계 진행은 순수 PlaybackEngine이 정한다.** 3D 장면은 three.js + React Three Fiber로 그리고, 단계 안의 움직임(날아가기·카메라 이동·뒤집기)은 `useFrame` 기반 타임라인으로 만든다. 버튼·탭·자막 같은 일반 UI의 움직임은 Framer Motion(`motion/react`)을 쓴다. CSS 애니메이션은 장식 효과에만 쓴다. 3D 장면도 용어별 코드를 쓰지 않고, 용어 JSON의 행위자 종류(kind)·구역(zone)·효과(effects)를 읽어 만든다 (DC-01, DC-03, `docs/06`).
9. **동작 줄이기(`prefers-reduced-motion`)를 존중**하고, 자막만 읽어도 개념이 이해되게 쓴다. 재생 컨트롤은 키보드로 조작 가능해야 한다 (NFR-03).
10. **디자인 토큰은 한 곳에서만 관리한다.** 현재 디자인은 `docs/05-ui-design.md`의 "사전 지면"(라이트 = 낮의 종이 / 다크 = 밤 사전, 토큰 파일 `apps/web/src/styles/tokens.css`의 `--la-*`, 스타일 `styles/dictionary.css`, 공통 부품 `features/dictionary/`)이고, 이것도 출발점일 뿐이며 더 나은 디자인이 있으면 바꿔도 된다. 단, 화면마다 따로 색·글꼴을 정하지 않는다. 바꿀 때는 먼저 사용자에게 제안하고, 승인되면 `docs/05`와 코드의 토큰 파일을 함께 고쳐 전체 화면에 한 번에 적용한다. 공격(위험)과 방어(차단)는 색만이 아니라 명도로도 구분되게 유지한다 (빨강·초록 조합 금지).
11. **위 구조는 의도한 설계다.** Zod 스키마 공유, 플레이어 3종 분리, 콘텐츠 빌드 파이프라인을 "불필요한 추상화"로 보고 합치거나 없애지 않는다. 코드 최소화 지침(ponytail, karpathy)은 이 구조 안에서 적용한다.
12. **용어 옆 그림(`figures`)은 직접 그린 SVG만 쓴다.** 외부 이미지·사진·교재나 슬라이드 그림은 쓰지 않는다(저작권, CSP). 파일은 `content/figures/<id>.svg`이고, 색은 속성이 아니라 클래스 `k-*`로만 칠해 사이트 색 토큰(`--la-*`)을 따르게 하며, 그림은 설명 글을 읽지 않아도 이해되게 사물 이름·짧은 설명을 그림 안에 직접 쓴다(글자 수 제한은 `checkFigureSvg`, 20자). 그림 코드와 SVG는 용어 쪽(지연 로드)에만 두고 홈 번들(기준 120KB)에 넣지 않는다(`npm run verify`의 번들 검사). 형식과 검증은 `docs/04` "용어 옆 그림", 배치와 색은 `docs/05`.

## 기술 스택

- 전부 TypeScript
- Frontend: React 19, Vite 8, React Router 8 (data mode), three.js + React Three Fiber 9 + drei 10(3D 플레이어, 상세 페이지에서만 동적 import), Framer Motion(`motion` 패키지, 일반 UI), Zod 4, TypeScript 6, Amplify Auth(Cognito, 동적 import), 학습 기록은 작은 store(`useSyncExternalStore`, TanStack Query 대신), Vitest
- Backend: Node.js 22 on AWS Lambda, API Gateway HTTP API(JWT 인가), EventBridge + SQS DLQ(회원 탈퇴 이벤트)
- Database: DynamoDB (`LearningRecord`: PK userId, SK termId / `RecentView`: 같은 키 + TTL)
- Infra: AWS CDK(TypeScript, 1단계부터), GitHub Actions. 배포는 `npm run deploy` (빌드 → `cdk deploy --profile vd`)
- AWS 접속: 프로필 `vd`(`aws login` 임시 자격 증명). 만료되면 직접 해결하지 말고 사용자에게 `aws login --profile vd`를 요청한다. 계정 ID·사용자 이름·자격 증명은 어떤 파일에도 적지 않는다
- AWS 리전: **서울 `ap-northeast-2`**. 단, CloudFront용 ACM 인증서만 `us-east-1`

## 권장 폴더 구조

```
apps/web/                 React 앱
  src/players/            PlaybackEngine(순수 로직), PlayerShell(컨트롤·자막), 2D 대체 화면
  src/players/three/      3D 장면: 공통(배치·결과 상태·타임라인·카메라·가림) + FlowScene / StackScene / LockScene
  src/features/           explore(목록·검색), term(상세), auth, progress
packages/content-schema/  Zod 스키마와 타입 (web, scripts가 함께 사용)
content/terms/            용어 JSON 원본
scripts/                  validate-content, build-index
services/api/             Lambda 핸들러 (account, progress, activity) — 5단계부터
infra/                    CDK 스택 — 1단계: S3+CloudFront(WebStack), 5단계부터 Cognito·API 추가
docs/                     설계 문서
```

## 구현 단계 (순서대로 진행)

| 단계 | 범위 | 완료 기준 |
| --- | --- | --- |
| 1 | 프로젝트 생성, 화면 틀, 콘텐츠 스키마·검증기·인덱스 생성, CSRF 데이터 1개, S3+CloudFront 첫 배포 | 배포 주소에 화면이 뜨고, 형식이 틀린 JSON은 빌드에서 거부된다 |
| 2 | PlaybackEngine, 장면 스키마, 3D FlowPlayer, 재생 컨트롤·자막, 방어 모드, 2D 대체 화면 | CSRF가 3D로 끝까지 재생되고, 방어 모드에서 5단계에서 차단된다 |
| 3 | 목록, 카테고리 필터, 검색 + 보안 용어 4개 추가 | 플레이어 코드 수정 없이 데이터만 추가해 새 용어가 재생된다 |
| 4 | 3D StackPlayer, LockPlayer(스택형·점유형 효과 어휘) + CS 용어 3개 | 초기 용어 8개 모두 재생. 비회원 기능 완성 |
| 5 | Cognito, 회원가입·이메일 인증·로그인·비밀번호 재설정 | 가입~로그인, 새로고침 후에도 로그인 유지 |
| 6 | Progress API, 읽음 기록·진행률·읽음 필터, Account API(탈퇴 시 기록 삭제) | 다른 브라우저에서도 같은 진행률, 탈퇴 후 기록 없음 |
| 7 | 선택 기능: 최근 본 용어, 관련 용어, ~~재생 속도~~(완료, 0.75~2×), 자동 배포 | 요구사항의 "선택" 항목 |

**현재 단계: 8단계 완료(구글 로그인: Essentials·로그인 도메인·인가 코드+PKCE, 같은 이메일은 별도 계정, 탈퇴 재인증 서버 강제(auth_time 5분), /privacy, 사람 확인 체크리스트 1~6 통과).** 단계를 끝내면 이 줄을 갱신할 것.
8단계 결과: Auth 스택(Essentials, 로그인 도메인 `visual-dictionary-auth`, 구글 IdP는 Secrets Manager `visual-dictionary/google-oauth` dynamic reference, OAuth 코드 흐름만), CSP `connect-src`에 로그인 도메인, `/auth/callback`·`/privacy`·푸터, AccountFn `reauthFresh()`, E2E `@google`, smoke:progress 오래된 토큰 거부(약 5분). 구글 관련 코드·설정을 바꾸면 docs/03 2.4의 사람 확인 체크리스트를 실제 구글 계정으로 다시 한다.
8단계 뒤 결과: 고아 기록 정리(OrphanSweepFn, 매일 03:00 서울)와 구글 토큰 범위 축소는 배포됨. 11-24 읽기 전용 조회로 확인: 일정 ENABLED(그룹 `visual-dictionary`, `cron(0 3 * * ? *)` Asia/Seoul), OAuth 범위 email·openid·profile, `check:aws` 67건 통과, 03:00 정기 실행 11-22~24 `done`(자세히는 docs/03 2.5 "배포 상태").
6단계 결과: 스택 `VisualDictionaryApi`(HTTP API JWT·초당 10/버스트 20, Lambda progress·account·cleanup, `LearningRecord` 삭제 보호·RETAIN, 정리 큐·DLQ·알람), CloudFront `/api/*`와 SPA 라우팅 함수(대체 응답 없음, 없는 파일 404), `services/api/`, `features/progress/`, `/me`, E2E `@progress`, `npm run smoke:progress`. 탈퇴 순서·실패 표·요청 제한·로그는 docs/03 2.5.
7단계 결과: `RecentView` 테이블·ActivityFn(`/api/activity`), 홈 최근 3개·/me 10개, 관련 용어(SQL 인젝션↔XSS, SSRF↔CSRF), 스택 `VisualDictionaryCi`(GitHub OIDC 역할, `-c githubRepo=…`일 때만), `.github/workflows/deploy.yml`(지금은 수동 실행만), `scripts/ci-gate.ts`, check:aws에 CI 역할 검사(로컬에서만). 자세한 것은 docs/03 2.5·2.6.
남은 일(마감까지, 2026-11-25 기준 순서):
- **탭·퀴즈·노트**(새 기능): 요구사항(FR-DTL-06, FR-QZ-01~11, FR-NT-01~08, docs/01)과 설계(`docs/11-quiz.md`, CH-76·CH-77)는 끝났다(2026-11-29). 구현은 `docs/11-quiz.md` 15절 순서 T(탭 구조) → Q1~Q7(퀴즈) → N(노트 화면, 시간이 남으면). T(탭 구조)는 끝났다(CH-78, 운영은 탭이 하나라 탭 줄 없음, 개발·테스트 빌드에서만 퀴즈·노트 자리 표시). Q1(퀴즈 데이터 형식·검증기·빌드 산출물·CSRF 견본 3문제 draft)도 끝났다(CH-80). Q4(퀴즈 화면 + 가짜 API, 내 단어장 점수, CH-81·82)·Q5(/privacy, CH-83)·탭 깜빡임 수정(CH-84)·Q2 첫 묶음 작성과 **공개 전환**(5개 용어 10문제 published, 장부 기록, csrf 문 3은 draft, CH-85·86·88)·개인정보 날짜 한 곳 관리(`privacyDates.ts`, CH-89)·**Q3 서버(코드·테스트·인프라 코드 완료, CH-87, 배포 안 함)**가 끝났다. 나머지 15개 용어 문제는 작성·검수·공개 전환까지 끝났다(2026-11-30, CH-91~94: 공개 용어 20개 모두 퀴즈 탭, 공개 문제 44개·장부 44개 active, 남은 draft는 csrf 문 3과 priority-inversion뿐, push·CI·`smoke:prod` 대기). 남은 것: Q6 배포는 끝났다(API 퀴즈·노트 경로 2026-11-30 배포, 퀴즈 공개 20개 용어 CI 배포·smoke:prod·check:aws 통과). **N(노트 화면)은 2026-11-30 구현했다(CH-95, 로컬 커밋, push 대기)**: `features/notes/`(`NotePanel`·`session` 자동 저장·백오프·충돌·`rules`), 가짜·실제 API의 `getNote`·`putNote`, 노트 있음 점·내 단어장 링크, 공개 스위치 `NOTES_ENABLED = true`(`notesEnabled()` 한 곳, 테스트 빌드의 `__noNotes`로 끔), 개인정보 날짜를 `PRIVACY_QUIZ_DATE`·`PRIVACY_NOTE_DATE`로 나눔(노트 배포일이 바뀌면 `PRIVACY_NOTE_DATE`만 고친다). push 뒤 CI·`smoke:prod`·`check:aws`를 돌리고, 운영 로그인 계정으로 사람이 노트 저장·충돌·`/me` 링크·`/privacy`를 본다(API는 안 바뀌어 `smoke:auth`·`smoke:progress`는 필요 없다). 모든 용어에 노트 탭이 있고(퀴즈 문제가 없는 용어는 설명·노트), 빈 퀴즈 탭은 나가지 않는다.
- **OG 이미지**: 2026-12-01 끝났다(CH-96): 직접 그린 `og-image.png`(원본 `docs/design/og-image.svg`, 생성 `scripts/build-share.ts`)·og/twitter 메타·`manifest.json`·앱 아이콘. 한계: 정적 호스팅이라 모든 주소가 같은 미리보기(사이트 소개)다(docs/05). 배포 주소가 바뀌면 `index.html`의 `og:image` 절대 주소를 고친다.
- **전체 회귀·보안 점검**: 2026-12-01 동결 점검을 했다(CH-96: axe 전 화면 위반 0, Lighthouse 모바일 홈 66·색인 70·3D 용어 55·퀴즈 65, `npm audit --omit=dev` 0건, `dist`·CSP·이력 비밀 검사 이상 없음, verify 612·E2E 642·drafts 653). push 뒤 `smoke:prod`·`check:aws`는 다시 돌린다. **제출 전 가다듬기**(12-12 사용자: 기능 동결은 필요 없음): 보완 기능은 사용자와 정한 것만 넣는다.
- **기능 동결**: 마감 4~5일 전. 그 뒤에는 버그 수정·문서·발표 준비만 한다. **동결 예외 두 가지를 12-02에 처리했다(CH-97, 로컬 커밋, push 대기): 모바일 헤더(한 줄 유지, 좁은 화면 로그인·로그아웃 아이콘)와 첫 화면 개선(입구 [CSRF부터 보기]·[학습 경로 보기], 좁은 화면 정리, 完 도장 설명을 뒤로, 로그인 전 표지 제거, "3D" 문구 정리와 공유 미리보기 문구 일치)**. 그 밖의 기능·용어 추가는 하지 않는다.
- **운영 감시 체계**(CH-99, 12-05): **배포 완료(12-05, API 스택, 경보 20개·SNS 주제·대시보드·저장 쿼리 3개), 이메일 구독 확인, 알림 경로 시험 완료**(`docs/12` 11절). 로컬 커밋만 있고 **push 전이다**. 남은 일: push 뒤 CI를 끝까지 보고 `monitor` 워크플로를 한 번 수동 실행해 통과 확인. 사람이 할 일: AWS Budgets 월 예산·GitHub 알림 설정·예전 BucketDeployment 로그 그룹 보존 기간(`docs/12` 11절). `OrphanSweepNotRun`은 처음 26시간은 INSUFFICIENT_DATA일 수 있다. 경보 경로 시험(`set-alarm-state`)은 분기마다, 실행 전에 먼저 묻는다.
- **선수 관계 검사·문서 최신화·운영 안정성(12-12~13, CH-107·108, push·CI 48988140574·smoke:prod 140·check:aws 61·smoke:auth 8·smoke:progress 72 통과)**: 경로 순서와 선수 용어가 반대면 빌드 오류(데드락 선수 → 경쟁 상태), 선수 줄 E2E, docs/09 요구사항 75개 모두 완료·docs/10 최종 수치, 첫 PITR 복구 연습(약 3분 45초, docs/13 4절, 다음은 분기마다), Dependabot 자동 보안 수정 PR 켬(병합은 사람). 전체 E2E 1317.
- **제출 전 기능 보완(12-12, CH-106, push·CI 배포·smoke:prod 140·smoke:auth 8·smoke:progress 72·check:aws 61 통과, 운영 Lighthouse 모바일 /terms/csrf 63 → 87~88·LCP 1.06초)**: 방어 모드 비교표(FR-DTL-07, `compareTable`·`DefenseCompare.tsx`), 휴대폰 3D 지연 로드·`content-visibility`·용어 JSON preload(로컬 Lighthouse 모바일 63 → 약 69), 비회원 기록 이전(FR-PRG-07, `guest.ts`·`GuestMigrate.tsx`, 새 API 없음), 개인정보처리방침에 백업 35일·로그인 전 완독 목록(`PRIVACY_STORAGE_DATE` = 2026년 12월 12일, 배포일이 바뀌면 이것만 고친다). verify 821·전체 E2E 1277 통과. 남은 사람 확인: 운영 계정으로 로그인 전 완독 → 로그인 → 옮기기.
- **약점 정리·안정성(12-12, CH-105, push·CI 배포·smoke:prod·smoke:auth 8·smoke:progress 72·check:aws 75 통과)**: 모든 용어에 그림(39+손그림 1), 선수 관계 `prerequisites`(docs/04, 22개 용어), 용어별 링크 미리보기(`scripts/build-term-share.ts`, CloudFront 함수 `spaRouterCode`, 이미지는 공통), 학습 기록 PITR 35일(docs/13, 복구 연습은 아직 안 함), 로그인 없으면 Amplify 생략, csrf 문 3 공개(공개 문제 102, draft 문제 없음). 남은 사람 일: 미리보기·선수 줄 육안 확인, Budgets·GitHub 알림, PITR 복구 연습. 모바일 용어 쪽 성능(Lighthouse 50~60점대)은 JS 실행이 병목이라 구조 변경 없이는 더 못 올림.
- **새 용어 10개 추가 공개 전환(12-12, CH-104, 로컬 커밋만, push 전)**: priority-inversion·system-call·toctou·starvation·integer-overflow·double-free·memory-leak·command-injection·cors·slowloris와 퀴즈 30문제 공개로 **공개 용어 40개, 공개 문제 101개**, draft 용어는 없다(csrf 문 3만 draft). verify 788·전체 E2E 1185 통과. push하면 CI가 Auth→Api→Web 순서로 배포한다(API의 TERM_IDS가 바뀌므로 API 먼저). CH-104의 새 용어 10개에도 직접 그린 그림(figures) 10개를 붙였다(scripts/figures/designs.ts, 총 32개).
- **새 용어 10개 공개 전환(12-06, CH-103, 로컬 커밋만, push 전)**: dns-resolution·dns-amplification·port-scan·path-traversal·jwt-forgery·password-hashing·buffer-overflow·use-after-free·mutex-semaphore·process-thread와 퀴즈 27문제를 공개해 **공개 용어는 30개, 공개 문제는 71개**다. 학습 경로 6개(DNS·입력 믿기와 유출·메모리 안전 신설), 기존 용어 11개 related 연결, 좁은 화면 이름표 E2E(`scene-narrow`), 서버 테스트(`published-terms.test.ts`). 검증: verify(단위 742, 홈 묶음 118.1KB), 전체 E2E 962 통과, `cdk diff --security-only` 0건, 변경 세트 API·웹 모두 Modify만(교체·삭제·IAM 없음). **push하면 CI가 Auth→Api→Web 순서로 배포한다(API 먼저).** push 뒤 할 일: CI를 끝까지 보고, `smoke:prod`·`check:aws`(CI 안에서 돎), 사용자에게 먼저 물어 `smoke:auth`·`smoke:progress`, 사람이 운영 계정으로 새 용어 완독·퀴즈·노트 저장 확인. 알려진 한계: 기존 공개 dns-spoofing·page-fault는 좁은 화면에서 일부 이름표가 숨는다(`scene-narrow`에서 제외, 고치지 않음). draft로 남은 것은 csrf 문 3과 priority-inversion뿐이다.
- 발표는 없다. 실제 휴대폰 확인·AWS 월 예산·GitHub 실패 알림은 하지 않기로 했다(12-13 사용자 결정, docs/12 11절).
- **운영 로그인(Cognito·구글) 후 /terms 확인**: 배포 뒤 사람이 실제 계정으로 로그인해 용어 색인·완독 표시를 본다(smoke:auth·smoke:progress는 실제 배포에서 돌리기 전에 사용자에게 먼저 묻는다).
- 우선순위 역전은 draft로 둔다(지금의 장면 어휘로는 개념이 거꾸로 읽혀 보류). 다시 공개하려면 새 어휘를 사용자와 먼저 상의한다.
- CI E2E는 `--project=main`만(GPU 없는 러너라 실제 속도 2개는 로컬 배포 전 전체 E2E에서만), 5개 shard 병렬(`scripts/e2e-shard.ts`, shard 수는 `deploy.yml`의 `matrix.shard` 한 곳, docs/03 2.6). shard 하나가 Playwright 전체 25분·job 35분을 넘으면 제한을 늘리지 말고 shard 수를 늘린다. 스크롤 위치 복원 테스트 1개는 개발 서버(초안 포함 실행)에서 건너뛴다(docs/10).
- 비회원 기록 이전(FR-PRG-07)은 선택.
- 디자인 2차(11-23): 랜딩·사이트 전체 "사전 지면", 표제어 한 쪽은 종이색 카드 + 차례, 색인은 괘선 지면, 3D는 종이 장면, 본문 표시 문법(==형광펜==·`코드`, docs/04), 로고 ¶ + "시각화 사전"(docs/05 "로고", `scripts/build-logo.ts`). 비교용 `?scene`·`?style`·`?font` 전환은 모두 지웠다.
- 용어 쪽(11-25): 설명은 모두 설명 틀(한 줄 정의·쉬운 비유·어떻게·왜, 각주 풀이 사전, docs/04). 완독은 애니메이션을 마지막 단계까지 순서대로 보면 자동으로 기록되고(건너뛰기 제외, 취소한 용어는 자동 재기록 없음, 기록은 기존 `read`·`source`만 씀) 제목 줄 오른쪽에 큰 完 도장이 찍힌다(docs/05). 용어 옆 그림(`figures`)은 13개(데드락·콜 스택·경쟁 상태·클릭재킹·SSL 스트리핑·ARP 스푸핑·TCP 핸드셰이크·SYN 플러딩·스택 오버플로·페이지 폴트·컨텍스트 스위칭·IDOR·세션 하이재킹, 생성기 `scripts/figures/`, docs/04).
- Cognito 관리형 로그인 화면 로고는 넣지 않았다(사용자 결정: 앱이 구글 화면으로 바로 보내 거의 안 보임). 넣으려면 auth-stack의 `CfnManagedLoginBranding`을 `useCognitoProvidedValues: false` + 로고·파비콘 자산으로 바꾸고, 보안 검토·변경 세트·승인·구글 사람 확인 체크리스트를 다시 한다.
- 콘텐츠 1차(11-21) 공개: 스택 오버플로(stack), 경쟁 상태(lock), SYN 플러드·SSL 스트리핑·IDOR·클릭재킹(flow). 용어 14개. 콘텐츠 2차(11-25) 공개: DNS 스푸핑·ARP 스푸핑·TLS 핸드셰이크·컨텍스트 스위칭·페이지 폴트(flow), 예외 전파(stack)로 **공개 용어는 20개**(네트워크 6, 운영체제 4, 런타임 3, 웹 보안 7. 12-06 새 용어 10개 공개로 30개, CH-103). 20개 모두 CI 45615789172(커밋 `19cd0bd`)에서 배포됐다(API의 `TERM_IDS`도 그때 바뀜, docs/03). 새 일반 어휘(칸 선반·여러 봉투·겹친 화면·옆 카메라, 스택 한도·고친 코드 판, 공유 값)는 docs/04·06.
- 배포에 IAM·보안 그룹 변경이 있으면 `npm run deploy`가 승인을 묻다가 터미널이 없으면 멈춘다. 그때는 아래 "작업 방식"의 배포 승인 규칙을 따른다.배포 주소: https://d1y3rvak3nd08u.cloudfront.net (`npm run deploy`, 스택 VisualDictionaryWeb). 6단계부터 SPA 라우팅은 CloudFront Function(확장자 없는 화면 주소만 index.html)이라 없는 `/assets/`·`/content/` 파일은 진짜 404이고, `/api/*`는 API Gateway로 간다(개발 서버 Vite는 여전히 없는 파일에 index.html을 주므로 상세 페이지는 404와 JSON 아님을 모두 "없는 용어"로 처리한다). CSP가 `'self'`만 허용하므로 인라인 스크립트·`<style>`·data: 글꼴을 쓰지 말 것(JS로 넣는 스타일, 즉 React `style` prop·Motion은 CSSOM이라 허용됨).

초기 용어 8개: XSS, CSRF, SQL 인젝션, 세션 하이재킹, SSRF (flow) / TCP 3-way 핸드셰이크 (flow) / 콜 스택 (stack) / 데드락 (lock)

## 작업 방식

- 사용자와는 한국어로 대화한다.
- **프롬프트에 나온 작업만 한다.** 요청에 없는 파일·코드·문서는 고치지 않는다. 고칠 만한 것을 발견하면 보고에 적고 사용자에게 묻는다.
- **push는 사용자가 "push"라고 할 때만 한다.** 커밋은 작업 단위마다 하되(커밋하지 말라는 지시가 있으면 하지 않는다), main push는 곧 CI 배포이므로 사용자의 "push" 없이 하지 않는다.
- **실제 배포(운영)를 대상으로 `smoke:auth`·`smoke:progress`를 돌리기 전에는 사용자에게 먼저 묻는다**(운영 Cognito에 테스트 사용자를 만들고 지운다). `smoke:prod`·`check:aws`(읽기 전용)는 묻지 않아도 된다.
- **PowerShell로 명령을 실행할 때:** 명령 연결은 `&&` 대신 `;`를 쓰고, 성공 여부는 바로 다음에 `$LASTEXITCODE`로 확인한다(예: `npm run verify; "exit: $LASTEXITCODE"`). 출력 필터(`| Select-String`, `| Select-Object -Last` 등)와 `2>&1`은 쓰지 않는다(진행 출력이 가려지고, 5.1에서는 네이티브 명령의 stderr가 오류로 바뀌어 종료 코드를 잘못 읽는다).
- 사용자 개발 환경은 **데스크톱 Windows 11** (Node 24, npm). 설치 명령은 Windows 기준(winget, npm)으로 안내한다. 패키지 관리자는 npm workspaces.
- Node로 바로 실행하는 스크립트(`scripts/`, 그리고 스크립트가 import하는 `packages/`)는 Node의 타입 지우기로 실행되므로 `enum`, `namespace`, 생성자 매개변수 속성처럼 JS로 바꿔야 하는 TS 문법을 쓰지 않는다. import 경로에는 `.ts` 확장자를 붙인다.
- AWS 설정을 안내할 때는 콘솔 경로(메뉴 → 탭 → 버튼)를 함께 적는다.
- 보안 설정을 제안할 때는 추가되는 AWS 비용(소규모 기준 실제 예상 비용)도 함께 적는다.
- 용어 JSON을 새로 쓸 때는 `docs/04-content-format.md`와 예시를 따르고, 개념이 맞는지 출처(OWASP 등)를 `references`에 남긴다. 사람이 검수하기 전에는 `status`를 `draft`로 둔다.
- 설계 원칙을 바꿔야 할 것 같으면 바로 바꾸지 말고 먼저 사용자에게 이유를 설명하고 확인받는다.
- 라이브러리 API(React, Motion, Zod, React Router, Amplify, AWS CDK)는 기억에 의존하지 말고 context7로 최신 문서를 확인한 뒤 쓴다.
- 화면이나 애니메이션을 만들었으면 chrome-devtools로 실제 페이지를 열어 재생·방어 모드·콘솔 오류를 확인하고 나서 완료라고 말한다.
- 주 대상은 PC다. 화면 확인과 E2E·axe는 데스크톱(1440×900)을 기본으로 한다(Playwright 설정에도 명시). 375px는 반응형이 깨지지 않는지(가로 스크롤·잘림·겹침)만 보는 보조 확인이다. 확인이 끝나면 chrome-devtools 화면 크기 흉내 설정을 반드시 기본값으로 되돌린다.
- draft 용어도 published로 바꾸기 전에 `npm run test:e2e:drafts`(E2E_INCLUDE_DRAFTS=1, draft가 든 개발 서버 대상)로 같은 E2E·axe를 돌린다.
- ponytail 모드는 `full` 이하로 쓴다. `ultra`는 요구사항으로 정한 기능까지 줄이려 하므로 쓰지 않는다.
- 한 단계를 끝내면 위 "현재 단계" 줄을 갱신하고, 다음 세션이 이어갈 수 있게 남은 일을 한두 줄로 적는다.
- 의미 있는 작업 단위가 끝나면 커밋한다.
- **배포 승인(`--require-approval never`)은 사용자 확인 없이 쓰지 않는다.** 배포가 IAM·보안 그룹 변경 승인 단계에서 멈추면, `cdk diff`의 보안 관련 변경(IAM 문장, 권한)을 사용자에게 보여 주고, 사용자가 "승인"이라고 답한 뒤에만 그 옵션으로 배포한다. "테스트가 통과하면 확인 없이 배포" 같은 지시도 이 승인을 대신하지 않는다.
- **리소스의 정체를 바꾸는 변경(이름·그룹·논리 ID·만든 뒤 못 바꾸는 속성)은 승인을 요청하기 전에 변경 세트로 교체 여부를 확인한다.** `cdk diff`가 제자리 수정(`[~]`)으로 보여도 실제로는 교체가 필요하거나 실패할 수 있다(8단계 뒤: Scheduler 일정의 그룹 변경을 제자리 수정으로 했다가 NotFound로 실패·롤백). `npm run changeset:prepare -- <스택> [이름]`(`scripts/changeset-prepare.ts`)으로 변경 세트만 만들어 `Action`·`Replacement` 표를 승인 요청에 적고, 쓰지 않은 변경 세트는 지운다(`delete-change-set`, 스택 리소스는 바뀌지 않는다).
  - **예외: `--require-approval never`는 이 스크립트로 변경 세트를 만드는 경우에 한해 확인 없이 쓸 수 있다**(스크립트 안에 `--method=prepare-change-set`과 함께 고정, 실행 옵션은 받지 않음. IAM 변경이 섞이면 prepare도 확인을 요구하기 때문). **`--require-approval never`를 명령에 직접 입력하는 것은 계속 금지**다.
  - 확인이 끝난 변경 세트의 실행(`cdk deploy <스택> --exclusively --method=execute-change-set --change-set-name <이름>`)은 사용자 "승인" 뒤에만 한다.
- **자동 배포(GitHub Actions, docs/03 2.6):** main push마다 워크플로가 돈다(7단계에 사용자 확인으로 켬). push 전에 그 커밋이 그대로 배포돼도 되는 상태인지 확인한다. **로컬 배포는 진행 중인 CI 실행이 없을 때만 하고, 배포한 커밋을 곧바로 push한다**(예전 커밋으로 도는 CI가 로컬 배포를 되돌리는 변경 세트를 만들 수 있다). 승인이 필요한 변경(보안 등)은 승인과 로컬 배포 전에는 push하지 않는다(IAM이 없는 변경은 CI 관문이 멈추지 않는다). **CI가 스택을 실제로 배포한 경우(배포 단계가 건너뜀이 아님), 사용자에게 먼저 묻고 승인되면 로컬에서 `npm run smoke:auth`와 `npm run smoke:progress`를 돌려 확인한다**(CI 역할에는 Cognito 관리자 권한이 없어 CI에서 못 돈다). CI가 보안 관문(권한 확장)이나 변경 관문(리소스 삭제·교체)에서 멈추면, 로컬에서 `cdk diff`의 해당 변경을 보여 주고 사용자 "승인"을 받은 뒤 로컬에서 배포한다. CI 역할(`VisualDictionaryCi`)은 `-c githubRepo=…`를 줄 때만 앱에 들어가며, 바꿀 때도 같은 승인 절차를 따른다. CI 역할 승인 체크리스트에는 "신뢰 정책 sub가 GitHub가 실제로 보내는 값과 같은지"를 넣는다(`gh api repos/<소유자>/<저장소>/actions/oidc/customization/sub`의 `sub_claim_prefix` + `:ref:refs/heads/main`과 합성 템플릿의 sub를 비교. 이 저장소는 변하지 않는 sub라 `소유자@ID/저장소@ID` 형태다). 워크플로의 외부 액션은 커밋 해시로 고정하고 `pull_request_target`은 쓰지 않는다.
- **운영 리소스의 데이터를 지우거나 바꾸는 명령은 매번 먼저 묻는다.** DynamoDB 항목 삭제·수정, Cognito 사용자 삭제·수정, S3 객체 삭제, SQS 메시지 삭제·다시 보내기 등이 해당한다. 예외는 smoke 스크립트가 자기가 만든 테스트 데이터(예약 도메인 테스트 사용자와 그 기록)를 지우는 경우뿐이다. 스크립트 밖에서 남은 테스트 데이터를 지우는 것도 먼저 묻는다. 확인용 조회(describe·get·list·query·scan)는 묻지 않아도 된다.
- **다른 리소스가 먼저 있어야 하는 속성은 CDK 속성 덮어쓰기(L1 `addPropertyOverride`)로 넣지 않는다.** 2026-11-30 API 배포가 스테이지 `RouteSettings`가 새 라우트보다 먼저 갱신되어 실패하고 롤백도 실패했다(`UPDATE_ROLLBACK_FAILED`, CH-90): 스테이지↔라우트 사이에 의존이 없었고, 변경 세트(Action·Replacement 표)와 템플릿 단위 테스트는 이런 순서 문제를 잡지 못한다. 그런 속성은 피하거나 의존을 명시한다. 복구: `continue-update-rollback --resources-to-skip <실패 리소스>`(사용자 승인 뒤).
- 커밋 전에는 최소 `npm run verify`(콘텐츠 검증·단위 테스트·빌드·홈 묶음 검사)가 통과해야 한다.
- **스킬은 "그 수준으로 검토했다"로 대신하지 않고 Skill 도구로 실제로 호출한다.**
  - **보안:** `services/api/`, `apps/web/src/features/auth/`, `infra/lib/`, CSP를 바꾼 커밋 전에는 `ecc:security-review`를 호출하고, 결과 중 고친 것과 고치지 않은 이유를 보고에 적는다.
  - **접근성:** 화면 CSS, 디자인 토큰, 3D 텍스처(`players/three/textures.ts`)의 색을 바꾸면 `ecc:accessibility`를 호출해 axe가 못 보는 항목(캔버스 글자 대비, 포커스 순서, 키보드 조작)을 점검한다.
  - **배포 전 검증:** push(배포) 전에는 `ecc:verification-loop`를 한 번 호출한다(커밋마다 할 필요는 없다). `npm run verify`는 그 안의 한 단계로 돌린다.
- 테스트 실행 규칙(E2E는 Playwright: 자막·단계·차단 표시, 장면 기록, 겹침, axe 접근성. 대상 용어는 content/terms에서 자동으로 늘어난다):
  - 코드를 고칠 때마다: `npm run verify`만.
  - 특정 용어나 플레이어를 고쳤을 때: 그 용어만 골라서 E2E. 용어별 테스트에는 `@<id>` 태그가 붙어 있다(CSRF 전용 테스트도 `@csrf`). `npm run test:e2e -- --grep @csrf`(여러 개는 `--grep "@csrf|@xss"`, draft가 있으면 `npm run test:e2e:drafts -- --grep @csrf`). grep은 대소문자를 가리지 않는다.
  - push·배포 직전에만: 전체 E2E 한 번. draft가 있으면 `npm run test:e2e:drafts`만 돌린다(published를 포함하므로 `test:e2e`와 중복). draft가 없으면 `npm run test:e2e`.
  - 장면 기록·겹침 검사는 테스트 빌드 전용 장면 배속(`__sceneSpeed` 10×, 타임라인·카메라)으로 돌고, 겹침 검사는 연출 없이 단계 결과 상태(동작 줄이기 경로)에서 잰다. 실제 속도로 끝까지 보는 건 "CSRF 공격 흐름 1×"와 "재생 속도 2×" 두 테스트뿐이다.
- 테스트 진행이 사용자에게 보이게 한다. verify·test:e2e·test:e2e:drafts 같은 테스트는 백그라운드가 아니라 앞에서 실행해 진행 출력이 대화창에 보이게 하고, Playwright는 테스트마다 결과가 찍히는 list 리포터를 쓴다. 시작할 때 "무엇을 돌리는지, 테스트 몇 개, 예상 시간"을 한 줄로, 끝나면 "통과 n / 실패 n / 걸린 시간"을 한 줄로 알린다. 실패하면 실패한 테스트 이름과 이유를 먼저 보인다. 꼭 백그라운드로 돌려야 하면 이유를 말하고, 끝날 때까지 다른 작업을 시작하지 않는다.
- 배포 후에는 `npm run smoke:prod`(보안 헤더·SPA 대체 응답·robots.txt·상세 페이지·`/config.json`)와 `npm run smoke:auth`(실제 Cognito: 메일 없는 테스트 사용자로 로그인·새로고침 유지·로그아웃, 끝나면 사용자 삭제), `npm run smoke:progress`(사용자 A·B로 API 권한·다른 브라우저 진행률·화면 탈퇴와 그 뒤 예전 토큰 거부·테이블 0건, 끝나면 사용자 삭제)를 돌린다. `smoke:auth`·`smoke:progress`는 돌리기 전에 사용자에게 먼저 묻는다.
- **AWS 리소스 설명은 영어로 쓴다**(경보 `alarmDescription`, `CfnOutput` description, CloudFront 함수 comment, IAM 역할 description 등). CloudFormation이 저장된 템플릿을 돌려줄 때 비ASCII를 `?`로 바꿔 `cdk diff`가 배포마다 "비ASCII 생략" 변경을 내고, IAM 설명은 한글을 아예 거부한다. 화면·docs·코드 주석, 사용자가 받는 Cognito 인증 메일은 한글 그대로.
- **새 API는 운영 smoke에서 실제 호출을 확인하기 전에는 완료로 보지 않는다.** 단위 테스트(가짜 저장소)와 E2E(개발 서버 가짜 API)는 IAM 권한 누락을 잡지 못한다(7단계 `GET /api/activity` 500). 라우트를 추가하면 `scripts/smoke-progress.ts`의 `ROUTE_CALLS`에 실제 호출을 넣는다. smoke는 배포된 API Gateway 라우트를 조회해 목록에 없는 경로가 있거나 5xx가 나오면 실패한다.
- 배포 후에는 smoke와 함께 `npm run check:aws`(읽기 전용 명령만으로 배포된 리소스 설정을 기대값과 비교: API 라우트·JWT 인가·요청 제한, 테이블, 정리 큐·DLQ·경보, Lambda 권한·로그 보존, CloudFront 동작·함수·오류 페이지·CSP, Cognito 설정)도 돌린다. 콘솔 확인 대신 이것을 쓴다.
- 인증 관련 코드(`apps/web/src/features/auth/`, `infra/lib/auth-stack.ts`, CSP)를 바꿔 배포했을 때만 `npm run smoke:auth:signup`(운영 화면에서 실제 가입 → 관리자 API로 UNCONFIRMED 확인 → 삭제)을 돌린다. 인증 메일을 1통 쓰므로(계정 전체 하루 50통) 배포마다 돌리지 않는다. 개발 서버(localhost)는 가짜 인증이라 거기서 가입하면 Cognito에 아무것도 생기지 않는다(화면에 "개발용 가짜 인증" 안내가 뜬다).
- skill은 ecc 플러그인 이름(`ecc:e2e-testing`, `ecc:tdd-workflow`, `ecc:verification-loop`, `ecc:security-review` 등)으로 부른다.
- 단계가 끝나면 CLAUDE.md의 현재 단계를 갱신하고 커밋한다(push는 사용자가 "push"라고 할 때만).
- 여러 파일에 걸친 변경, 영향 범위 확인, "이건 어디서 쓰이나" 같은 구조 질문은 `graphify-out/GRAPH_REPORT.md`를 먼저 읽고, 필요하면 `graphify query`/`path`/`explain`(영향 범위는 `affected`)을 터미널에서 실행해서 답한다.
- 그래프는 참고용이고 설계 기준은 `docs/`다. 둘이 다르면 docs를 따르고, 그래프가 오래됐으면 갱신한다. 범위는 `.graphifyignore`(apps/web/src, packages, scripts, docs). 커밋 훅은 코드만 AST로 갱신(LLM 사용 없음)하므로, 문서가 바뀌면 사용자가 필요할 때 `/graphify . --update`로 갱신한다.
- 질문은 코드 이름(함수·파일명)으로 하거나 `--seed`로 시작점을 지정한다. 문서 개념 이름은 `docs/03` 1.5절 대응표로 코드 이름을 찾는다.
- INFERRED·AMBIGUOUS로 표시된 연결은 실제 코드를 열어 확인한 뒤에 믿는다.
- 디자인 세부는 프롬프트에 없으면 Claude Code가 스스로 판단한다(디자인 스킬 사용).
