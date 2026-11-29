// 개인정보처리방침의 퀴즈 기록·노트 안내(Q5, docs/11 5.8): 그 기능이 실제로 있을 때만 "저장한다"고 안내한다.
// 퀴즈 안내는 index.json에 공개 문제가 있는 용어가 있을 때, 노트 안내는 NOTES_ENABLED가 켜질 때(지금은 꺼짐)만 보인다. 기존 개인정보 확인은 google.e2e.ts(푸터 링크·연락처)
import { expect, test, type Page } from "@playwright/test";
import { PRIVACY_BASE_DATE, PRIVACY_QUIZ_NOTE_DATE } from "../../apps/web/src/features/privacyDates.ts"; // 날짜는 그 파일에서만 바꾼다
import { installQuiz, removeQuiz } from "./quiz-fixture.ts";

const tag = { tag: ["@privacy", "@quiz"] };
const privacy = (page: Page) => page.locator(".privacy");

test("공개 문제가 없으면 퀴즈 기록 안내가 없고 시행일·변경 이력도 그대로다", tag, async ({ page }) => {
  await removeQuiz(page);
  const loaded = page.waitForResponse((r) => r.url().endsWith("/content/index.json"));
  await page.goto("/privacy");
  await loaded;
  await expect(privacy(page).getByRole("heading", { name: "개인정보처리방침", exact: true })).toBeVisible();
  await expect(privacy(page).getByText("퀴즈 기록")).toHaveCount(0);
  await expect(privacy(page).getByText("노트")).toHaveCount(0);
  await expect(privacy(page).getByText(`${PRIVACY_BASE_DATE}부터 시행합니다.`)).toBeVisible();
  await expect(privacy(page).getByText(PRIVACY_QUIZ_NOTE_DATE)).toHaveCount(0);
});

test("공개 문제가 있으면 퀴즈 기록의 항목·목적·보유 기간·덮어쓰기·탈퇴 삭제·본인만 보임이 안내된다(노트는 아직 없음)", tag, async ({ page }) => {
  await installQuiz(page);
  await page.goto("/privacy");
  const p = privacy(page);
  await expect(p.getByText("퀴즈 기록(용어, 문제별 정답 여부, 고른 보기, 전체 점수, 푼 날짜)")).toBeVisible(); // 제2조 항목
  await expect(p.getByText(/퀴즈 기록을 저장하여 다시 방문했을 때 지난 결과/)).toBeVisible(); // 제1조 목적
  await expect(p.getByText(/퀴즈 기록: 회원 탈퇴 시까지 보유합니다/)).toBeVisible(); // 제3조 보유 기간
  await expect(p.getByText(/다시 풀어 제출하면 이전 기록이 새 결과로 바뀝니다/)).toBeVisible(); // 덮어쓰기
  await expect(p.getByText(/다시 풀기만 누르고\s*제출하지 않으면 지난 기록은 그대로입니다/)).toBeVisible();
  await expect(p.getByText(/학습 기록·최근 본 용어·퀴즈 기록 모두 삭제 작업을 바로 시작하여 지체 없이 삭제/)).toBeVisible(); // 제4조 탈퇴 삭제
  await expect(p.getByText("남은 기록(학습 기록·최근 본 용어·퀴즈 기록)을 찾아 삭제합니다.")).toBeVisible(); // 직접 삭제된 계정의 고아 정리
  await expect(p.getByText(/로그인한 본인에게만 보이며 다른 이용자나 서비스 화면에 공개되지 않습니다/)).toBeVisible(); // 제8조
  await expect(p.getByText(`${PRIVACY_QUIZ_NOTE_DATE}: 퀴즈 기록 처리 항목 추가`)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_QUIZ_NOTE_DATE}부터 시행합니다.`)).toBeVisible();
  await expect(p.getByText("노트")).toHaveCount(0); // NOTES_ENABLED가 꺼져 있어 노트 안내는 없다
});

test("index.json을 받지 못하면 퀴즈 안내는 숨기고 나머지 방침은 그대로 보인다", tag, async ({ page }) => {
  await page.route("**/content/index.json", (route) => route.abort());
  await page.goto("/privacy");
  await expect(privacy(page).getByRole("heading", { name: "제2조 처리하는 개인정보의 항목" })).toBeVisible();
  await expect(privacy(page).getByText("퀴즈 기록")).toHaveCount(0);
  await expect(privacy(page).getByRole("link", { name: "visualdict.help@gmail.com" })).toBeVisible();
});
