// check:aws(scripts/check-aws.ts)가 부르는 AWS 읽기 호출의 분류표. check-aws.ts의 aws()와 테스트(check-aws-calls.test.ts)가 같은 표를 쓴다(docs/12 13절).
// 키: "서비스 명령"(AWS CLI 이름), 값: 그 호출이 요구하는 IAM 액션.
// 호출을 추가하면 반드시 아래 둘 중 한 표에 분류한다(안 하면 aws()가 던지고 테스트가 실패한다).
//   CI_CALLS: CI(GitHub Actions)에서 실행. 액션이 infra/lib/ci-stack.ts의 CI 역할 읽기 문장에 있어야 한다(역할은 이 점검을 위해 넓히지 않는다)
//   LOCAL_ONLY_CALLS: 로컬에서만 실행. CI에서는 호출하기 전에 건너뛰어야 하고, 액션은 CI 역할에 없어야 한다

export const CI_CALLS: Record<string, string> = {
  "cloudformation describe-stacks": "cloudformation:DescribeStacks",
  "cloudformation list-stack-resources": "cloudformation:ListStackResources",
  "apigatewayv2 get-routes": "apigateway:GET",
  "apigatewayv2 get-authorizers": "apigateway:GET",
  "apigatewayv2 get-stage": "apigateway:GET",
  "dynamodb describe-table": "dynamodb:DescribeTable",
  "dynamodb describe-time-to-live": "dynamodb:DescribeTimeToLive",
  "sqs get-queue-attributes": "sqs:GetQueueAttributes",
  "cloudwatch describe-alarms": "cloudwatch:DescribeAlarms", // 이름을 지정해 조회한다(--alarm-names): 역할이 alarm:VisualDictionaryApi-*에만 허용
  "lambda get-function-configuration": "lambda:GetFunctionConfiguration",
  "iam list-attached-role-policies": "iam:ListAttachedRolePolicies", // Lambda 역할(VisualDictionaryApi-*)에만. CI 역할 자신을 읽는 호출은 CI에서 건너뛰는 구역 안
  "iam list-role-policies": "iam:ListRolePolicies",
  "iam get-role-policy": "iam:GetRolePolicy",
  "logs describe-log-groups": "logs:DescribeLogGroups",
  "cloudfront get-distribution-config": "cloudfront:GetDistributionConfig",
  "cloudfront describe-function": "cloudfront:DescribeFunction",
  "cloudfront get-response-headers-policy": "cloudfront:GetResponseHeadersPolicy",
  "cognito-idp describe-user-pool": "cognito-idp:DescribeUserPool",
  "cognito-idp describe-user-pool-client": "cognito-idp:DescribeUserPoolClient",
};

export const LOCAL_ONLY_CALLS: Record<string, string> = {
  "dynamodb describe-continuous-backups": "dynamodb:DescribeContinuousBackups", // 학습 기록 테이블의 시점 복구(PITR) 확인(docs/13)
  "sns get-topic-attributes": "sns:GetTopicAttributes",
  "sns list-subscriptions-by-topic": "sns:ListSubscriptionsByTopic",
  "logs describe-query-definitions": "logs:DescribeQueryDefinitions",
  "cloudwatch get-dashboard": "cloudwatch:GetDashboard",
  "scheduler get-schedule": "scheduler:GetSchedule",
  "scheduler list-schedules": "scheduler:ListSchedules",
  "iam get-role": "iam:GetRole",
};

/** 접두 목록 조회(--...-prefix)를 써도 되는 CI 호출: 정책 리소스가 와일드카드(log-group:*)라 허용되는 것뿐. 로컬 전용 호출은 제한이 없다 */
export const PREFIX_LIST_CALLS: Record<string, string> = {
  "logs describe-log-groups": "CI 역할의 ReadLogGroups 리소스가 log-group:*(와일드카드)",
};

/** check-aws.ts의 aws()가 호출 전에 부른다. 분류되지 않았거나, CI에서 로컬 전용 호출에 닿으면 던진다 */
export function assertCallAllowed(service: string, command: string, isCI: boolean): void {
  const key = `${service} ${command}`;
  if (Object.hasOwn(LOCAL_ONLY_CALLS, key)) {
    if (isCI) throw new Error(`로컬 전용 호출이 CI에서 실행되려 함: ${key} (CI에서는 호출 전에 건너뛰어야 한다, docs/12 13절)`);
    return;
  }
  if (!Object.hasOwn(CI_CALLS, key)) throw new Error(`분류되지 않은 호출: ${key} (scripts/check-aws-calls.ts에서 CI 허용 또는 로컬 전용으로 분류한다, docs/12 13절)`);
}
