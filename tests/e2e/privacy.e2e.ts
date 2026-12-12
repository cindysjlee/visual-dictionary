// 개인정보처리방침의 퀴즈 기록·노트 안내(Q5·N, docs/11 5.8): 그 기능이 실제로 있을 때만 "저장한다"고 안내한다.
// 퀴즈 안내는 index.json에 공개 문제가 있는 용어가 있을 때, 노트 안내는 노트 공개 스위치(NOTES_ENABLED)가 켜져 있을 때만 보인다.
// 노트가 꺼진 상태는 __noNotes(테스트 빌드 전용)로 만든다. 기존 개인정보 확인은 google.e2e.ts(푸터 링크·연락처)
import { expect, test, type Page } from "@playwright/test";
import { PRIVACY_NOTE_DATE, PRIVACY_QUIZ_DATE, PRIVACY_STORAGE_DATE } from "../../apps/web/src/features/privacyDates.ts"; // 날짜는 그 파일에서만 바꾼다
import { installQuiz, removeQuiz } from "./quiz-fixture.ts";

const tag = { tag: ["@privacy", "@quiz", "@notes"] };
const privacy = (page: Page) => page.locator(".privacy");
const noNotes = (page: Page) => page.addInitScript(() => Object.assign(globalThis, { __noNotes: true }));

test("공개 문제가 없고 노트도 꺼져 있으면 퀴즈·노트 안내가 없고 시행일·변경 이력도 그대로다", tag, async ({ page }) => {
  await noNotes(page);
  await removeQuiz(page);
  const loaded = page.waitForResponse((r) => r.url().endsWith("/content/index.json"));
  await page.goto("/privacy");
  await loaded;
  await expect(privacy(page).getByRole("heading", { name: "개인정보처리방침", exact: true })).toBeVisible();
  await expect(privacy(page).getByText("퀴즈 기록")).toHaveCount(0);
  await expect(privacy(page).getByText("노트")).toHaveCount(0);
  await expect(privacy(page).getByText(`${PRIVACY_STORAGE_DATE}부터 시행합니다.`)).toBeVisible();
  await expect(privacy(page).getByText(PRIVACY_QUIZ_DATE)).toHaveCount(0);
  await expect(privacy(page).getByText(PRIVACY_NOTE_DATE)).toHaveCount(0);
});

test("학습 기록 백업(35일)과 로그인 전 완독 기록(브라우저 저장소, 서버로 보내지 않음)이 안내되고 변경 이력·시행일에 날짜가 있다", tag, async ({ page }) => {
  await page.goto("/privacy");
  const p = privacy(page);
  await expect(p.getByText(/최근 35일 동안의 시점 복구용 백업을 자동으로 보관/)).toBeVisible();
  await expect(p.getByText(/탈퇴한 회원의 기록은 되살리지 않고 다시 삭제/)).toBeVisible();
  await expect(p.getByText(/끝까지 본 용어의 목록\(용어 이름과 시각\)/)).toBeVisible();
  await expect(p.getByText(/서버로 보내지 않으며/)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_STORAGE_DATE}: 학습 기록 백업 보관(35일)과 로그인 전에 끝까지 본 용어 목록의 브라우저 저장 안내 추가`)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_STORAGE_DATE}부터 시행합니다.`)).toBeVisible();
});

test("공개 문제가 있으면 퀴즈 기록의 항목·목적·보유 기간·덮어쓰기·탈퇴 삭제·본인만 보임이 안내된다(노트가 꺼져 있으면 노트 문구는 한 번도 안 나온다)", tag, async ({ page }) => {
  await noNotes(page);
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
  await expect(p.getByText(`${PRIVACY_QUIZ_DATE}: 퀴즈 기록 처리 항목 추가`)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_STORAGE_DATE}부터 시행합니다.`)).toBeVisible();
  await expect(p.getByText("노트")).toHaveCount(0); // 노트가 꺼져 있어 노트 안내는 없다(변경 이력·시행일에도)
  await expect(p.getByText("퀴즈 기록과 노트")).toHaveCount(0);
});

test("노트가 켜져 있으면 노트의 항목·목적·보유 기간·비우기·탈퇴 삭제·민감 정보 주의·본인만 보임과 변경 이력·시행일이 안내된다", tag, async ({ page }) => {
  await installQuiz(page);
  await page.goto("/privacy");
  const p = privacy(page);
  await expect(p.getByText("이용자가 용어마다 직접 쓴 노트를 저장하여 다시 방문했을 때 이어서 볼 수 있도록 제공")).toBeVisible(); // 제1조 목적
  await expect(p.getByText(/노트\(이용자가 직접 쓴 필기 본문, 수정 시각\)/)).toBeVisible(); // 제2조 항목
  await expect(p.getByText(/주민등록번호·비밀번호 같은 민감한 개인정보는 쓰지 말아 주세요/)).toBeVisible(); // 민감 정보 주의
  await expect(p.getByText(/별도로 암호화하지 않고 데이터베이스의 기본 저장 시 암호화만 적용/)).toBeVisible();
  await expect(p.getByText(/노트: 용어마다 하나이며 회원 탈퇴 시까지 보유합니다/)).toBeVisible(); // 제3조 보유 기간
  await expect(p.getByText(/내용을 모두 지우고 저장하면 본문은 빈 노트로 바뀝니다/)).toBeVisible(); // 비우기
  await expect(p.getByText(/학습 기록·최근 본 용어·퀴즈 기록·노트 모두 삭제 작업을 바로 시작하여 지체 없이 삭제/)).toBeVisible(); // 제4조 탈퇴 삭제
  await expect(p.getByText("남은 기록(학습 기록·최근 본 용어·퀴즈 기록·노트)을 찾아 삭제합니다.")).toBeVisible(); // 고아 정리
  await expect(p.getByText(/노트는 해당 용어의 노트 탭에서 열람할 수 있습니다/)).toBeVisible(); // 제8조
  await expect(p.getByText(`${PRIVACY_QUIZ_DATE}: 퀴즈 기록 처리 항목 추가`)).toBeVisible(); // 이미 배포된 퀴즈 이력은 그대로
  await expect(p.getByText(`${PRIVACY_NOTE_DATE}: 노트 처리 항목 추가`)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_STORAGE_DATE}부터 시행합니다.`)).toBeVisible();
});

test("공개 문제가 없어도 노트가 켜져 있으면 노트 안내만 보이고 퀴즈 기록 문구는 없다", tag, async ({ page }) => {
  await removeQuiz(page);
  const loaded = page.waitForResponse((r) => r.url().endsWith("/content/index.json"));
  await page.goto("/privacy");
  await loaded;
  const p = privacy(page);
  await expect(p.getByText(/노트\(이용자가 직접 쓴 필기 본문, 수정 시각\)/)).toBeVisible();
  await expect(p.getByText("퀴즈 기록")).toHaveCount(0);
  await expect(p.getByText(`${PRIVACY_NOTE_DATE}: 노트 처리 항목 추가`)).toBeVisible();
  await expect(p.getByText(`${PRIVACY_STORAGE_DATE}부터 시행합니다.`)).toBeVisible();
});

test("index.json을 받지 못하면 퀴즈 안내는 숨기고 나머지 방침(노트 안내 포함)은 그대로 보인다", tag, async ({ page }) => {
  await page.route("**/content/index.json", (route) => route.abort());
  await page.goto("/privacy");
  await expect(privacy(page).getByRole("heading", { name: "제2조 처리하는 개인정보의 항목" })).toBeVisible();
  await expect(privacy(page).getByText("퀴즈 기록")).toHaveCount(0);
  await expect(privacy(page).getByText(/노트\(이용자가 직접 쓴 필기 본문, 수정 시각\)/)).toBeVisible();
  await expect(privacy(page).getByRole("link", { name: "visualdict.help@gmail.com" })).toBeVisible();
});
