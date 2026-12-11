# 보안·CS 개념 시각화 사전

XSS, CSRF 같은 보안 공격과 콜 스택, 데드락 같은 CS 개념을 **단계별 3D 애니메이션**으로 보여 주는 학습용 웹서비스입니다.
공격이 어떻게 진행되는지 보고, 방어 모드로 바꾸면 **어느 단계에서 막히는지** 확인할 수 있습니다.

**배포 주소:** https://d1y3rvak3nd08u.cloudfront.net

![사이트 소개 이미지](apps/web/static/og-image.png)

로그인하지 않아도 모든 용어를 보고 재생할 수 있습니다. 로그인하면 완독 기록, 퀴즈 점수, 노트가 저장되어 다른 기기에서도 이어서 볼 수 있습니다.

## 주요 기능

- **3D 애니메이션 재생:** 단계 이동, 재생 속도(0.75~2×), 자막, 키보드 조작을 지원합니다. 동작 줄이기(`prefers-reduced-motion`)를 켜면 연출 없이 단계 결과만 보여 주고, 3D를 그릴 수 없는 환경에서는 2D 대체 화면을 보여 줍니다.
- **방어 모드:** 같은 시나리오를 방어가 적용된 상태로 다시 재생해, 공격이 막히는 단계를 표시합니다.
- **용어 쪽:** 한 줄 정의·비유·동작 원리·중요한 이유로 된 설명, 직접 그린 그림, 방어 방법, 출처, 관련 용어.
- **탐색:** 용어 색인, 분야 필터, 검색, 학습 경로 6개.
- **학습 기록(로그인):** 애니메이션을 끝까지 보면 자동으로 완독 도장이 찍히고, 진행률·최근 본 용어·퀴즈 점수·노트를 저장합니다. 이메일 가입과 구글 로그인을 지원하고, 탈퇴하면 기록이 모두 지워집니다.

## 콘텐츠

공개 용어 40개, 퀴즈 101문제입니다.

| 분야 | 용어 수 | 예 |
| --- | --- | --- |
| 웹 보안 | 12 | XSS, CSRF, SQL 인젝션, 세션 하이재킹, SSRF, JWT 위조 |
| 네트워크 | 10 | TCP 3-way 핸드셰이크, SYN 플러딩, DNS 스푸핑, 포트 스캔 |
| 운영체제 | 10 | 데드락, 경쟁 상태, 컨텍스트 스위칭, 프로세스와 스레드 |
| 런타임 | 8 | 콜 스택, 스택 오버플로, 버퍼 오버플로, Use-After-Free |

## 설계의 핵심

- **용어 하나 = JSON 파일 하나.** 용어별 애니메이션 코드는 없습니다. 새 용어는 `content/terms/<id>.json`만 추가하면 재생됩니다. 마지막 20개 용어도 플레이어 코드를 고치지 않고 데이터만으로 추가했습니다.
- **플레이어는 유형별 3개.** 메시지 흐름형(`flow`, 32개), 스택형(`stack`, 3개), 자원 점유형(`lock`, 5개). 플레이어가 시나리오 JSON의 행위자·구역·효과를 읽어 장면을 만듭니다.
- **스키마는 하나.** Zod 스키마(`packages/content-schema`)를 빌드 검증기와 화면 코드가 함께 씁니다. 형식이 틀린 콘텐츠는 빌드가 실패합니다.
- **콘텐츠는 정적 파일.** 탐색·상세·애니메이션은 백엔드 없이 동작합니다. 백엔드는 인증과 학습 기록에만 씁니다.
- **API는 토큰의 사용자 ID로만 대상을 정합니다.** 요청 본문이나 경로의 사용자 ID는 믿지 않습니다.

## 기술 스택과 구조

| 구분 | 사용 기술 |
| --- | --- |
| 프론트엔드 | TypeScript, React 19, Vite, React Router, three.js + React Three Fiber, Motion, Zod |
| 백엔드 | AWS Lambda(Node.js 22), API Gateway HTTP API(JWT 인가), SQS(탈퇴 정리·DLQ) |
| 데이터·인증 | DynamoDB(학습 기록, 최근 본 용어), Cognito(이메일·구글 로그인) |
| 배포·운영 | S3 + CloudFront(CSP·HSTS 등 보안 헤더), AWS CDK, GitHub Actions(OIDC), CloudWatch 경보·대시보드 |

```
브라우저 ──> CloudFront ──> S3          (화면, 용어 JSON)
                 └──/api/*──> API Gateway ──> Lambda ──> DynamoDB
브라우저 ──> Cognito                     (로그인, 토큰)
```

자세한 배치도는 [docs/03-architecture.md](docs/03-architecture.md) 2.3절에 있습니다.

## 폴더 구조

```
apps/web/                 React 앱 (players/: 재생 엔진·3D 장면, features/: 화면별 기능)
packages/content-schema/  콘텐츠 Zod 스키마와 타입
content/                  용어·퀴즈 JSON, 학습 경로, 그림 SVG
services/api/             Lambda 핸들러 (progress, activity, account, quiz, notes, 정리)
infra/                    AWS CDK 스택 (Web, Auth, Api, Ci)
scripts/                  콘텐츠 검증·인덱스 생성, 배포 후 점검
tests/e2e/                Playwright E2E
docs/                     설계 문서
```

## 실행과 검증

Node.js 24 이상과 npm이 필요합니다.

```bash
npm install
npm run dev          # 개발 서버 (가짜 인증·가짜 API로 로그인 기능까지 동작)
npm run verify       # 콘텐츠 검증 → 단위 테스트 → 타입 검사·빌드 → 홈 묶음 크기 검사
npm run test:e2e     # Playwright E2E (데스크톱 1440×900, 접근성 axe 포함)
```

배포(`npm run deploy`)와 배포 후 점검(`smoke:*`, `check:aws`)은 AWS 계정이 있어야 합니다. main에 push하면 GitHub Actions가 verify → E2E(5개 병렬) → 보안·변경 관문 → 배포 → 배포 후 점검 순서로 진행합니다.

## 테스트

| 수준 | 개수 | 내용 |
| --- | --- | --- |
| 단위·인프라 | 788 | 스키마·검증기, 재생 엔진, API 핸들러, CDK 템플릿 |
| E2E | 1185 | 화면 흐름, 3D 장면 기록, 겹침·잘림, 좁은 화면, 접근성(라이트·다크) |
| 배포 후 점검 | smoke 190건, 설정 점검 61건 | 보안 헤더, 실제 로그인, API 권한 분리, 탈퇴 후 기록 삭제 |

결과와 확인하지 못한 것은 [docs/10-test-report.md](docs/10-test-report.md)에 있습니다.

## 설계 문서

| 문서 | 내용 |
| --- | --- |
| [01 요구사항](docs/01-requirements.md) | 기능·비기능 요구사항, 제약사항 |
| [02 도메인 모델](docs/02-domain-model.md) | 도메인 클래스와 관계 |
| [03 아키텍처](docs/03-architecture.md) | 서브시스템, 계층, 기술 스택, AWS 배치 |
| [04 콘텐츠 형식](docs/04-content-format.md) | 용어 JSON 형식과 검증 규칙 |
| [05 화면 설계](docs/05-ui-design.md) | 화면 구조, 디자인, 색·글꼴 |
| [06 3D 플레이어](docs/06-3d-player.md) | 공간·카메라·효과 어휘·대체 화면 |
| [07 변경 이력](docs/07-change-log.md) | 변경 요청과 처리 기록 |
| [08 결함 기록](docs/08-defect-log.md) | 발견한 결함과 원인·수정 |
| [09 추적 매트릭스](docs/09-traceability.md) | 요구사항 → 설계 → 코드 → 테스트 |
| [10 테스트 보고서](docs/10-test-report.md) | 테스트 계획과 결과 |
| [11 퀴즈·노트](docs/11-quiz.md) | 탭·퀴즈·노트 설계 |
| [12 운영 감시](docs/12-operations-monitoring.md) | 경보, 대시보드, 정기 점검 |
| [13 백업과 복구](docs/13-backup-recovery.md) | 데이터별 보호 수단, 시점 복구(PITR), 시나리오별 복구 절차 |

## 알려진 한계

- 우선순위 역전은 지금의 장면 어휘로 그리면 개념이 거꾸로 읽혀서 공개하지 않았습니다.
- 좁은 화면(430px 이하)에서 DNS 스푸핑·페이지 폴트 장면의 일부 이름표가 숨습니다. 자막에는 같은 내용이 있습니다.
- 정적 호스팅이라 공유 미리보기(OG 이미지)는 모든 주소에서 같습니다.

## 출처와 저작권

용어 설명은 OWASP, RFC, NIST, POSIX, OSTEP 등의 자료를 바탕으로 썼고 용어마다 출처를 남겼습니다. 용어 옆 그림은 모두 직접 그린 SVG이고, 외부 이미지나 교재 그림은 쓰지 않았습니다.
