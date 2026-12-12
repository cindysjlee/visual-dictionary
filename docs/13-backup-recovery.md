# 13. 백업과 복구 (CH-105)

데이터가 잘못 지워지거나 덮어써졌을 때, 배포가 실패했을 때 어떻게 되돌리는지 정리한다. 감시(알림)는 `docs/12`, 이 문서는 **알림 뒤에 무엇을 하는가**다. 계정 ID·자격 증명·사용자 이메일은 어디에도 적지 않는다(명령의 `<...>`는 운영자가 채운다).

## 1. 무엇이 어디에 저장되고, 어떻게 지키는가

| 데이터 | 저장 위치 | 지키는 방법 | 잃으면 |
| --- | --- | --- | --- |
| 용어·퀴즈·그림·화면 코드 | GitHub 저장소(원본), S3(배포본) | git 이력, 용어 ID 장부(`published-ids.json`), CI가 매번 다시 빌드·배포 | `git revert` 또는 이전 커밋을 다시 배포하면 복구 |
| 인프라 정의 | GitHub(`infra/`) | CDK, 변경 세트(교체·삭제는 CI 관문에서 멈춤) | 같은 코드를 다시 배포하면 복구 |
| **학습 기록**(완독·퀴즈 점수·노트) | DynamoDB `LearningRecord` | 삭제 보호, 스택을 지워도 남음(RETAIN), **시점 복구(PITR) 35일** | PITR로 35일 안의 한 시점으로 복구 |
| 최근 본 용어 | DynamoDB `RecentView` | 삭제 보호, RETAIN. 30일 뒤 TTL로 사라지는 임시 기록이라 PITR은 켜지 않음 | 잃어도 다시 보면 채워진다(복구하지 않음) |
| 회원 계정 | Cognito 사용자 풀 | 삭제 보호(`ACTIVE`) | **백업이 없다**(아래 3-4) |
| 구글 로그인 클라이언트 값 | Secrets Manager `visual-dictionary/google-oauth` | 삭제하면 복구 기간(7~30일) 동안 되살릴 수 있다 | 3-5 |

**복구 목표(과제 규모의 목표치).** 잃어도 되는 시간(RPO): 학습 기록은 PITR이 거의 연속으로 기록하므로 몇 분. 복구에 걸리는 시간(RTO): 사람이 시작해서 수십 분. 사이트·API 코드는 CI 한 번(약 20분).

## 2. PITR (학습 기록 테이블)

- 켜는 곳: `infra/lib/api-stack.ts`의 `LearningRecord`(`pointInTimeRecoverySpecification`, 35일). 인프라 테스트(`infra/test/api-stack.test.ts`)가 "한 테이블만, 35일"을 확인하고, `npm run check:aws`가 로컬에서 실제 상태(`ENABLED`, 35일)를 읽어 비교한다(CI 역할에는 이 읽기 권한이 없어 CI에서는 건너뜀).
- 비용(서울, 소규모): 저장 용량 GB당 월 약 $0.20. 이 서비스의 학습 기록은 수 MB 이하라 월 $0.01 미만이다. 복원할 때만 복원한 크기 GB당 약 $0.15(수 MB면 사실상 0).
- 켠 시점부터 기록되므로 **켜기 전의 시점으로는 못 돌아간다**.
- PITR 복원은 **항상 새 테이블**로 만들어진다(기존 테이블을 덮어쓰지 않는다). 새 테이블에는 TTL 설정·삭제 보호·경보·IAM 연결이 따라오지 않는다.

## 3. 시나리오별 복구 절차

모든 명령은 `--profile vd --region ap-northeast-2`를 붙인다(만료되면 `aws login --profile vd`를 사용자에게 요청). **운영 데이터를 바꾸는 명령은 실행 전에 사용자에게 먼저 묻는다**(`CLAUDE.md`).

### 3-1. 학습 기록을 잘못 지우거나 덮어썼다(코드 버그·운영 실수)

1. 언제 문제가 생겼는지 시각을 정한다(로그: `docs/12` 8절의 저장 쿼리, 배포 시각은 GitHub Actions 실행 기록).
2. 그 시각 **직전**으로 새 테이블에 복원한다(콘솔: DynamoDB → 테이블 → `LearningRecord` → 백업 → 시점 복구 → 시점 복구 실행 → 대상 테이블 이름 입력).
   ```
   aws dynamodb restore-table-to-point-in-time --source-table-name <원본 테이블> --target-table-name <복원용 새 이름> --restore-date-time <ISO 시각> --profile vd --region ap-northeast-2
   ```
3. 새 테이블이 `ACTIVE`가 되면 필요한 항목(예: 한 사용자의 기록)만 원본으로 복사한다. 키가 `userId`+`termId`라 사용자 단위로 `query` 후 `put-item`하면 된다. **원본 테이블 이름을 바꾸거나 새 테이블로 교체하지 않는다**(Lambda·CDK가 이름을 가리킨다). **탈퇴한 회원(Cognito에 없는 `userId`)의 항목은 복사하지 않는다**(개인정보처리방침 제4조: 복구해도 탈퇴 회원의 기록은 되살리지 않는다). 실수로 복사돼도 매일 03:00 고아 정리(OrphanSweepFn)가 다시 지운다.
4. 확인(항목 수·한 사용자의 기록)이 끝나면 복원용 테이블을 지운다(삭제 보호를 끄고 삭제. 지우기 전에 먼저 묻는다).

### 3-2. 잘못된 코드를 배포했다(화면 오류·API 오류)

1. 경보·모니터 실패로 알게 된다(`docs/12`).
2. 원인 커밋을 `git revert`해서 push한다. CI가 검증·E2E·변경 관문을 거쳐 다시 배포한다(약 20분).
3. 급하면 이전 정상 커밋으로 로컬에서 `npm run deploy`(CI 실행이 없을 때만, 배포한 커밋을 곧바로 push. `CLAUDE.md` 자동 배포 규칙).
4. 배포 뒤 `smoke:prod`·`check:aws`로 확인한다.

### 3-3. API 스택 배포가 실패해 롤백도 실패했다(`UPDATE_ROLLBACK_FAILED`)

CH-90에서 겪은 상황이다. 실패한 리소스를 건너뛰고 롤백을 끝낸다(사용자 승인 뒤):
```
aws cloudformation continue-update-rollback --stack-name VisualDictionaryApi --resources-to-skip <실패한 리소스 논리 ID> --profile vd --region ap-northeast-2
```
끝나면 라우트·스테이지·Lambda 코드 해시를 읽어 이전 상태인지 확인하고, 원인을 고친 코드로 변경 세트를 다시 만든다(`docs/07` CH-90).

### 3-4. Cognito 사용자 풀이 지워졌거나 망가졌다

- Cognito는 사용자 풀 시점 복구를 제공하지 않는다. 비밀번호 해시는 내보낼 수 없다.
- 풀은 삭제 보호(`ACTIVE`)이고 `check:aws`가 매번 확인한다. 이것이 1차 방어다.
- 그래도 풀을 잃으면: 새 풀로 가입을 다시 받는다. 학습 기록의 키 `userId`는 Cognito의 `sub`라, 새 풀에서는 같은 사람도 `sub`가 달라져 **옛 기록과 이어지지 않는다**. 이것은 현재 구조의 한계이며 과제 규모에서는 감수한다(3-6).

### 3-5. 구글 로그인 시크릿을 잃었다

- Secrets Manager의 삭제는 복구 기간 안이면 되돌릴 수 있다: `aws secretsmanager restore-secret --secret-id visual-dictionary/google-oauth`(콘솔: Secrets Manager → 시크릿 → 삭제 취소).
- 기간이 지났으면 구글 클라우드 콘솔에서 OAuth 클라이언트 값을 다시 받아 같은 이름으로 만들고, Auth 스택을 다시 배포한 뒤 구글 사람 확인 체크리스트(`docs/03` 2.4)를 다시 한다.

### 3-6. 알려진 한계

- Cognito 계정과 `sub`는 복구할 수 없다(3-4).
- PITR은 35일이 한도다. 그보다 오래된 상태로는 못 돌아간다.
- 사용자가 직접 탈퇴해서 지운 기록은 의도한 삭제라 복구 대상이 아니다.
- 복원 연습은 2026-12-12에 한 번 했다(4절). 다음은 분기마다.

## 4. 복구 연습

분기마다 한 번, 또는 PITR 설정을 바꾼 뒤: ① 5분 전 시점으로 새 테이블에 복원 → ② 원본과 항목 수를 비교(`aws dynamodb scan --select COUNT`) → ③ 복원용 테이블 삭제. 운영 리소스를 만들고 지우는 일이라 **실행 전에 먼저 묻는다**. 결과(날짜·항목 수·걸린 시간)는 `docs/07`의 변경 이력이 아니라 이 절 아래에 한 줄로 적는다.

- 2026-12-12(첫 연습): 23:10(KST) 시점으로 새 테이블에 복원(`restore-table-to-point-in-time`, 온디맨드), 요청 23:20:28 → `ACTIVE` 23:24:13(약 3분 45초). 원본·복원본 모두 15건, `userId|termId` 키 목록 해시 같음(내용은 출력하지 않음). 복원본은 삭제 보호 꺼짐 상태로 만들어져 바로 삭제. 원본은 건드리지 않음. 알게 된 것: 복원 테이블은 이름·과금 방식만 정할 수 있고 TTL·삭제 보호·경보는 따라오지 않는다(2절), 작은 테이블은 몇 분이면 된다.

## 5. 배포·점검 절차에 대한 변경 (CH-105)

- 코드: `infra/lib/api-stack.ts`(PITR), `infra/test/api-stack.test.ts`, `scripts/check-aws.ts`·`scripts/check-aws-calls.ts`(로컬 전용 읽기 `describe-continuous-backups`).
- 이 변경은 IAM·교체·삭제 없이 테이블 속성만 켠다. 배포 전에 변경 세트(`npm run changeset:prepare -- VisualDictionaryApi`)로 `Replacement`가 `False`인지 확인한다.
