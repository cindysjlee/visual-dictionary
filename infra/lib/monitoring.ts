// 운영 감시(docs/12): SNS 주제 + 경보 + 저장된 Logs Insights 쿼리 + 대시보드. API 스택 안에서 만든다.
// - 구독(이메일 등)은 코드에 두지 않는다: 공개 저장소라 주소를 적지 않고, 운영자가 콘솔에서 직접 구독한다
// - 평가 방식: 자주 반복될 수 있는 오류(API 5xx·지연, Progress·Activity, DynamoDB)는 5분 단위 "3 중 2"로 일시 오류를 거른다.
//   한 번만 일어나도 의미 있는 사건(DLQ, 정리 큐 정체, 정리 일정 멈춤, 탈퇴·정리 함수 오류)은 "1 중 1"
// - AWS 리소스 설명은 영어(CLAUDE.md). 경보 설명에는 시나리오와 볼 곳을 적어 알림 메일만 봐도 무엇을 할지 알 수 있게 한다
import { ArnFormat, Duration, Stack } from "aws-cdk-lib";
import type { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Alarm, AlarmStatusWidget, ComparisonOperator, Dashboard, GraphWidget, MathExpression, Metric, TreatMissingData, type IMetric } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import type { Table } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import type { Function as LambdaFunction } from "aws-cdk-lib/aws-lambda";
import { CfnQueryDefinition } from "aws-cdk-lib/aws-logs";
import { Topic } from "aws-cdk-lib/aws-sns";
import type { Queue } from "aws-cdk-lib/aws-sqs";
import { Construct } from "constructs";

/** 경보·대시보드 이름 접두사. CI 역할의 경보 읽기 범위(VisualDictionaryApi-*)와 같다 */
export const ALARM_PREFIX = "VisualDictionaryApi-";
export const DASHBOARD_NAME = "VisualDictionaryApi-ops";
/** 저장된 Logs Insights 쿼리 이름(콘솔: CloudWatch → Logs Insights → 저장된 쿼리 → 폴더 VisualDictionaryApi) */
export const SAVED_QUERIES = ["VisualDictionaryApi/5xx-list", "VisualDictionaryApi/route-status-counts", "VisualDictionaryApi/error-name-counts"] as const;
const RUNBOOK = "docs/12-operations-monitoring.md";
const FIVE_MIN = Duration.minutes(5);

export type MonitoringProps = {
  api: HttpApi;
  tables: { learning: Table; recent: Table };
  queue: Queue;
  dlq: Queue;
  /** 이미 있는 경보(정리 DLQ, 고아 정리 오류): 같은 주제에 연결만 한다 */
  existingAlarms: Alarm[];
  fns: { progress: LambdaFunction; activity: LambdaFunction; account: LambdaFunction; cleanup: LambdaFunction; sweep: LambdaFunction };
};

/** 연산별 지표를 더한다. 한 번도 안 난 연산은 지표가 아예 없어서 FILL(…,0)이 없으면 합 전체가 비어 경보가 영영 안 울린다(읽기 전용 get-metric-data로 확인) */
function sumFilled(idPrefix: string, label: string, metrics: Metric[]): MathExpression {
  // 같은 그래프에 수식이 둘 이상 들어가면 내부 지표 ID가 겹치면 안 되므로 수식마다 접두사를 붙인다
  return new MathExpression({
    expression: metrics.map((_, i) => `FILL(${idPrefix}${i},0)`).join("+"),
    usingMetrics: Object.fromEntries(metrics.map((m, i) => [`${idPrefix}${i}`, m])),
    period: FIVE_MIN,
    label,
  });
}

const ddbMetric = (table: Table, metricName: "SystemErrors" | "ThrottledRequests", operation: string) =>
  new Metric({ namespace: "AWS/DynamoDB", metricName, dimensionsMap: { TableName: table.tableName, Operation: operation }, statistic: "Sum", period: FIVE_MIN });

/** 사용자 요청 경로에서 쓰는 연산만 본다. 정리·고아 점검(Scan·BatchWrite·Delete)의 실패는 Lambda 오류·DLQ·고아 정리 경보가 잡는다 */
const HOT_OPS = { learning: ["Query", "TransactWriteItems", "GetItem", "PutItem"], recent: ["Query", "TransactWriteItems", "PutItem"] } as const;

export class Monitoring extends Construct {
  readonly topic: Topic;
  readonly alarms: Alarm[] = [];

  constructor(scope: Construct, id: string, p: MonitoringProps) {
    super(scope, id);
    const stack = Stack.of(this);

    // 구독 없음. enforceSSL이 토픽 정책을 대체하므로 CloudWatch(이 계정의 경보)의 게시 허용을 명시한다
    this.topic = new Topic(this, "OpsAlarmTopic", { topicName: "visual-dictionary-ops-alarms", enforceSSL: true });
    this.topic.addToResourcePolicy(
      new PolicyStatement({
        sid: "AllowCloudWatchAlarms",
        principals: [new ServicePrincipal("cloudwatch.amazonaws.com")],
        actions: ["sns:Publish"],
        resources: [this.topic.topicArn],
        conditions: {
          StringEquals: { "aws:SourceAccount": stack.account },
          ArnLike: { "aws:SourceArn": stack.formatArn({ service: "cloudwatch", resource: "alarm", resourceName: "*", arnFormat: ArnFormat.COLON_RESOURCE_NAME }) },
        },
      }),
    );
    const action = new SnsAction(this.topic);
    // OK(복구) 알림도 보낸다: 사건이 끝났는지 콘솔을 열지 않고 알 수 있다. 3 중 2 평가와 1 중 1 사건 위주라 뒤집힘이 드물어 메일이 늘어나는 양은 작다
    const wire = (a: Alarm) => {
      a.addAlarmAction(action);
      a.addOkAction(action);
      this.alarms.push(a);
      return a;
    };
    for (const a of p.existingAlarms) wire(a);

    const make = (
      alarmId: string,
      o: { name: string; metric: IMetric; threshold: number; periods: number; datapoints: number; comparison?: ComparisonOperator; missing?: TreatMissingData; description: string },
    ) =>
      wire(
        new Alarm(this, alarmId, {
          alarmName: `${ALARM_PREFIX}${o.name}`,
          alarmDescription: `${o.description} Runbook: ${RUNBOOK}.`,
          metric: o.metric,
          threshold: o.threshold,
          evaluationPeriods: o.periods,
          datapointsToAlarm: o.datapoints,
          comparisonOperator: o.comparison ?? ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
          treatMissingData: o.missing ?? TreatMissingData.NOT_BREACHING,
        }),
      );

    // ---------- API Gateway ----------
    // 5xx만 센다: 429(요청 제한)·409(노트 충돌)·4xx는 화면이 처리하는 정상 흐름이다. 핸들러가 예외를 500으로 바꾸므로 저장소·권한 오류도 여기 잡힌다
    make("Api5xxAlarm", {
      name: "Api5xx",
      metric: p.api.metricServerError({ period: FIVE_MIN, statistic: "Sum" }),
      threshold: 1,
      periods: 3,
      datapoints: 2,
      description:
        "Scenario: quiz/note/progress save failure or API 5xx burst (5xx >= 1 in 2 of 3 five-minute periods). Look: Logs Insights saved query VisualDictionaryApi/5xx-list on the Progress/Activity/Account log groups, then dashboard VisualDictionaryApi-ops.",
    });
    make("ApiLatencyAlarm", {
      name: "ApiLatencyP95",
      metric: p.api.metricLatency({ period: FIVE_MIN, statistic: "p95" }),
      threshold: 3000,
      periods: 3,
      datapoints: 2,
      description:
        "Scenario: slow API (p95 latency >= 3000 ms in 2 of 3 five-minute periods; normal is well under 1000 ms). Look: dashboard VisualDictionaryApi-ops (Latency vs IntegrationLatency: a gap means API Gateway, equal means Lambda or DynamoDB), then Lambda Duration.",
    });

    // ---------- Lambda 5개 ----------
    const FN_LIST = [
      ["Progress", p.fns.progress, true],
      ["Activity", p.fns.activity, true],
      ["Account", p.fns.account, false],
      ["Cleanup", p.fns.cleanup, false],
      ["OrphanSweep", p.fns.sweep, false],
    ] as const;
    for (const [label, fn, busy] of FN_LIST) {
      const periods = busy ? { periods: 3, datapoints: 2 } : { periods: 1, datapoints: 1 };
      const when = busy ? "in 2 of 3 five-minute periods" : "in one five-minute period";
      // 고아 정리의 오류 경보는 이미 있다(OrphanSweepErrorsAlarm, 1시간 단위): 겹치지 않게 만들지 않는다
      if (label !== "OrphanSweep") {
        make(`${label}ErrorsAlarm`, {
          name: `${label}FnErrors`,
          metric: fn.metricErrors({ period: FIVE_MIN, statistic: "Sum" }),
          threshold: 1,
          ...periods,
          description: `Scenario: ${label}Fn crashed or timed out (Errors >= 1 ${when}). Handled errors return 500 and show as Api5xx instead. Look: CloudWatch > Log groups > ${label}Fn log group (14 day retention), saved query VisualDictionaryApi/error-name-counts.`,
        });
      }
      const limitMs = fn.timeout!.toMilliseconds();
      make(`${label}DurationAlarm`, {
        name: `${label}FnDuration80`,
        metric: fn.metricDuration({ period: FIVE_MIN, statistic: "Maximum" }),
        threshold: limitMs * 0.8,
        ...periods,
        description: `Scenario: ${label}Fn is close to its ${limitMs / 1000}s timeout (max duration >= 80% ${when}). Look: dashboard VisualDictionaryApi-ops Lambda duration, then the ${label}Fn log group; check for table growth (Scan) or a slow dependency.`,
      });
    }
    // 스로틀은 다섯 함수를 한 경보로 합친다(스로틀은 계정 동시 실행 한도 문제라 어느 함수든 원인이 같다). 어느 함수인지는 대시보드 스로틀 그래프
    make("LambdaThrottlesAlarm", {
      name: "LambdaThrottles",
      metric: sumFilled(
        "lt",
        "Lambda throttles (all 5 functions)",
        FN_LIST.map(([, fn]) => fn.metricThrottles({ period: FIVE_MIN, statistic: "Sum" })),
      ),
      threshold: 1,
      periods: 3,
      datapoints: 2,
      description:
        "Scenario: Lambda throttled (Throttles >= 1 in 2 of 3 five-minute periods, summed over the 5 functions). Look: dashboard VisualDictionaryApi-ops Lambda throttles (per function), account concurrency limit in Service Quotas.",
    });

    // ---------- DynamoDB 두 테이블 ----------
    for (const [key, label, table] of [
      ["learning", "LearningRecord", p.tables.learning],
      ["recent", "RecentView", p.tables.recent],
    ] as const) {
      const ops = HOT_OPS[key];
      make(`${label}SystemErrorsAlarm`, {
        name: `${label}SystemErrors`,
        metric: sumFilled(`${key}se`, `${label} SystemErrors`, ops.map((op) => ddbMetric(table, "SystemErrors", op))),
        threshold: 1,
        periods: 3,
        datapoints: 2,
        description: `Scenario: DynamoDB ${label} server-side errors (SystemErrors >= 1 in 2 of 3 five-minute periods on ${ops.join("/")}). Look: AWS Health Dashboard for a regional DynamoDB event, saved query VisualDictionaryApi/5xx-list.`,
      });
      make(`${label}ThrottlesAlarm`, {
        name: `${label}Throttles`,
        metric: sumFilled(`${key}tr`, `${label} ThrottledRequests`, ops.map((op) => ddbMetric(table, "ThrottledRequests", op))),
        threshold: 1,
        periods: 3,
        datapoints: 2,
        description: `Scenario: DynamoDB ${label} throttled (ThrottledRequests >= 1 in 2 of 3 five-minute periods on ${ops.join("/")}). Look: dashboard VisualDictionaryApi-ops DynamoDB graphs, DynamoDB console > table > Monitoring.`,
      });
    }

    // ---------- SQS 정리 큐 ----------
    // 정리 Lambda는 실패하면 3분(가시성 시간) 뒤 다시 받는다. 가장 오래된 메시지가 10분을 넘으면 재시도가 이어지는 중이다(DLQ 도착은 약 15분)
    make("CleanupQueueAgeAlarm", {
      name: "CleanupQueueAge",
      metric: p.queue.metricApproximateAgeOfOldestMessage({ period: FIVE_MIN, statistic: "Maximum" }),
      threshold: 600,
      periods: 1,
      datapoints: 1,
      description: "Scenario: withdrawal cleanup is stuck (oldest message in the cleanup queue >= 600 s, retries in progress). Look: CleanupFn log group, then the cleanup DLQ; queue age normally stays under 30 s.",
    });

    // ---------- 고아 정리 일정이 멈춤 ----------
    // 하루 한 번(03:00 서울) 도는 함수가 26시간 동안 한 번도 안 불렸으면(데이터 없음도 문제로 본다) 일정이 멈춘 것
    make("OrphanSweepNotRunAlarm", {
      name: "OrphanSweepNotRun",
      metric: p.fns.sweep.metricInvocations({ period: Duration.hours(1), statistic: "Sum" }),
      threshold: 1,
      comparison: ComparisonOperator.LESS_THAN_THRESHOLD,
      periods: 26,
      datapoints: 26,
      missing: TreatMissingData.BREACHING,
      description: "Scenario: the daily orphan sweep did not run (no OrphanSweepFn invocation for 26 hours; schedule is 03:00 Asia/Seoul). Look: EventBridge Scheduler > schedule group visual-dictionary (state must be ENABLED), then the OrphanSweepFn log group.",
    });

    // ---------- 저장된 Logs Insights 쿼리 ----------
    // 현재 로그 형식(handlers.ts): route(템플릿)·status·error(오류 이름)·stage·result·orphans. 사용자 식별자·본문은 로그에 없다
    const logGroupNames = Object.values(p.fns).map((f) => f.logGroup.logGroupName);
    const query = (queryId: string, name: string, queryString: string) => new CfnQueryDefinition(this, queryId, { name, queryString, logGroupNames });
    query("Query5xx", SAVED_QUERIES[0], ["fields @timestamp, route, status, error, stage, @message", "| filter status >= 500 or ispresent(error)", "| sort @timestamp desc", "| limit 100"].join("\n"));
    query("QueryRoutes", SAVED_QUERIES[1], ["filter ispresent(route)", "| stats count(*) as requests by route, status", "| sort requests desc"].join("\n"));
    query("QueryErrors", SAVED_QUERIES[2], ["filter ispresent(error)", "| stats count(*) as n, max(@timestamp) as last_seen by route, error", "| sort n desc"].join("\n"));

    // ---------- 대시보드(사용자 정의 대시보드 3개까지 무료) ----------
    const dashboard = new Dashboard(this, "Dashboard", { dashboardName: DASHBOARD_NAME, defaultInterval: Duration.hours(12) });
    const perFn = (pick: (fn: LambdaFunction) => Metric) => FN_LIST.map(([label, fn]) => pick(fn).with({ label }));
    dashboard.addWidgets(new AlarmStatusWidget({ title: "Alarms", alarms: this.alarms, width: 24, height: 6 }));
    dashboard.addWidgets(
      new GraphWidget({
        title: "API requests, 5xx, 4xx (5 min sum)",
        left: [p.api.metricCount({ period: FIVE_MIN, statistic: "Sum" }), p.api.metricServerError({ period: FIVE_MIN, statistic: "Sum" }), p.api.metricClientError({ period: FIVE_MIN, statistic: "Sum" })],
        width: 8,
      }),
      new GraphWidget({
        title: "API latency p95 (ms)",
        left: [p.api.metricLatency({ period: FIVE_MIN, statistic: "p95" }), p.api.metricIntegrationLatency({ period: FIVE_MIN, statistic: "p95" })],
        width: 8,
      }),
      new GraphWidget({
        title: "Cleanup queue and DLQ",
        left: [p.queue.metricApproximateNumberOfMessagesVisible({ period: FIVE_MIN }), p.dlq.metricApproximateNumberOfMessagesVisible({ period: FIVE_MIN })],
        right: [p.queue.metricApproximateAgeOfOldestMessage({ period: FIVE_MIN, statistic: "Maximum" })],
        width: 8,
      }),
    );
    dashboard.addWidgets(
      new GraphWidget({ title: "Lambda errors", left: perFn((f) => f.metricErrors({ period: FIVE_MIN, statistic: "Sum" })), width: 8 }),
      new GraphWidget({ title: "Lambda duration max (ms)", left: perFn((f) => f.metricDuration({ period: FIVE_MIN, statistic: "Maximum" })), width: 8 }),
      new GraphWidget({ title: "Lambda throttles", left: perFn((f) => f.metricThrottles({ period: FIVE_MIN, statistic: "Sum" })), width: 8 }),
    );
    dashboard.addWidgets(
      new GraphWidget({
        title: "DynamoDB SystemErrors (hot-path operations)",
        left: [sumFilled("lse", "LearningRecord", HOT_OPS.learning.map((op) => ddbMetric(p.tables.learning, "SystemErrors", op))), sumFilled("rse", "RecentView", HOT_OPS.recent.map((op) => ddbMetric(p.tables.recent, "SystemErrors", op)))],
        width: 12,
      }),
      new GraphWidget({
        title: "DynamoDB ThrottledRequests (hot-path operations)",
        left: [sumFilled("ltr", "LearningRecord", HOT_OPS.learning.map((op) => ddbMetric(p.tables.learning, "ThrottledRequests", op))), sumFilled("rtr", "RecentView", HOT_OPS.recent.map((op) => ddbMetric(p.tables.recent, "ThrottledRequests", op)))],
        width: 12,
      }),
    );
  }
}
