// 운영 감시(docs/12) 단위 테스트: 경보가 모두 SNS 동작을 가짐, 구독·이메일 주소 없음, 스테이지·라우트·기존 리소스는 그대로, 평가 방식·FILL·개인정보 없는 쿼리
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { ApiStack } from "../lib/api-stack.ts";
import { AuthStack } from "../lib/auth-stack.ts";
import { ALARM_PREFIX, DASHBOARD_NAME, SAVED_QUERIES } from "../lib/monitoring.ts";
import { nonAscii } from "./non-ascii.ts";

const app = new App({ context: { "aws:cdk:bundling-stacks": [] } });
const env = { region: "ap-northeast-2" };
const auth = new AuthStack(app, "Auth", { env });
const t = Template.fromStack(new ApiStack(app, "Api", { env, userPool: auth.userPool, client: auth.client, termIds: ["csrf", "xss"] }));
const json = JSON.stringify(t.toJSON());

type Alarm = {
  Properties: {
    AlarmName?: string;
    AlarmDescription: string;
    AlarmActions?: unknown[];
    OKActions?: unknown[];
    ComparisonOperator: string;
    EvaluationPeriods: number;
    DatapointsToAlarm?: number;
    Threshold: number;
    TreatMissingData?: string;
    MetricName?: string;
    Namespace?: string;
    Metrics?: { Expression?: string; Id: string; MetricStat?: { Metric: { MetricName: string; Namespace: string } } }[];
  };
};
const alarms = Object.entries(t.findResources("AWS::CloudWatch::Alarm")) as [string, Alarm][];
const byName = (name: string) => alarms.find(([, a]) => a.Properties.AlarmName === `${ALARM_PREFIX}${name}`)?.[1].Properties;

describe("SNS 주제와 알림 동작", () => {
  it("주제는 하나, 구독은 없다(운영자가 콘솔에서 구독한다)", () => {
    t.resourceCountIs("AWS::SNS::Topic", 1);
    t.resourceCountIs("AWS::SNS::Subscription", 0);
    t.hasResourceProperties("AWS::SNS::Topic", { TopicName: "visual-dictionary-ops-alarms" });
  });

  it("이메일 주소 모양의 문자열이 템플릿에 없다(공개 저장소)", () => {
    expect(json).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/);
    expect(json).not.toContain('"Protocol":"email');
  });

  it("경보 20개 모두 ALARM·OK 알림 동작이 같은 주제 하나다(기존 2개 포함)", () => {
    expect(alarms).toHaveLength(20);
    const [topicId] = Object.keys(t.findResources("AWS::SNS::Topic"));
    for (const [id, a] of alarms) {
      expect(a.Properties.AlarmActions, id).toHaveLength(1);
      expect(a.Properties.OKActions, id).toHaveLength(1);
      expect(JSON.stringify(a.Properties.AlarmActions), id).toContain(topicId);
      expect(JSON.stringify(a.Properties.OKActions), id).toContain(topicId);
    }
  });

  it("토픽 정책: 이 계정의 CloudWatch 경보만 게시할 수 있고, SSL이 아니면 거부한다", () => {
    t.hasResourceProperties("AWS::SNS::TopicPolicy", {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Sid: "AllowCloudWatchAlarms", Effect: "Allow", Action: "sns:Publish", Principal: { Service: "cloudwatch.amazonaws.com" } })]) },
    });
    t.hasResourceProperties("AWS::SNS::TopicPolicy", {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Effect: "Deny", Condition: { Bool: { "aws:SecureTransport": "false" } } })]) },
    });
    const allow = (Object.values(t.findResources("AWS::SNS::TopicPolicy"))[0]!.Properties.PolicyDocument.Statement as { Sid?: string; Condition?: Record<string, unknown> }[]).find((s) => s.Sid === "AllowCloudWatchAlarms")!;
    expect(Object.keys(allow.Condition!).sort()).toEqual(["ArnLike", "StringEquals"]); // 계정·경보 ARN 조건 없이 열지 않는다
  });
});

describe("경보 정의", () => {
  it("이름은 VisualDictionaryApi- 접두사(CI 역할의 경보 읽기 범위), 설명은 시나리오·볼 곳·런북", () => {
    const names = alarms.map(([, a]) => a.Properties.AlarmName).filter((n): n is string => !!n);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBe(18); // 새 경보 18개(기존 2개는 이름을 직접 정하지 않아 논리 ID 그대로)
    for (const n of names) expect(n.startsWith(ALARM_PREFIX)).toBe(true);
    for (const [id, a] of alarms) {
      expect(a.Properties.AlarmDescription, id).toMatch(/Scenario: /);
      expect(a.Properties.AlarmDescription, id).toMatch(/Look: /);
      expect(a.Properties.AlarmDescription, id).toMatch(/docs\/12-operations-monitoring\.md/);
      expect(a.Properties.AlarmDescription.length, id).toBeLessThanOrEqual(1024);
    }
  });

  it("API: 5xx(건수 ≥1, 3 중 2)와 지연 p95. 4xx(429·409)는 경보 대상이 아니다", () => {
    const a = byName("Api5xx")!;
    expect([a.Namespace, a.MetricName, a.EvaluationPeriods, a.DatapointsToAlarm]).toEqual(["AWS/ApiGateway", "5xx", 3, 2]);
    const lat = byName("ApiLatencyP95")!;
    expect([lat.MetricName, lat.EvaluationPeriods, lat.DatapointsToAlarm]).toEqual(["Latency", 3, 2]);
    const apiMetricNames = alarms.filter(([, x]) => x.Properties.Namespace === "AWS/ApiGateway").map(([, x]) => x.Properties.MetricName);
    expect(apiMetricNames.sort()).toEqual(["5xx", "Latency"]);
  });

  it("Lambda: 오류(고아 정리는 기존 경보), 실행 시간 80%, 스로틀. 자주 도는 함수는 3 중 2, 드문 함수는 1 중 1", () => {
    for (const fn of ["Progress", "Activity"]) {
      expect([byName(`${fn}FnErrors`)!.EvaluationPeriods, byName(`${fn}FnErrors`)!.DatapointsToAlarm], fn).toEqual([3, 2]);
    }
    for (const fn of ["Account", "Cleanup"]) {
      expect([byName(`${fn}FnErrors`)!.EvaluationPeriods, byName(`${fn}FnErrors`)!.DatapointsToAlarm], fn).toEqual([1, 1]);
    }
    expect(byName("OrphanSweepFnErrors")).toBeUndefined(); // 기존 OrphanSweepErrorsAlarm과 겹치지 않는다
    // 시간 제한의 80%: 10초 → 8000 ms, 정리 30초 → 24000, 고아 정리 60초 → 48000
    const thresholds = Object.fromEntries(["Progress", "Activity", "Account", "Cleanup", "OrphanSweep"].map((fn) => [fn, byName(`${fn}FnDuration80`)!.Threshold]));
    expect(thresholds).toEqual({ Progress: 8000, Activity: 8000, Account: 8000, Cleanup: 24000, OrphanSweep: 48000 });
    expect(byName("LambdaThrottles")!.Metrics!.filter((m) => m.MetricStat).length).toBe(5);
  });

  it("DynamoDB: 두 테이블의 SystemErrors·ThrottledRequests는 연산별 지표를 FILL로 합친 수식(FILL이 없으면 한 번도 안 난 연산 때문에 경보가 비어 영영 안 울린다)", () => {
    for (const name of ["LearningRecordSystemErrors", "LearningRecordThrottles", "RecentViewSystemErrors", "RecentViewThrottles"]) {
      const a = byName(name)!;
      const expr = a.Metrics!.find((m) => m.Expression)!.Expression!;
      const parts = a.Metrics!.filter((m) => m.MetricStat);
      const prefix = expr.slice("FILL(".length, expr.indexOf("0,0)")); // 수식마다 붙인 지표 ID 접두사
      expect(expr, name).toBe(parts.map((_, i) => `FILL(${prefix}${i},0)`).join("+"));
      expect(parts.every((m) => m.MetricStat!.Metric.Namespace === "AWS/DynamoDB"), name).toBe(true);
    }
    expect(byName("LearningRecordSystemErrors")!.Metrics!.filter((m) => m.MetricStat)).toHaveLength(4);
    expect(byName("RecentViewSystemErrors")!.Metrics!.filter((m) => m.MetricStat)).toHaveLength(3);
  });

  it("정리 큐 정체(가장 오래된 메시지 ≥600초)와 고아 정리 멈춤(26시간 호출 없음, 데이터 없음도 문제)", () => {
    const q = byName("CleanupQueueAge")!;
    expect([q.Namespace, q.MetricName, q.Threshold]).toEqual(["AWS/SQS", "ApproximateAgeOfOldestMessage", 600]);
    const n = byName("OrphanSweepNotRun")!;
    expect([n.Namespace, n.MetricName, n.ComparisonOperator, n.EvaluationPeriods, n.DatapointsToAlarm, n.TreatMissingData]).toEqual([
      "AWS/Lambda",
      "Invocations",
      "LessThanThreshold",
      26,
      26,
      "breaching",
    ]);
  });
});

describe("비용(docs/12 12절): 경보 지표 합계", () => {
  it("경보가 청구되는 지표는 34개다(수식 경보는 수식에 쓴 지표마다 청구). 바꾸면 docs/12 12절의 월 비용 추정을 다시 계산한다", () => {
    const count = alarms.reduce((n, [, a]) => n + (a.Properties.Metrics ? a.Properties.Metrics.filter((m) => m.MetricStat).length : 1), 0);
    expect(count).toBe(34);
  });
});

describe("저장 쿼리·대시보드", () => {
  it("저장된 Logs Insights 쿼리 3개: 5xx 목록, 라우트별 상태, 오류 이름. 사용자 식별자·본문 필드를 읽지 않는다", () => {
    t.resourceCountIs("AWS::Logs::QueryDefinition", 3);
    const defs = Object.values(t.findResources("AWS::Logs::QueryDefinition")).map((d) => d.Properties as { Name: string; QueryString: string; LogGroupNames: unknown[] });
    expect(defs.map((d) => d.Name).sort()).toEqual([...SAVED_QUERIES].sort());
    for (const d of defs) {
      expect(d.LogGroupNames).toHaveLength(5);
      expect(d.QueryString).not.toMatch(/userId|sub\b|email|body|text|note/i);
      expect(d.QueryString).toMatch(/route/);
    }
  });

  it("대시보드 1개(무료 범위)", () => {
    t.resourceCountIs("AWS::CloudWatch::Dashboard", 1);
    t.hasResourceProperties("AWS::CloudWatch::Dashboard", { DashboardName: DASHBOARD_NAME });
  });
});

describe("기존 리소스는 그대로(스테이지·라우트·테이블·함수·로그·큐)", () => {
  it("스테이지는 기본 요청 제한뿐이고 새 경보·대시보드와 얽히지 않는다", () => {
    const [stage] = Object.values(t.findResources("AWS::ApiGatewayV2::Stage"));
    expect(Object.keys(stage!.Properties).sort()).toEqual(["ApiId", "AutoDeploy", "DefaultRouteSettings", "StageName"]);
    expect(stage!.DependsOn).toBeUndefined();
    expect(JSON.stringify(stage)).not.toMatch(/Alarm|Dashboard|Topic/);
  });

  it("리소스 개수: 라우트 8, 함수 5, 테이블 2, 큐 2, 로그 그룹 5(모두 14일), 일정 1", () => {
    t.resourceCountIs("AWS::ApiGatewayV2::Route", 8);
    t.resourceCountIs("AWS::Lambda::Function", 5);
    t.resourceCountIs("AWS::DynamoDB::Table", 2);
    t.resourceCountIs("AWS::SQS::Queue", 2);
    t.resourceCountIs("AWS::Logs::LogGroup", 5);
    t.allResourcesProperties("AWS::Logs::LogGroup", { RetentionInDays: 14 });
    t.resourceCountIs("AWS::Scheduler::Schedule", 1);
  });

  it("새 리소스는 IAM 역할을 늘리지 않고 토픽 정책 하나만 더한다", () => {
    t.resourceCountIs("AWS::IAM::Role", 6); // 함수 5 + Scheduler 역할
    t.resourceCountIs("AWS::SNS::TopicPolicy", 1);
  });

  it("기존 경보 둘의 논리 ID가 그대로이고 이름을 새로 정하지 않는다(제자리 수정: 교체 없음)", () => {
    const ids = alarms.map(([id]) => id);
    expect(ids.some((id) => id.startsWith("CleanupDlqAlarm"))).toBe(true);
    expect(ids.some((id) => id.startsWith("OrphanSweepErrorsAlarm"))).toBe(true);
    for (const prefix of ["CleanupDlqAlarm", "OrphanSweepErrorsAlarm"]) {
      expect(alarms.find(([id]) => id.startsWith(prefix))![1].Properties.AlarmName, prefix).toBeUndefined();
    }
  });
});

describe("AWS 리소스 설명은 영어(CLAUDE.md)", () => {
  it("템플릿에 비ASCII 문자열이 없다", () => {
    expect(nonAscii(t)).toEqual({});
  });
});
