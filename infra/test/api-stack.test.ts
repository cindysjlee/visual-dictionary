import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { nonAscii } from "./non-ascii.ts";
import { API_THROTTLE, ApiStack } from "../lib/api-stack.ts";

/** 퀴즈·노트 라우트(Q3) */
const QUIZ_NOTE_ROUTES = ["PUT /api/quiz/{termId}", "GET /api/notes/{termId}", "PUT /api/notes/{termId}"] as const;
import { AuthStack } from "../lib/auth-stack.ts";

// 번들링(esbuild)은 건너뛴다: 설정 값만 본다
const app = new App({ context: { "aws:cdk:bundling-stacks": [] } });
const env = { region: "ap-northeast-2" };
const auth = new AuthStack(app, "Auth", { env });
const t = Template.fromStack(new ApiStack(app, "Api", { env, userPool: auth.userPool, client: auth.client, termIds: ["csrf", "xss"] }));

/** 역할 이름(로지컬 ID 접두사)으로 그 Lambda가 가진 정책 문장의 Action 목록 */
function actionsOf(fnPrefix: string): string[] {
  const roles = Object.keys(t.findResources("AWS::IAM::Role")).filter((id) => id.startsWith(fnPrefix));
  const policies = Object.values(t.findResources("AWS::IAM::Policy")).filter((p) =>
    (p.Properties.Roles as { Ref: string }[]).some((r) => roles.includes(r.Ref)),
  );
  return policies.flatMap((p) => (p.Properties.PolicyDocument.Statement as { Action: string | string[] }[]).flatMap((s) => [s.Action].flat())).sort();
}

describe("ApiStack", () => {
  it("테이블 2개(학습 기록·최근 본 용어): PK userId·SK termId, 요청당 과금, TTL ttl, 삭제 보호, 스택을 지워도 남음", () => {
    t.resourceCountIs("AWS::DynamoDB::Table", 2);
    t.allResources("AWS::DynamoDB::Table", { DeletionPolicy: "Retain", UpdateReplacePolicy: "Retain" });
    t.hasResource("AWS::DynamoDB::Table", {
      Properties: Match.objectLike({
        KeySchema: [
          { AttributeName: "userId", KeyType: "HASH" },
          { AttributeName: "termId", KeyType: "RANGE" },
        ],
        BillingMode: "PAY_PER_REQUEST",
        TimeToLiveSpecification: { AttributeName: "ttl", Enabled: true },
        DeletionProtectionEnabled: true,
      }),
      DeletionPolicy: "Retain",
    });
  });

  it("학습 기록 테이블만 시점 복구(PITR)가 켜져 있다(최근 본 용어는 임시 기록)", () => {
    const tables = Object.values(t.findResources("AWS::DynamoDB::Table")) as { Properties: { TimeToLiveSpecification?: unknown; PointInTimeRecoverySpecification?: { PointInTimeRecoveryEnabled: boolean; RecoveryPeriodInDays?: number } } }[];
    const withPitr = tables.filter((x) => x.Properties.PointInTimeRecoverySpecification?.PointInTimeRecoveryEnabled === true);
    expect(withPitr).toHaveLength(1);
    expect(withPitr[0]!.Properties.PointInTimeRecoverySpecification!.RecoveryPeriodInDays).toBe(35);
  });

  it("모든 경로에 JWT 인가(Cognito 발급자, 웹 클라이언트 대상)", () => {
    t.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
      IdentitySource: ["$request.header.Authorization"],
      JwtConfiguration: { Audience: [Match.anyValue()], Issuer: Match.anyValue() },
    });
    const routes = Object.values(t.findResources("AWS::ApiGatewayV2::Route"));
    expect(routes.map((r) => r.Properties.RouteKey).sort()).toEqual([
      "DELETE /api/account",
      "GET /api/activity",
      "GET /api/notes/{termId}",
      "GET /api/progress",
      "PUT /api/activity/{termId}",
      "PUT /api/notes/{termId}",
      "PUT /api/progress/{termId}",
      "PUT /api/quiz/{termId}",
    ]);
    for (const r of routes) expect(r.Properties.AuthorizationType).toBe("JWT");
  });

  it("스테이지 기본 요청 제한: 초당 10, 버스트 20", () => {
    expect(API_THROTTLE).toEqual({ rateLimit: 10, burstLimit: 20 });
    t.hasResourceProperties("AWS::ApiGatewayV2::Stage", {
      StageName: "$default",
      AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingRateLimit: 10, ThrottlingBurstLimit: 20 },
    });
  });

  it("퀴즈·노트 경로(Q3): 라우트 3개와 그 호출 권한 3개만 늘고, 같은 ProgressFn·같은 통합을 쓴다", () => {
    t.resourceCountIs("AWS::ApiGatewayV2::Route", 8); // 기존 5 + 새 3
    t.resourceCountIs("AWS::ApiGatewayV2::Integration", 3); // 진행·최근 본 용어·계정: 새 통합은 없다(진행 통합 재사용)
    const perms = Object.values(t.findResources("AWS::Lambda::Permission")).filter((p) => p.Properties.Principal === "apigateway.amazonaws.com");
    expect(perms).toHaveLength(8); // 라우트마다 하나(기존 5 + 새 3)
    // 새 라우트의 대상은 진행 통합(ProgressFn)이다
    const routes = Object.values(t.findResources("AWS::ApiGatewayV2::Route"));
    const target = (key: string) => JSON.stringify(routes.find((r) => r.Properties.RouteKey === key)!.Properties.Target);
    for (const key of QUIZ_NOTE_ROUTES) expect(target(key)).toBe(target("GET /api/progress"));
  });

  // 2026-11-30 배포 실패(CH-90)의 재발 방지: 스테이지에 경로별 RouteSettings를 넣었더니, 스테이지가 새 라우트보다 먼저 갱신되어 "그 키의 라우트가 없다"(404)로 실패하고 롤백도 실패했다.
  // 변경 세트와 템플릿 단위 테스트는 이 순서 문제를 잡지 못했으므로, 스테이지가 새 라우트와 얽히지 않음을 템플릿에서 직접 고정한다
  it("스테이지는 기본 요청 제한뿐: RouteSettings가 없고, 새 라우트가 스테이지 변경을 만들지 않는다(스테이지에 라우트 키·의존 없음)", () => {
    const [stage] = Object.values(t.findResources("AWS::ApiGatewayV2::Stage"));
    expect(Object.keys(stage!.Properties).sort()).toEqual(["ApiId", "AutoDeploy", "DefaultRouteSettings", "StageName"]); // RouteSettings 없음
    expect(stage!.Properties.DefaultRouteSettings).toEqual({ ThrottlingBurstLimit: 20, ThrottlingRateLimit: 10 });
    expect(stage!.DependsOn).toBeUndefined();
    const text = JSON.stringify(stage);
    for (const key of QUIZ_NOTE_ROUTES) expect(text).not.toContain(key.split(" ")[1]!); // 새 라우트의 경로가 스테이지 정의에 나오지 않는다
    // 라우트도 스테이지를 참조하지 않는다
    for (const r of Object.values(t.findResources("AWS::ApiGatewayV2::Route"))) expect(JSON.stringify(r)).not.toContain("DefaultStage");
  });

  it("테이블·함수·환경 변수·권한은 그대로: ProgressFn은 테이블 2개 이름과 공개 용어 목록뿐, 함수 5개, 큐 2개", () => {
    t.resourceCountIs("AWS::DynamoDB::Table", 2);
    t.resourceCountIs("AWS::Lambda::Function", 5); // Progress·Activity·Account·Cleanup·OrphanSweep
    const progressFn = Object.entries(t.findResources("AWS::Lambda::Function")).find(([id]) => id.startsWith("ProgressFn"))![1];
    expect(Object.keys(progressFn.Properties.Environment.Variables).sort()).toEqual(["ACTIVITY_TABLE_NAME", "TABLE_NAME", "TERM_IDS"]);
    // GetItem·DeleteItem을 쓰지 않게 설계했다(노트 읽기는 Query 두 개, 비우기는 빈 노트 저장)
    expect(actionsOf("ProgressFn")).toEqual(["dynamodb:ConditionCheckItem", "dynamodb:PutItem", "dynamodb:Query"]);
  });

  it("정리 큐: 5번 실패하면 DLQ(14일 보관), DLQ 알람", () => {
    t.hasResourceProperties("AWS::SQS::Queue", { RedrivePolicy: { maxReceiveCount: 5, deadLetterTargetArn: Match.anyValue() }, VisibilityTimeout: 180 });
    t.hasResourceProperties("AWS::SQS::Queue", { MessageRetentionPeriod: 14 * 24 * 3600 });
    t.hasResourceProperties("AWS::Lambda::EventSourceMapping", { BatchSize: 1, FunctionResponseTypes: ["ReportBatchItemFailures"] });
    t.hasResourceProperties("AWS::CloudWatch::Alarm", { Namespace: "AWS/SQS", MetricName: "ApproximateNumberOfMessagesVisible", Threshold: 1 }); // DLQ 경보(운영 감시 경보는 monitoring.test.ts)
  });

  it("Lambda: Node 22·ARM, 로그 14일", () => {
    t.resourceCountIs("AWS::Lambda::Function", 5);
    t.allResourcesProperties("AWS::Lambda::Function", { Runtime: "nodejs22.x", Architectures: ["arm64"] });
    t.resourceCountIs("AWS::Logs::LogGroup", 5);
    t.allResourcesProperties("AWS::Logs::LogGroup", { RetentionInDays: 14 });
  });

  it("권한은 하는 일만큼: 진행은 테이블 읽기·조건·쓰기, 탈퇴는 표시·큐·Cognito 삭제, 정리는 조회·일괄 삭제·Cognito 조회", () => {
    expect(actionsOf("ProgressFn")).toEqual(["dynamodb:ConditionCheckItem", "dynamodb:PutItem", "dynamodb:Query"]);
    expect(actionsOf("AccountFn")).toEqual(["cognito-idp:AdminDeleteUser", "dynamodb:DeleteItem", "dynamodb:PutItem", "sqs:GetQueueAttributes", "sqs:GetQueueUrl", "sqs:SendMessage"]);
    expect(actionsOf("CleanupFn")).toEqual(
      expect.arrayContaining(["cognito-idp:AdminGetUser", "dynamodb:BatchWriteItem", "dynamodb:Query", "sqs:ReceiveMessage", "sqs:DeleteMessage"]),
    );
    expect(actionsOf("CleanupFn")).not.toContain("cognito-idp:AdminDeleteUser");
    expect(actionsOf("ProgressFn")).not.toContain("dynamodb:DeleteItem");
    expect(actionsOf("ActivityFn")).toEqual(["dynamodb:ConditionCheckItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"]);
  });

  it("고아 기록 정리: 읽기(Scan·ListUsers)와 정리 큐 넣기만, 삭제 권한 없음, 매일 03:00(서울), Scheduler 역할은 이 함수 호출만", () => {
    // Scan은 테이블마다 한 문장(두 테이블 ARN만)
    expect([...new Set(actionsOf("OrphanSweepFn"))]).toEqual(["cognito-idp:ListUsers", "dynamodb:Scan", "sqs:GetQueueAttributes", "sqs:GetQueueUrl", "sqs:SendMessage"]);
    for (const a of actionsOf("OrphanSweepFn")) expect(a).not.toMatch(/Delete|BatchWrite|Put|Update|\*/);
    t.hasResourceProperties("AWS::Scheduler::Schedule", {
      ScheduleExpression: "cron(0 3 * * ? *)",
      ScheduleExpressionTimezone: "Asia/Seoul",
      State: "ENABLED",
      Target: Match.objectLike({ Input: "{}" }),
    });
    const schedulerStatements = Object.values(t.findResources("AWS::IAM::Policy"))
      .filter((p) => JSON.stringify(p.Properties.Roles).includes("SchedulerRole"))
      .flatMap((p) => p.Properties.PolicyDocument.Statement as { Action: string | string[]; Resource: unknown }[]);
    expect(schedulerStatements.flatMap((s) => [s.Action].flat())).toEqual(["lambda:InvokeFunction"]);
    expect(JSON.stringify(schedulerStatements)).toContain("OrphanSweepFn");
    // 신뢰: 이 프로젝트 전용 일정 그룹의 일정만(default 그룹 아님)
    t.hasResourceProperties("AWS::Scheduler::ScheduleGroup", { Name: "visual-dictionary" });
    t.hasResourceProperties("AWS::Scheduler::Schedule", { GroupName: Match.anyValue() });
    const trust = Object.entries(t.findResources("AWS::IAM::Role")).find(([id]) => id.startsWith("SchedulerRole"))![1].Properties.AssumeRolePolicyDocument.Statement;
    const sourceArn = JSON.stringify(trust.map((s: { Condition: { StringEquals: Record<string, unknown> } }) => s.Condition.StringEquals["aws:SourceArn"]));
    expect(sourceArn).toContain("Schedules"); // 그룹 리소스의 Arn 참조
    expect(sourceArn).not.toContain("schedule-group/default");
  });
});

describe("AWS 리소스 설명은 영어(CLAUDE.md)", () => {
  it("템플릿에 비ASCII 문자열이 없다(cdk diff 비ASCII 생략 방지)", () => {
    expect(nonAscii(t)).toEqual({});
  });
});
