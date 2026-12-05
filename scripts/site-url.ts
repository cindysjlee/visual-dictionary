// 정기 점검(.github/workflows/monitor.yml)의 점검 주소 검증. 수동 실행 입력 site_url은 환경변수 SITE_URL로만 들어온다(셸에 직접 넣지 않음).
// 규칙: https:// 로 시작하는 호스트(선택 포트)만. 경로·계정·질의·공백은 거부. 존재하지 않는 도메인(예: monitor-test.invalid)은 형식이 맞으면 허용한다(실패 알림 시험용).
// 사용: SITE_URL=... node scripts/site-url.ts   (유효하면 종료 코드 0, 아니면 1. 오류 메시지에는 입력값을 싣지 않는다: 워크플로 명령 주입 방지)
export const DEFAULT_SITE_URL = "https://d1y3rvak3nd08u.cloudfront.net";

const SITE_URL_PATTERN = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?\/?$/;

export function isValidSiteUrl(value: string | undefined): boolean {
  return value !== undefined && SITE_URL_PATTERN.test(value);
}

if (import.meta.main) {
  if (!isValidSiteUrl(process.env.SITE_URL)) {
    console.error("점검 주소(site_url)는 https://호스트 형식이어야 합니다(경로·계정·공백 불가).");
    process.exit(1);
  }
  console.log("점검 주소 형식 확인");
}
