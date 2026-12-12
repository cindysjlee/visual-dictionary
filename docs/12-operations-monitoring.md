# 12. 운영 감시 (장애를 사용자가 신고하기 전에 운영자가 먼저 알기)

작성: 2026-12-05 (CH-99). 코드: `infra/lib/monitoring.ts`(경보·SNS 주제·저장 쿼리·대시보드, API 스택 안), `.github/workflows/monitor.yml` + `scripts/monitor-browser.ts`(정기 점검), `scripts/check-aws.ts`(배포 뒤 읽기 전용 확인).
경보 설명(AWS 쪽)은 영어 규칙이라 알림 메일에는 영어로 "Scenario / Look / Runbook"이 적힌다. 이 문서가 그 Runbook이다.

## 1. 원칙

1. **알림은 운영자 한 명에게, 구독은 코드에 없다.** SNS 주제 `visual-dictionary-ops-alarms`만 코드로 만들고, 이메일 구독은 운영자가 콘솔에서 직접 만든다(공개 저장소라 주소를 코드·설정·커밋·로그 어디에도 두지 않는다. 단위 테스트가 템플릿에 구독과 이메일 모양 문자열이 없음을 고정한다).
2. **건수로 건다(비율 아님).** 트래픽이 주 수십~수백 호출이라 5xx 비율은 의미가 없다. 임계값은 "건수 ≥ 1"이고, 일시 오류는 평가 방식("N 중 M")으로 거른다(3절).
3. **개인정보를 늘리지 않는다.** 접근 로그·CloudFront 로그·브라우저 오류 수집을 켜지 않는다. 지표(건수·시간)와 지금의 로그(`route`·`status`·`error` 이름)만 쓴다(9절).
4. **서비스 동작은 바꾸지 않는다.** 스테이지·라우트·테이블·함수·IAM 역할은 그대로이고 새로 생기는 것은 감시 리소스뿐이다(단위 테스트 `infra/test/monitoring.test.ts`, 변경 세트 확인).
5. **알림 경로가 둘이다.** AWS 안(CloudWatch → SNS 이메일)과 AWS 밖(GitHub Actions 정기 점검 → GitHub 알림). 한쪽이 고장 나도 다른 쪽이 사이트 접속 불가는 알린다.

## 2. 구성 요소

| 요소 | 이름 | 비고 |
| --- | --- | --- |
| SNS 주제 | `visual-dictionary-ops-alarms` | 구독 없음. 토픽 정책: 이 계정의 CloudWatch 경보만 게시, SSL이 아니면 거부 |
| CloudWatch 경보 | 20개(기존 2 + 새 18), 새 경보 이름 접두사 `VisualDictionaryApi-` | 4절 표. ALARM·OK 둘 다 같은 주제로 보낸다 |
| Logs Insights 저장 쿼리 | `VisualDictionaryApi/5xx-list`, `…/route-status-counts`, `…/error-name-counts` | 5절 |
| 대시보드 | `VisualDictionaryApi-ops` | 6절. 사용자 정의 대시보드 3개까지 무료 |
| 정기 점검 | GitHub Actions `monitor` (15분마다) | 7절 |
| 배포 뒤 확인 | `npm run check:aws` | 경보 20개 존재·ALARM 아님·알림 동작이 이 주제인지, (로컬) 구독 수·저장 쿼리·대시보드 |

**OK(복구) 알림도 보낸다.** 근거: 사건이 끝났는지 콘솔을 열지 않고 알 수 있고, 자주 반복되는 오류는 "3 중 2"로, 한 번만 일어나도 의미 있는 사건은 "1 중 1"로 평가해 상태가 뒤집히는 일이 드물어 메일이 두 배가 되어도 양이 작다. 복구 메일이 시끄러우면 `monitoring.ts`의 `wire`에서 `addOkAction` 한 줄만 지우면 된다.

## 3. 평가 방식 (일시 오류에 알림이 폭주하지 않게)

| 종류 | 평가 | 이유 |
| --- | --- | --- |
| 자주 반복될 수 있는 것: API 5xx·지연, Progress·Activity 함수, DynamoDB, 스로틀 | 5분 단위 지표, **3 중 2** 데이터포인트가 임계값 이상이면 ALARM | 한 번의 일시 오류(콜드 스타트, AWS 쪽 순간 오류)로는 울리지 않고, 두 구간 이상 이어지면 울린다. ALARM에서 OK로 돌아가려면 3구간 중 2구간 미만이 위반이어야 해서 뒤집힘도 줄어든다 |
| 한 번만 일어나도 의미 있는 것: 정리 DLQ, 정리 큐 정체, Account·Cleanup 함수 오류, 고아 정리 오류 | **1 중 1** | 탈퇴·정리 실패는 반복되지 않아도 데이터가 지워지지 않은 사용자가 있다는 뜻이다. 호출이 드물어 "3 중 2"면 영영 안 울린다 |
| 고아 정리 멈춤 | 1시간 지표 **26 중 26**, 데이터 없음은 **문제** | 하루 한 번(03:00 서울) 도는 함수라 26시간 동안 호출이 없으면 멈춘 것이다 |
| 데이터가 없을 때 | 위 하나를 뺀 모든 경보는 **정상으로 본다**(`notBreaching`) | 오류 지표는 오류가 없으면 데이터가 없다 |
| 429·409 | **경보 대상이 아니다** | 429(요청 제한)·409(노트 충돌)는 화면이 처리하는 정상 흐름이다. API 경보는 `5xx`만 센다. 4xx는 대시보드에만 그린다 |

**알려진 한계(의도한 선택):** "3 중 2"라서 **단 한 번의 5xx**나 한 구간에만 몰린 오류는 알리지 않는다. 그런 단발 오류는 대시보드의 5xx 그래프와 저장 쿼리 `5xx-list`로 사후에 본다. 호출이 극히 적어 한 구간에만 오류가 몰릴 수 있는 시간대(새벽)에는 지속 장애도 늦게 알려질 수 있다.

## 4. 경보 목록과 임계값 근거

지표 이름·차원은 실제 계정에서 읽기 전용 `list-metrics`로 확인했다(API Gateway는 `ApiId` 차원만으로 5xx·Latency·IntegrationLatency가 있다). DynamoDB는 연산별(`Operation`) 지표라 합쳐야 한다(표 아래 설명).

| # | 경보 이름 | 지표 | 임계값 | 평가 | 알림 후 볼 곳 |
| --- | --- | --- | --- | --- | --- |
| 1 | `…CleanupDlqAlarm…`(기존) | SQS 정리 DLQ `ApproximateNumberOfMessagesVisible` 최댓값 5분 | ≥ 1 | 1 중 1 | 정리 실패. 8-5 |
| 2 | `…OrphanSweepErrorsAlarm…`(기존) | Lambda 고아 정리 `Errors` 합계 1시간 | ≥ 1 | 1 중 1 | 고아 정리 실패·안전장치. 8-5 |
| 3 | `VisualDictionaryApi-Api5xx` | API Gateway `5xx` 합계 5분 | ≥ 1 | 3 중 2 | 8-1~8-4 |
| 4 | `VisualDictionaryApi-ApiLatencyP95` | API Gateway `Latency` p95 5분 | ≥ 3000 ms | 3 중 2 | 8-4. 정상은 1초 미만 |
| 5~6 | `…ProgressFnErrors`, `…ActivityFnErrors` | Lambda `Errors` 합계 5분 | ≥ 1 | 3 중 2 | 비정상 종료·시간 초과. 처리된 오류는 500으로 응답해 #3에 잡힌다 |
| 7~8 | `…AccountFnErrors`, `…CleanupFnErrors` | 위와 같음 | ≥ 1 | 1 중 1 | 호출이 드물어 한 번이면 알린다 |
| 9~10 | `…ProgressFnDuration80`, `…ActivityFnDuration80` | Lambda `Duration` 최댓값 5분 | ≥ 8000 ms(제한 10초의 80%) | 3 중 2 | 시간 초과 직전 경고 |
| 11~13 | `…AccountFnDuration80`(8000 ms), `…CleanupFnDuration80`(24000 ms, 30초의 80%), `…OrphanSweepFnDuration80`(48000 ms, 60초의 80%) | 위와 같음 | 제한의 80% | 1 중 1 | 고아 정리는 테이블이 커져 Scan이 느려지는 신호 |
| 14 | `VisualDictionaryApi-LambdaThrottles` | Lambda `Throttles` 5함수 합(수식) 5분 | ≥ 1 | 3 중 2 | 계정 동시 실행 한도 문제라 원인이 같아 한 경보로 합쳤다. 어느 함수인지는 대시보드 |
| 15~16 | `…LearningRecordSystemErrors`, `…RecentViewSystemErrors` | DynamoDB `SystemErrors` 합(수식) 5분 | ≥ 1 | 3 중 2 | AWS 쪽 오류. AWS Health Dashboard |
| 17~18 | `…LearningRecordThrottles`, `…RecentViewThrottles` | DynamoDB `ThrottledRequests` 합(수식) 5분 | ≥ 1 | 3 중 2 | 대시보드 DynamoDB 그래프 |
| 19 | `VisualDictionaryApi-CleanupQueueAge` | SQS 정리 큐 `ApproximateAgeOfOldestMessage` 최댓값 5분 | ≥ 600초 | 1 중 1 | 정상은 30초 미만. 10분이면 재시도가 이어지는 중(DLQ 도착은 약 15분) |
| 20 | `VisualDictionaryApi-OrphanSweepNotRun` | Lambda 고아 정리 `Invocations` 합계 1시간 | < 1 | 26 중 26, **데이터 없음=문제** | 26시간 호출이 없으면 일정이 멈춘 것 |

(고아 정리 함수의 오류 경보는 기존 #2가 이미 있어 따로 만들지 않았다. 번호는 읽기 편하게 붙인 것이고 경보는 모두 20개다.)

**DynamoDB 수식.** 오류 지표는 연산(Query·PutItem 등)마다 따로 있고, 한 번도 안 난 연산은 지표 자체가 없다. 그래서 `FILL(m0,0)+FILL(m1,0)+…`로 더한다. FILL이 없으면 합 전체가 비어 경보가 영영 안 울린다(실제 계정에서 읽기 전용 `get-metric-data`로 확인: 데이터 없는 지표 두 개에서 `a+b`는 지점 0개, `FILL(a,0)+FILL(b,0)`는 0이 36개). 사용자 요청 경로에서 쓰는 연산만 합친다: LearningRecord는 Query·TransactWriteItems·GetItem·PutItem, RecentView는 Query·TransactWriteItems·PutItem. 정리·고아 점검(Scan·BatchWrite·Delete)의 실패는 Lambda 오류·DLQ·고아 정리 경보가 잡는다.

**5xx 경보가 저장 실패를 잡는 이유.** 핸들러(`services/api/src/handlers.ts`)는 예외를 잡아 500으로 응답하므로 저장소·권한 오류도 Lambda `Errors`가 아니라 API 5xx로 나타난다. 퀴즈(`PUT /api/quiz/{termId}`)·노트(`PUT /api/notes/{termId}`)·완독(`PUT /api/progress/{termId}`)이 모두 이 경로다. 어느 라우트인지는 저장 쿼리 `route-status-counts`로 가른다.

## 5. Logs Insights 저장 쿼리 (콘솔: CloudWatch → Logs Insights → 저장된 쿼리 → 폴더 `VisualDictionaryApi`)

대상 로그 그룹은 Progress·Activity·Account·Cleanup·OrphanSweep 함수 5개(각 14일 보관). 현재 로그 형식은 JSON 한 줄이고 필드는 `route`(경로 **템플릿**), `status`, `error`(오류 이름), `stage`(탈퇴 단계), `result`(정리 결과), `orphans`(개수)뿐이다(`handlers.ts`).

| 이름 | 쿼리 | 쓰임 |
| --- | --- | --- |
| `VisualDictionaryApi/5xx-list` | `fields @timestamp, route, status, error, stage, @message` ↵ `\| filter status >= 500 or ispresent(error)` ↵ `\| sort @timestamp desc` ↵ `\| limit 100` | 최근 5xx·오류 목록. 경보 3·5~8·15~18을 받으면 먼저 본다 |
| `VisualDictionaryApi/route-status-counts` | `filter ispresent(route)` ↵ `\| stats count(*) as requests by route, status` ↵ `\| sort requests desc` | 라우트별 상태 코드 집계. 어느 기능이 깨졌는지 가른다(저장 실패가 퀴즈·노트·완독 중 무엇인지) |
| `VisualDictionaryApi/error-name-counts` | `filter ispresent(error)` ↵ `\| stats count(*) as n, max(@timestamp) as last_seen by route, error` ↵ `\| sort n desc` | 오류 이름 집계(`ConditionalCheckFailedException`, `ThrottlingException`, `AccessDeniedException` 등) |

저장 쿼리는 `@message` 전체를 보여 줄 수 있지만 로그에 사용자 식별자·본문이 없으므로 개인정보가 나오지 않는다(9절).

## 6. 대시보드 `VisualDictionaryApi-ops` (콘솔: CloudWatch → Dashboards)

위에서 아래로: 경보 상태 전체 / API 요청·5xx·4xx(5분 합) · API 지연 p95(Latency와 IntegrationLatency) · 정리 큐·DLQ와 가장 오래된 메시지 나이 / Lambda 오류·실행 시간 최댓값·스로틀(함수별 선) / DynamoDB SystemErrors·ThrottledRequests(테이블별 합).
지연 경보는 `Latency`에만 건다. `IntegrationLatency`는 `Latency`에서 API Gateway 자체 처리 몇 ms를 뺀 값이라 같은 임계값의 경보를 하나 더 두면 같은 메일이 두 통 오기 때문이다. 두 선의 **간격**(Latency − IntegrationLatency)이 크면 API Gateway 쪽, 같으면 Lambda·DynamoDB 쪽이다.

## 7. 정기 점검 (GitHub Actions `monitor`)

15분마다(`7,22,37,52분`) 운영 주소를 **읽기만** 한다. 로그인·AWS 자격 증명·비밀값을 쓰지 않고 권한은 `contents: read`뿐이다. 외부 액션은 커밋 해시로 고정(deploy.yml과 같은 해시), 동시 실행 그룹 `monitor-production`(겹쳐서 돌지 않음).

1. `npm run smoke:prod`(HTTP만): 보안 헤더, SPA 응답, 공개 용어 40개의 화면·JSON, 퀴즈 JSON, 없는 파일 404, `/api/progress` 토큰 없음 401, `config.json` 등 80건. 실패하면 30초 뒤 한 번 더.
2. `node scripts/monitor-browser.ts`(실제 Chrome): 홈 / 용어 설명(`/terms/csrf`: 제목·플레이어·재생 버튼·다음 단계 클릭) / 퀴즈 탭(비로그인 로그인 안내) / 노트 탭(로그인 안내) / 404 화면. 모든 화면에서 페이지 오류 없음, 콘솔 오류 없음, 같은 출처 요청의 4xx·5xx·실패 없음, **외부 출처 요청 없음**, 핵심 요청(`index.json`·용어·퀴즈 JSON)이 200. 그리고 로그인 도메인의 인가 주소가 302(또는 200)로 응답하는지(로그인 시도 없음).
   - **3D 정상 동작과 진짜 오류의 구분:** GPU 없는 러너는 소프트웨어 렌더링이라 3D 장면이 실패해 2D로 바뀔 수 있다. 앱이 그때 남기는 `console.error`("3D 장면을 띄우지 못해 2D 대체 화면으로 바꿉니다")는 정상 동작이라 **정보로만** 적고, WebGL·GPU 드라이버 소음도 거른다. 그 밖의 콘솔 오류, 페이지 오류, 요청 실패, 화면 요소 없음, 플레이어 조작 실패는 실패다. 2D 화면에서도 같은 `재생`·`다음 단계` 버튼이 있으므로 어느 쪽이든 같은 검사가 통과한다.
   - **재시도 1회:** 첫 시도에 실패하면 30초 뒤 한 번 더 하고, 두 번째도 실패하면 종료 코드 1(워크플로 실패 → GitHub 알림). 두 번째에 통과하면 일시 오류로 보고 통과로 끝난다.
3. **GitHub 알림 켜기(운영자가 할 일):** GitHub → 프로필 → Settings → Notifications → "Actions" 섹션에서 "Send notifications for failed workflows only"를 켜고 이메일을 선택한다. 정기 실행 실패 알림은 **그 워크플로 파일의 cron을 마지막으로 고친 사용자**에게 간다.
4. **점검 주소 입력으로 실패 알림 경로 시험:** Actions 탭 → `monitor` → Run workflow에서 `site_url`에 존재하지 않는 도메인(예: `https://monitor-test.invalid`)을 넣어 한 번 돌리면 실패하고 GitHub 실패 알림이 온다(분기마다 시험 권장, 11절). 입력은 `workflow_dispatch`에만 있고 기본값은 운영 주소라 정기 실행은 그대로 운영 주소를 점검한다. 입력은 셸에 직접 넣지 않고 환경변수 `SITE_URL`로만 전달하며, `scripts/site-url.ts`가 `https://호스트` 형식(경로·계정·질의·공백 불가)인지 먼저 검증한다(형식이 맞는 없는 도메인은 통과). 실행 이름이 `monitor (manual) <주소>` / `monitor (scheduled)`이고 요약에도 점검 주소가 적혀, 시험 실행과 실제 장애를 구분한다(운영 주소가 아닌 주소의 실패는 시험이다). 규칙은 `scripts/monitor-workflow.test.ts`가 고정한다.
5. **한계:**
   - GitHub는 **공개 저장소에 60일 동안 활동(push 등)이 없으면 정기 실행을 자동으로 끈다.** 끈 뒤에는 점검이 멈추고 아무 알림도 없다. 저장소에 가끔 커밋이 있거나, 두 달에 한 번 Actions 탭에서 최근 실행이 있는지 본다(11절 점검표).
   - 정기 실행은 기본 브랜치(main)에서만 돌고, GitHub 부하가 크면 몇 분 늦거나 건너뛸 수 있다.
   - 로그인이 필요한 기능(진행 저장, 노트, 퀴즈 제출)은 볼 수 없다. 그 부분은 API 5xx 경보가 맡는다.
   - 점검 자체가 GitHub에 의존한다. GitHub 장애 때는 점검이 안 돈다(알림 경로를 둘로 둔 이유).

## 8. 시나리오별: 문제가 생기면 어디서 어떻게 찾는지

| 시나리오 | 감지 수단 | 알림 경로 | 감지까지 걸리는 시간 | 찾는 방법 | 담당 조치 |
| --- | --- | --- | --- | --- | --- |
| **8-1 퀴즈 저장 실패** | `Api5xx`(#3), 필요하면 `ProgressFnErrors`(#5), DynamoDB 경보(#15·17) | SNS 이메일 | 지속될 때 약 10~17분(5분 단위 3 중 2 + 지표 지연 1~2분). 단발 5xx는 알리지 않음 | 콘솔 CloudWatch → Logs Insights → 저장된 쿼리 `VisualDictionaryApi/route-status-counts`에서 `PUT /api/quiz/{termId}`의 5xx 확인 → `5xx-list`로 오류 이름 → 대시보드 | 오류 이름이 `AccessDeniedException`이면 IAM(최근 배포 확인), `ThrottlingException`이면 8-9, `ConditionalCheckFailed`는 정상 흐름(409)이라 5xx가 아니면 무시. 최근 배포가 원인이면 이전 커밋으로 되돌려 배포 |
| **8-2 노트 저장 실패** | 위와 같음(`PUT /api/notes/{termId}`) | SNS 이메일 | 같음. 노트 화면은 자동 저장을 백오프로 다시 시도해 한 구간에 여러 5xx가 쌓이므로 지속 장애는 잘 잡힌다 | `route-status-counts`에서 `PUT /api/notes/{termId}`·`GET /api/notes/{termId}`의 5xx 확인. 409·429는 화면이 처리하는 정상 흐름 | 8-1과 같음. 사용자 글은 브라우저에 남아 있고 복구되면 자동 저장이 이어진다(docs/11) |
| **8-3 완독 기록 실패** | 위와 같음(`PUT /api/progress/{termId}`) | SNS 이메일 | 같음 | `route-status-counts`에서 `PUT /api/progress/{termId}`·`GET /api/progress` 확인 | 8-1과 같음. 재생은 저장 실패와 무관하게 계속되도록 설계됨(NFR-02) |
| **8-4 API 5xx 급증 / API 지연** | `Api5xx`(#3), `ApiLatencyP95`(#4), 함수별 `…Errors`·`…Duration80`, `LambdaThrottles` | SNS 이메일 | 5xx·지연 약 10~17분, Account·Cleanup 오류는 약 5~7분 | 대시보드 `VisualDictionaryApi-ops`: Latency와 IntegrationLatency의 간격으로 API Gateway/Lambda 구분, Lambda 실행 시간·스로틀 그래프, `5xx-list` | 실행 시간이 제한에 가까우면 테이블 크기·Scan 확인, 스로틀이면 Service Quotas에서 Lambda 동시 실행 한도 확인, AWS Health Dashboard에서 서울 리전 사건 확인 |
| **8-5 정리 작업 실패와 일정 멈춤** | `CleanupDlqAlarm`(#1), `CleanupFnErrors`(#8), `CleanupQueueAge`(#19), `OrphanSweepErrorsAlarm`(#2), `OrphanSweepNotRun`(#20) | SNS 이메일 | 큐 정체 약 10~17분, DLQ 약 20분(재시도 5번 × 3분 + 5분 단위), 고아 정리 오류 최대 약 1시간, 멈춤은 놓친 03:00 실행 뒤 약 2시간 | DLQ: 콘솔 SQS → 정리 DLQ → 메시지 폴링(내용에 사용자 ID가 있으니 화면 밖으로 옮기지 않는다). 로그: `error-name-counts`, CleanupFn·OrphanSweepFn 로그 그룹. 일정: EventBridge Scheduler → 일정 그룹 `visual-dictionary` → 상태가 ENABLED인지 | 설명은 docs/03 2.5의 탈퇴 실패 표를 따른다. 멈춤이면 일정 상태와 OrphanSweepFn 마지막 호출 시각을 보고, 일정이 DISABLED면 `npm run deploy`로 코드의 상태(ENABLED)로 되돌린다 |
| **8-6 사이트 접속 불가** | GitHub `monitor`(smoke:prod, 브라우저 점검) 실패 | GitHub Actions 실패 알림(이메일) | 정기 실행 15분 주기 + 실행 시간 약 3분 + 재시도 30초 + GitHub 지연 → 보통 15~25분, 최악 약 35분 | 알림의 Actions 실행 로그에서 어느 화면·요청이 실패했는지. 콘솔 CloudFront → 배포 → 상태와 오리진, S3 버킷, `npm run smoke:prod` 로컬 실행 | CloudFront가 Deployed인지, 최근 배포가 있었는지 확인. 웹 스택 배포가 원인이면 이전 커밋으로 되돌려 배포. AWS Health Dashboard 확인 |
| **8-7 브라우저 화면 깨짐(공개 화면)** | `monitor-browser`의 페이지 오류·콘솔 오류·핵심 요소 없음·플레이어 조작 실패 | GitHub Actions 실패 알림 | 8-6과 같음 | Actions 실행 로그의 `실패  <화면> <경로>: <사유>` 줄 | 사유가 JS 오류면 직전 배포의 번들(`/assets/…`) 문제, `HTTP 404 /assets/…`면 배포 중 파일 교체 시점이었는지 확인(재시도에서 통과하면 일시 오류) |
| **8-8 로그인·가입 실패** | **직접 감지 못 함.** 간접: `monitor-browser`의 로그인 도메인 응답(302) | GitHub Actions 실패 알림(로그인 도메인이 응답하지 않을 때만) | 도메인 장애는 8-6과 같음. 계정·메일·구글 연동 문제는 사용자 제보 | 콘솔 Cognito → 사용자 풀 → 사용자(상태 UNCONFIRMED 등), 앱 클라이언트 설정, 구글 로그인은 docs/03 2.4 사람 확인 체크리스트. CloudTrail 추적이 없어 콘솔 "이벤트 기록"(90일)의 Cognito 관리 이벤트만 있다 | 가입 메일이 안 오면 Cognito 기본 메일 하루 한도(계정 전체 50통) 확인. 로그인 도메인 문제면 8-6처럼 |
| **8-9 DynamoDB 오류·스로틀** | `…SystemErrors`(#15·16), `…Throttles`(#17·18), 그리고 5xx(#3) | SNS 이메일 | 약 10~17분 | 대시보드 DynamoDB 그래프, DynamoDB 콘솔 → 테이블 → 모니터링, AWS Health Dashboard | 요청당 과금(온디맨드)이라 스로틀은 급격한 증가일 때만 생긴다. API 요청 제한(초당 10)이 앞에서 막으므로 이상 징후면 트래픽 출처(`route-status-counts`)부터 본다 |
| **8-10 비용 급증** | AWS Budgets(기존 "제로 지출" 예산 + 운영자가 만들 월 예산), Cost Anomaly Detection(기존, 임계값이 영향 100 USD·40%라 둔함) | AWS 이메일(예산·이상 감지 구독) | 예산은 하루 몇 번 갱신(요금 반영 지연 최대 하루), 이상 감지는 하루 한 번 | 콘솔 Billing and Cost Management → Cost Explorer(서비스별, 일별) → 증가한 서비스 확인. 의심 순서: Lambda·DynamoDB(공격 트래픽), CloudFront 전송, CloudWatch Logs 수집, SQS 반복 | 트래픽이면 API 요청 제한·CloudFront 확인. 이 서비스는 소규모라 월 수 USD를 넘으면 이상 신호다(12절 비용 표) |
| **8-11 알림 경로 자체 고장** | (1) `check:aws`: 경보 20개의 알림 동작이 이 주제인지, (로컬) 확인된 구독 수(0이면 "주의" 출력), (2) 두 번째 경로인 GitHub 알림(독립), (3) 배포 뒤 알림 시험 | `check:aws` 출력(수동), GitHub 알림 | `check:aws`는 배포 때마다(CI)와 수동 실행 때. 구독이 끊기거나 메일이 막힌 것은 **자동으로는 모른다** | `npm run check:aws`가 "SNS 구독: 확인된 구독 N개"를 출력. 콘솔 SNS → 주제 → 구독 탭에서 상태(Confirmed). 시험: 11절 | 구독이 Pending이면 확인 메일의 링크를 다시 누른다. 시험 메일이 안 오면 스팸함·메일 차단 확인 |

## 9. 개인정보 방침과 정합 (`/privacy`, FR-AUTH-09)

방침은 "접근 로그 없음 · Lambda 로그 14일, 개인 식별 정보 없음 · 서버 기록에 이메일 등 이용자를 식별할 수 있는 정보를 남기지 않습니다"라고 적고 있고, 이번 설계는 이를 **그대로 유지**한다.

- 새로 쌓이는 데이터는 CloudWatch 지표(건수·시간·함수 이름)와 경보 상태뿐이다. 사용자 식별자·이메일·노트·퀴즈 내용이 들어가지 않는다.
- 로그 형식은 바꾸지 않았다. `handlers.ts`의 로그는 `route`(템플릿, 용어 ID도 안 남음)·`status`·오류 이름·단계·개수만 남기고, 고아 정리는 sub를 개수로만 남긴다(`handlers.ts` 157줄 주석). 저장 쿼리는 이 필드만 읽는다(단위 테스트가 쿼리에 `userId·sub·email·body·text·note`가 없음을 고정).
- API Gateway 접속 로그·CloudFront 로그는 켜지 않았다(IP·경로 등이 남아 방침과 어긋난다).
- 정기 점검은 로그인하지 않은 공개 화면만 읽으며 어떤 계정·토큰도 쓰지 않는다. 사용자 기기의 오류는 수집하지 않는다(CSP `connect-src`도 `'self'`와 Cognito만 허용).
- 알림 메일 주소는 **운영자**의 정보이고 SNS에만 저장된다(코드·저장소에 없다).
- **불변 조건:** 로그에 필드를 더하거나 접근 로그를 켜려면 먼저 이 문서와 `/privacy`(`PrivacyPage.tsx`, `privacyDates.ts`)를 함께 고친다.

## 10. 감지하지 못하는 것과 보완책

| 못 보는 것 | 이유 | 보완 |
| --- | --- | --- |
| **로그인·가입 실패** (Cognito) | Cognito 사용자 풀에 로그 전달 설정이 없고(`LogConfigurations` 비어 있음), 지표는 성공 수(`SignInSuccesses`·`SignUpSuccesses`·`FederationSuccesses`)뿐이며 실패·스로틀 지표가 없다. 사용자가 주 몇 명이라 "성공 수 급감"도 기준을 못 세운다(없는 것이 정상) | 로그인 도메인 응답은 정기 점검이 본다. 계정 문제는 콘솔 사용자 목록. Cognito 로그 전달은 CloudWatch Logs 비용과 이메일 등 식별 정보가 로그에 들어가는지 확인이 필요해 이번에는 켜지 않았다(켜려면 방침 변경 먼저) |
| **실제 사용자 브라우저의 JS 오류** | 개인정보 설계상 오류를 서버로 보내지 않는다(방침, CSP). 오류 수집 서비스를 쓰지 않는다 | 공개 화면 정기 점검(7절)과 E2E. 사용자 제보 |
| **단발 5xx, 한 구간에만 몰린 오류** | "3 중 2"로 일시 오류를 거르는 설계(3절) | `5xx-list`·대시보드로 사후 확인. 알림 임계값을 줄이려면 `monitoring.ts`의 `datapoints`를 1로 바꾼다(메일이 늘어난다) |
| **CloudFront 5xx·오리진 오류, 캐시 문제** | CloudFront 지표는 us-east-1에만 있어 서울 스택에 경보를 둘 수 없다(별도 스택 필요). 추가 모니터링 구독(월 비용)은 켜지 않았다 | 정기 점검이 같은 증상(접속 불가)을 본다 |
| **인증 실패 급증(401·403), 429 남발, 공격 징후** | 4xx는 정상 흐름과 섞여 있고 건수 기준이 어렵다. GuardDuty·CloudTrail·WAF가 없다 | 대시보드 4xx 그래프, `route-status-counts`. 요청 제한(초당 10)이 비용을 막는다 |
| **로그 보관 14일 이후** | 로그 보관 기간 | 14일 안에 조사한다. 필요하면 보관 기간을 늘린다(비용 증가) |
| **GitHub 정기 점검이 멈춤**(60일 비활동·GitHub 장애) | 점검 자체가 알림을 보낼 수 없다 | 두 달에 한 번 Actions 탭에서 최근 실행 확인(11절) |
| **구독이 끊김·메일이 막힘** | SNS는 이메일 전달 실패를 알리지 않는다 | `check:aws`의 "SNS 구독" 줄, 분기마다 시험(11절) |
| **청구 경보(`AWS/Billing`)** | 청구 지표를 켠 적이 없고(지표 0건) 청구 지표는 us-east-1에만 있다 | AWS Budgets(예산)와 Cost Anomaly. 운영자가 예산을 만든다(11절) |
| **데이터 정합·콘텐츠 오류** | 감시 범위 밖 | 고아 정리(일일), 콘텐츠 검증기·E2E |

## 11. 운영자가 할 일

1. **SNS 이메일 구독** (필수. 이것을 하기 전에는 알림이 어디로도 가지 않는다). 콘솔: Amazon SNS → 주제(Topics) → `visual-dictionary-ops-alarms` → 구독 생성(Create subscription) → 프로토콜 "이메일", 엔드포인트에 본인 주소 → 만들기. 받은 확인 메일의 "Confirm subscription" 링크를 누른다. 확인: `npm run check:aws`가 "확인된 구독 1개"를 출력한다. (주소는 코드·저장소에 넣지 않는다.)
2. **AWS Budgets 월 예산 하나 더.** 콘솔: Billing and Cost Management → Budgets → 예산 생성 → 사용자 지정 → 비용 예산 → 월별, 금액은 5 USD 안팎(이 서비스는 월 수 USD, 기존 "제로 지출" 예산은 1 USD 초과 시 알림이라 하나로는 부족) → 알림 임계값 실제 80%·예측 100%, 이메일 → 만들기. Cost Anomaly Detection의 임계값(영향 100 USD·40%)은 이 규모에서는 거의 안 걸리므로 10~20 USD 정도로 낮추는 것을 권한다(콘솔: Billing and Cost Management → Cost Anomaly Detection → 알림 구독 편집).
3. **GitHub 알림 켜기**(7절 3항).
   - **2·3항은 하지 않기로 함(2026-12-13 사용자 결정).** 그래서 비용 이상은 기존 "제로 지출" 예산(1 USD 초과 알림)과 Cost Anomaly Detection(기본 임계값)만 보고, `monitor` 정기 점검이 실패해도 GitHub 메일은 오지 않는다(Actions 탭에서 직접 보거나 6항 월 점검표로 확인). 경보 메일(SNS, 1항)은 그대로 온다.
4. **알림 경로 시험(구독을 마친 뒤, 배포 뒤에 한 번, 이후 분기마다).** 경보를 일부러 ALARM으로 바꾸는 시험이라 **실행 전에 반드시 먼저 묻는다**(`CLAUDE.md`). 명령: `aws cloudwatch set-alarm-state --alarm-name VisualDictionaryApi-Api5xx --state-value ALARM --state-reason "monitoring test" --profile vd --region ap-northeast-2`. 다음 평가 때(약 1분 안) 지표가 정상이라 자동으로 OK로 돌아가며 복구 메일이 온다. 두 통(ALARM, OK)이 오면 경로는 정상이다.
   - **2026-12-05 배포 뒤 첫 시험 완료.** 구독 1개 확인(Confirmed, 대기 0)을 읽기 전용으로 확인한 뒤 가장 영향이 적은 `VisualDictionaryApi-CleanupQueueAge` 하나만 시험했다(Api5xx 대신 이 경보를 쓴 이유: 정리 큐 경보라 사용자 요청과 무관). 경보 이력: 15:42:08 OK→ALARM과 SNS 동작 실행 성공, 15:43:27 ALARM→OK(지표가 정상이라 자동 복구, 약 80초)와 SNS 동작 실행 성공. 메일 도착은 운영자가 직접 확인한다. 다음 시험은 분기마다. GitHub 실패 알림 경로(두 번째 경로)는 7절 4번의 점검 주소 입력으로 같은 주기에 시험한다.
5. **오래된 BucketDeployment 로그 그룹 보관 기간.** `/aws/lambda/VisualDictionaryWeb-CustomCDKBucketDeployment…`(약 1.5MB, 무기한)은 CDK 스택이 만든 것이 아니라 Lambda가 자동으로 만든 그룹이라 이번 변경에서 설정하지 않았다(웹 스택을 건드리지 않기 위해). 콘솔: CloudWatch → 로그 그룹 → 해당 그룹 → 작업 → 보존 설정 편집 → 2주. 같은 효과의 명령은 `aws logs put-retention-policy --log-group-name <그룹 이름> --retention-in-days 14`(운영 설정을 바꾸는 명령이라 사용자 승인 뒤). **2026-12-13 처리: 사용자 승인으로 위 명령을 실행해 14일로 바꿨다(읽어서 확인).**
6. **월 1회 점검표(5분):** Actions 탭 `monitor` 최근 실행이 15분 간격으로 있는지(60일 비활동 확인) / 대시보드 경보 상태가 전부 OK인지 / `npm run check:aws` 통과와 "SNS 구독" 줄 / 확인되지 않은 5xx가 `5xx-list`에 쌓여 있는지.

## 12. 비용 추정 (월, 이 서비스 규모: 주 수십~수백 호출)

가격은 AWS 공식 CloudWatch 요금 페이지(미국 동부 기준, 서울은 약간 다를 수 있음) 기준 추정이고 실제 청구서와 대조하지 않았다.

| 항목 | 계산 | 월 비용 |
| --- | --- | --- |
| 경보 지표 | 경보 20개의 지표 합계 34개(기존 2 + 새 32). **수식 경보는 수식에 쓴 지표마다 청구**("Metric alarms incur costs for each metric that you list in the alarm metric expression"). 월 10개 무료 → 24개 × $0.10 | 약 $2.40 |
| SNS 이메일 | 월 1,000건 무료, 알림은 월 수십 건 이하 | $0 |
| 대시보드 1개 | 3개까지 무료(각 50지표까지) | $0 |
| 저장 쿼리 | 무료. Logs Insights 스캔은 로그가 월 수백 KB라 무료 5GB 안 | $0 |
| 로그 저장 | 변경 없음(14일 보관) | $0 추가 |
| GitHub Actions 정기 점검 | 공개 저장소의 표준 러너는 무료. 15분마다 약 3분 × 월 2,900회 ≈ 8,700분. (비공개 저장소면 월 2,000분 무료를 넘어 USD 단위 비용이 생긴다) | $0 |
| AWS Budgets | 예산 2개(기존 1 + 새 1)까지 무료 | $0 |
| **합계** | | **약 월 $2.4** (기존 대비 증가분) |

경보 지표 34개의 내역: 단일 지표 경보 15개(기존 2, API 2, Lambda 오류 4, Lambda 실행 시간 5, 정리 큐 나이 1, 고아 정리 멈춤 1) + 수식 경보의 지표 19개(Lambda 스로틀 5, DynamoDB 14: LearningRecord 오류 4·스로틀 4, RecentView 오류 3·스로틀 3). 이 합계는 `infra/test/monitoring.test.ts`가 고정한다(경보를 바꾸면 비용이 달라지므로 테스트가 실패해 이 절을 다시 보게 한다).

줄이는 방법(감지 범위와 맞바꾸기): Lambda 실행 시간 경보 중 Cleanup·OrphanSweep 2개 삭제(−$0.20), DynamoDB 스로틀 경보 2개 삭제(−$0.70, 온디맨드라 거의 안 걸린다), Lambda 스로틀 합산 경보 삭제(−$0.50). 계정 전체 월 10개 무료 한도가 이미 다른 경보에 쓰이고 있다면 위 계산은 달라진다(이 계정에는 이번 변경 전 경보가 2개뿐이었다).

## 13. 변경할 때 지킬 것

- 경보를 더하거나 빼면 `infra/test/monitoring.test.ts`(경보 20개), `scripts/check-aws.ts`(`EXPECTED_ALARMS`), 이 문서 4절·12절을 함께 고친다.
- 새 경보 이름은 `VisualDictionaryApi-` 접두사를 유지한다(CI 역할의 경보 읽기 범위가 `alarm:VisualDictionaryApi-*`다).
- **`check:aws`의 CI 호출 범위(2026-12-05 CI 실패로 정리).** CI 역할(`VisualDictionaryCi`)은 읽기 전용이고 이 점검을 위해 **넓히지 않는다**. 호출을 추가할 때는 아래를 지킨다.
  - **경보는 이름을 지정해 조회한다**(`describe-alarms --alarm-names <스택 리소스에서 얻은 20개>`). 접두 목록 조회(`--alarm-name-prefix`)는 `alarm:*` 권한이 필요해 CI 역할에서 AccessDenied였다(CI 47491214180).
  - CI에서 실행하는 호출은 전부 `infra/lib/ci-stack.ts`의 읽기 문장 안이다: CloudFormation(DescribeStacks·ListStackResources·DescribeChangeSet, `VisualDictionary*` 스택), API Gateway GET(이 API), DynamoDB(DescribeTable·DescribeTimeToLive), SQS GetQueueAttributes, CloudWatch DescribeAlarms, Lambda GetFunctionConfiguration, IAM(Lambda 역할의 ListAttachedRolePolicies·ListRolePolicies·GetRolePolicy), Logs DescribeLogGroups, CloudFront(GetDistributionConfig·DescribeFunction·GetResponseHeadersPolicy), Cognito(DescribeUserPool·DescribeUserPoolClient).
  - **로컬 전용(CI에서는 건너뛰고 "건너뜀" 줄을 출력):** ① SNS 주제 정책·구독 수(`sns:GetTopicAttributes`·`ListSubscriptionsByTopic`)·저장된 Logs Insights 쿼리(`logs:DescribeQueryDefinitions`)·대시보드(`cloudwatch:GetDashboard`) — 이 값들을 읽는 권한이 CI 역할에 없고, 구독 상태는 운영자 계정에서만 의미가 있다. ② 고아 정리 일정(`scheduler:GetSchedule`·`ListSchedules`, Scheduler 역할의 `iam:GetRole`) — CI 역할에 Scheduler 읽기가 없다. ③ CI 역할 자신의 신뢰·권한 검사(`iam:GetRole` 등) — CI 역할은 자기 역할을 읽지 않는다. 이 항목들은 로컬 `npm run check:aws`와 배포 직후 사람이 보는 결과로만 확인한다.
  - **점검 스크립트에 호출을 추가할 때는 `scripts/check-aws-calls.ts`의 표(CI 허용 `CI_CALLS` 또는 로컬 전용 `LOCAL_ONLY_CALLS`)에 분류해야 테스트(`scripts/check-aws-calls.test.ts`)가 통과한다.** 분류하지 않으면 `check-aws.ts`의 `aws()`가 던지고, CI에서 로컬 전용 호출에 닿아도 던진다. 테스트는 CI 허용 액션이 `ci-stack.ts` 정책에 있는지, 로컬 전용 액션이 정책에 없는지, 경보 접두 목록 조회를 쓰지 않는지도 확인한다.
  - 확인 방법: 읽기 전용 `aws iam simulate-principal-policy`(CI 역할 ARN, 액션, 리소스)로 허용 여부를 보되, **`logs:DescribeLogGroups`는 시뮬레이터가 항상 거부로 답한다(실제 CI에서는 통과)**. 그 항목은 CI 실행 로그의 "로그 보존" 줄로 확인한다.
- 기존 경보 2개(정리 DLQ, 고아 정리 오류)는 **이름을 새로 정하지 않는다**(이름은 만든 뒤 못 바꿔서 교체가 된다). 설명만 바꾼다.
- 경보 설명(`alarmDescription`)과 다른 AWS 리소스 설명은 영어(비ASCII가 있으면 `cdk diff`가 매번 변경을 낸다, 단위 테스트가 막는다).
- 배포는 API 스택 변경 세트의 Action·Replacement 표와 보안 diff를 확인한 뒤 "승인"을 받는다(`CLAUDE.md` 배포 승인 규칙). 스테이지(`DefaultStage`)가 변경 대상에 들어 있으면 이상 신호다(CH-90).
