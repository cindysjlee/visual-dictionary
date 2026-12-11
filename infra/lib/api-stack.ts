// 학습 진행·회원 탈퇴 API(6단계, FR-PRG, FR-AUTH-06, FR-DEP-03, NFR-01). docs/03 2.5
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, TimeZone, type StackProps } from "aws-cdk-lib";
import { Schedule, ScheduleExpression, ScheduleGroup, ScheduleTargetInput } from "aws-cdk-lib/aws-scheduler";
import { LambdaInvoke } from "aws-cdk-lib/aws-scheduler-targets";
import { HttpApi, HttpMethod, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Alarm, ComparisonOperator, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import type { IUserPool, IUserPoolClient } from "aws-cdk-lib/aws-cognito";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Queue } from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";
import { Monitoring } from "./monitoring.ts";

/** 스테이지 기본 요청 제한: 한 사람이 상세 페이지를 넘기며 내는 요청은 초당 몇 건이다. 과제 규모에서 넉넉하고, 반복 호출로 비용이 커지는 것을 막는다(docs/03) */
export const API_THROTTLE = { rateLimit: 10, burstLimit: 20 };
/** 정리 Lambda 시간 제한. 큐의 가시성 시간은 이것의 6배(AWS 권장) */
const CLEANUP_TIMEOUT = Duration.seconds(30);

export type ApiStackProps = StackProps & { userPool: IUserPool; client: IUserPoolClient; termIds: string[] };

export class ApiStack extends Stack {
  readonly api: HttpApi;
  /** CloudFront가 /api/*를 보낼 오리진 도메인 */
  readonly apiDomain: string;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    // 회원·용어 한 쌍에 기록 하나(키가 곧 제약). 탈퇴 표시도 같은 테이블의 termId "#deleted"(TTL 속성 ttl)
    const table = new Table(this, "LearningRecord", {
      partitionKey: { name: "userId", type: AttributeType.STRING },
      sortKey: { name: "termId", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
      // 시점 복구(PITR): 잘못된 삭제·덮어쓰기를 최근 35일 안의 한 시점으로 되돌린다(docs/13). 최근 본 용어 테이블은 30일 뒤 사라지는 임시 기록이라 켜지 않는다
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true, recoveryPeriodInDays: 35 },
    });

    // 최근 본 용어(7단계): 같은 키 구조, 다시 보면 덮어쓰고 30일 뒤 TTL로 사라진다
    const recent = new Table(this, "RecentView", {
      partitionKey: { name: "userId", type: AttributeType.STRING },
      sortKey: { name: "termId", type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // 탈퇴 정리: 실패하면 큐가 다시 보내고(가시성 시간 뒤), 5번 실패하면 DLQ(14일 보관)
    const dlq = new Queue(this, "CleanupDlq", { retentionPeriod: Duration.days(14), enforceSSL: true });
    const queue = new Queue(this, "CleanupQueue", {
      visibilityTimeout: Duration.seconds(CLEANUP_TIMEOUT.toSeconds() * 6),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 5 },
      enforceSSL: true,
    });
    const dlqAlarm = new Alarm(this, "CleanupDlqAlarm", {
      // 탈퇴 정리 실패가 DLQ에 쌓임(기록이 안 지워진 사용자가 있음). AWS 리소스 설명은 영어(CLAUDE.md)
      alarmDescription:
        "Scenario: withdrawal cleanup failed 5 times and landed in the DLQ: some users' records were not deleted. Look: CleanupFn log group (saved query VisualDictionaryApi/error-name-counts), then the DLQ messages; docs/03 withdrawal failure table. Runbook: docs/12-operations-monitoring.md.",
      metric: dlq.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5) }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    const entry = fileURLToPath(new URL("../../services/api/src/handlers.ts", import.meta.url));
    const fn = (name: string, handler: string, timeout = Duration.seconds(10)) =>
      new NodejsFunction(this, name, {
        entry,
        handler,
        runtime: Runtime.NODEJS_22_X,
        architecture: Architecture.ARM_64,
        memorySize: 256,
        timeout,
        // 로그는 14일만 보관한다. 토큰·이메일·본문은 남기지 않는다(handlers.ts)
        logGroup: new LogGroup(this, `${name}Logs`, { retention: RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY }),
        bundling: { minify: true, sourceMap: false }, // AWS SDK v3는 런타임에 있으므로 묶지 않는다(Node 22 기본)
        environment: { TABLE_NAME: table.tableName, ACTIVITY_TABLE_NAME: recent.tableName },
      });

    // 권한은 하는 일만큼만
    const progress = fn("ProgressFn", "progressHandler");
    progress.addEnvironment("TERM_IDS", props.termIds.join(","));
    table.grant(progress, "dynamodb:Query", "dynamodb:ConditionCheckItem", "dynamodb:PutItem");

    // 최근 본 용어: RecentView 조회·기록, 탈퇴 표시 확인(LearningRecord ConditionCheck)만
    const activity = fn("ActivityFn", "activityHandler");
    activity.addEnvironment("TERM_IDS", props.termIds.join(","));
    recent.grant(activity, "dynamodb:Query", "dynamodb:PutItem");
    table.grant(activity, "dynamodb:ConditionCheckItem", "dynamodb:GetItem"); // GetItem: 목록 조회 때 탈퇴 표시 하나만 읽는다

    const account = fn("AccountFn", "accountHandler");
    account.addEnvironment("QUEUE_URL", queue.queueUrl);
    account.addEnvironment("USER_POOL_ID", props.userPool.userPoolId);
    table.grant(account, "dynamodb:PutItem", "dynamodb:DeleteItem");
    queue.grantSendMessages(account);
    account.addToRolePolicy(new PolicyStatement({ actions: ["cognito-idp:AdminDeleteUser"], resources: [props.userPool.userPoolArn] }));

    const cleanup = fn("CleanupFn", "cleanupHandler", CLEANUP_TIMEOUT);
    cleanup.addEnvironment("USER_POOL_ID", props.userPool.userPoolId);
    table.grant(cleanup, "dynamodb:Query", "dynamodb:BatchWriteItem");
    recent.grant(cleanup, "dynamodb:Query", "dynamodb:BatchWriteItem");
    cleanup.addToRolePolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [props.userPool.userPoolArn] }));
    cleanup.addEventSource(new SqsEventSource(queue, { batchSize: 1, reportBatchItemFailures: true }));

    // 고아 기록 정리(하루 한 번): Cognito에서 직접 지운 사용자의 기록을 찾아 위 정리 큐에 넣는다. 읽기(Scan·ListUsers)와 큐 넣기만, 삭제 권한 없음(docs/03)
    const sweep = fn("OrphanSweepFn", "orphanSweepHandler", Duration.minutes(1));
    sweep.addEnvironment("USER_POOL_ID", props.userPool.userPoolId);
    sweep.addEnvironment("QUEUE_URL", queue.queueUrl);
    table.grant(sweep, "dynamodb:Scan");
    recent.grant(sweep, "dynamodb:Scan");
    queue.grantSendMessages(sweep);
    sweep.addToRolePolicy(new PolicyStatement({ actions: ["cognito-idp:ListUsers"], resources: [props.userPool.userPoolArn] }));
    // 이 프로젝트 전용 일정 그룹: Scheduler 역할의 신뢰 조건(aws:SourceArn)이 계정 전체 default 그룹이 아니라 이 그룹으로 좁혀진다
    const scheduleGroup = new ScheduleGroup(this, "Schedules", { scheduleGroupName: "visual-dictionary", removalPolicy: RemovalPolicy.DESTROY });
    // 논리 ID를 바꿔 새 그룹에 새 일정을 만들고 default 그룹의 예전 일정은 지운다(그룹 변경을 제자리 수정으로 하면 Scheduler가 NotFound로 실패)
    new Schedule(this, "OrphanSweepSchedule", {
      scheduleGroup,
      description: "Daily orphan record sweep: records of users deleted directly in Cognito go to the cleanup queue",
      schedule: ScheduleExpression.cron({ minute: "0", hour: "3", timeZone: TimeZone.ASIA_SEOUL }),
      target: new LambdaInvoke(sweep, { input: ScheduleTargetInput.fromObject({}), retryAttempts: 2 }),
    });
    // 안전장치(목록 비어 있음·20명 초과)나 오류로 멈추면 Lambda 오류로 알린다
    const sweepAlarm = new Alarm(this, "OrphanSweepErrorsAlarm", {
      alarmDescription:
        "Scenario: the daily orphan sweep failed or stopped by a safety check (empty user list or more than 20 orphans). Look: OrphanSweepFn log group, saved query VisualDictionaryApi/error-name-counts; docs/03 orphan cleanup. Runbook: docs/12-operations-monitoring.md.",
      metric: sweep.metricErrors({ period: Duration.hours(1) }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // HTTP API: 모든 경로에 JWT 인가(Cognito 발급자 + 웹 클라이언트). CloudFront /api/*에서 같은 출처로 부르므로 CORS 없음
    const authorizer = new HttpJwtAuthorizer("CognitoJwt", `https://cognito-idp.${this.region}.amazonaws.com/${props.userPool.userPoolId}`, {
      jwtAudience: [props.client.userPoolClientId],
    });
    this.api = new HttpApi(this, "Api", { createDefaultStage: false });
    // 요청 제한은 스테이지 기본(초당 10·버스트 20) 하나뿐이다. 경로별 RouteSettings는 두지 않는다: 스테이지가 라우트보다 먼저 갱신되면 "그 키의 라우트가 없다"(404)로 실패하고 롤백도 실패했다(2026-11-30, CH-90)
    new HttpStage(this, "DefaultStage", { httpApi: this.api, autoDeploy: true, throttle: API_THROTTLE });
    const progressIntegration = new HttpLambdaIntegration("ProgressIntegration", progress);
    this.api.addRoutes({ path: "/api/progress", methods: [HttpMethod.GET], integration: progressIntegration, authorizer });
    this.api.addRoutes({ path: "/api/progress/{termId}", methods: [HttpMethod.PUT], integration: progressIntegration, authorizer });
    // 퀴즈·노트(docs/11): 같은 ProgressFn·같은 통합. 권한·환경 변수·테이블은 그대로, 라우트와 호출 권한만 늘어난다
    this.api.addRoutes({ path: "/api/quiz/{termId}", methods: [HttpMethod.PUT], integration: progressIntegration, authorizer });
    this.api.addRoutes({ path: "/api/notes/{termId}", methods: [HttpMethod.GET, HttpMethod.PUT], integration: progressIntegration, authorizer });
    const activityIntegration = new HttpLambdaIntegration("ActivityIntegration", activity);
    this.api.addRoutes({ path: "/api/activity", methods: [HttpMethod.GET], integration: activityIntegration, authorizer });
    this.api.addRoutes({ path: "/api/activity/{termId}", methods: [HttpMethod.PUT], integration: activityIntegration, authorizer });
    this.api.addRoutes({ path: "/api/account", methods: [HttpMethod.DELETE], integration: new HttpLambdaIntegration("AccountIntegration", account), authorizer });

    // 운영 감시(docs/12): 경보 + SNS 주제(구독은 운영자가 콘솔에서) + 저장 쿼리 + 대시보드. 스테이지·라우트·기존 리소스는 건드리지 않는다
    new Monitoring(this, "Monitoring", {
      api: this.api,
      tables: { learning: table, recent },
      queue,
      dlq,
      existingAlarms: [dlqAlarm, sweepAlarm],
      fns: { progress, activity, account, cleanup, sweep },
    });

    this.apiDomain = `${this.api.apiId}.execute-api.${this.region}.amazonaws.com`;
    new CfnOutput(this, "ApiDomain", { value: this.apiDomain });
    new CfnOutput(this, "TableName", { value: table.tableName });
    new CfnOutput(this, "ActivityTableName", { value: recent.tableName });
    new CfnOutput(this, "CleanupDlqUrl", { value: dlq.queueUrl });
  }
}
