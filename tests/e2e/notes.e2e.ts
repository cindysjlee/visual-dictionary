// 노트 탭 E2E(@notes, FR-NT-01~08, docs/11 4절·10.3·11·12): 가짜 API(features/progress/fake.ts, localStorage "fake-notes")로 돈다.
// 다른 창의 수정(409)은 fake-notes의 rev를 직접 올려 만들고, 서버 오류는 "fake-note-fail"·"fake-note-load-fail"(상태 코드)로 만든다. 저장 횟수는 setItem 호출 수로 센다
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Q, RIGHT, installQuiz, signIn } from "./quiz-fixture.ts";

const tag = { tag: ["@notes", "@csrf"] };
const EMAIL = "note@example.com";
const URL_NOTE = "/terms/csrf?tab=note";
const panel = (page: Page) => page.locator("#term-panel-note");
const box = (page: Page) => panel(page).getByRole("textbox", { name: "CSRF 노트" });
const state = (page: Page) => panel(page).locator(".la-note-state");
const noteTab = (page: Page) => page.getByRole("tab", { name: /^노트/ });
const stored = (page: Page) =>
  page.evaluate((e) => (JSON.parse(localStorage.getItem("fake-notes") ?? "{}") as Record<string, Record<string, unknown>>)[e]?.csrf ?? null, EMAIL);
const writes = (page: Page) => page.evaluate(() => (globalThis as { __noteWrites?: number }).__noteWrites ?? 0);
/** 다른 창이 이 노트를 저장한 것처럼 서버 쪽 값을 바꾼다(rev가 올라가 내 baseRev와 어긋난다) */
const otherWindow = (page: Page, text: string, rev: number) =>
  page.evaluate(
    ([e, t, r]) => {
      const all = JSON.parse(localStorage.getItem("fake-notes") ?? "{}") as Record<string, Record<string, unknown>>;
      localStorage.setItem("fake-notes", JSON.stringify({ ...all, [e as string]: { ...all[e as string], csrf: { text: t, rev: r, updatedAt: "2026-11-30T01:00:00.000Z" } } }));
    },
    [EMAIL, text, rev] as const,
  );
const setFlag = (page: Page, key: string, value: string | null) =>
  page.evaluate(([k, v]) => (v === null ? localStorage.removeItem(k!) : localStorage.setItem(k!, v)), [key, value] as const);

type Open = { login?: boolean; seed?: { text: string; rev: number }; url?: string };
/** 로그인(기본)·미리 저장된 노트를 넣고 노트 탭을 연다. 저장 횟수 세기는 미리 넣은 것 뒤에 설치한다(미리 넣기는 세지 않는다) */
async function open(page: Page, { login = true, seed, url = URL_NOTE }: Open = {}) {
  await page.addInitScript(() => Object.assign(globalThis, { __noPageTurn: true }));
  if (login) await signIn(page, EMAIL);
  if (seed)
    await page.addInitScript(
      ([e, s]) => {
        if (sessionStorage.getItem("seeded-note")) return; // 새로고침해도 한 번만
        localStorage.setItem("fake-notes", JSON.stringify({ [e as string]: { csrf: { ...(s as object), updatedAt: "2026-11-29T09:00:00.000Z" } } }));
        sessionStorage.setItem("seeded-note", "1");
      },
      [EMAIL, seed] as const,
    );
  await page.addInitScript(() => {
    const w = globalThis as { __noteWrites?: number };
    w.__noteWrites = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (k === "fake-notes") w.__noteWrites = (w.__noteWrites ?? 0) + 1;
      return set.call(this, k, v);
    };
  });
  await page.goto(url);
}

test("로그인하면 노트 탭에서 쓸 수 있다: 입력하면 '저장 전', 멈추고 약 1.5초 뒤 '저장됨', 입력마다가 아니라 멈춘 뒤 한 번만 저장", tag, async ({ page }) => {
  await open(page);
  await expect(noteTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByRole("heading", { name: "내 노트" })).toBeVisible();
  await expect(box(page)).toBeEnabled();
  await expect(state(page)).toHaveText("저장됨"); // 아직 쓴 것이 없으면 서버와 같은 상태
  await box(page).pressSequentially("CSRF는 브라우저가 쿠키를 자동으로 붙이는 점을 노린다", { delay: 25 });
  await expect(state(page)).toHaveText("저장 전");
  expect(await writes(page)).toBe(0); // 입력하는 동안에는 저장하지 않는다
  // "멈추고 1.5초 뒤 저장"의 정확한 시간(1.5초 직전엔 저장 전, 1.5초에 저장)은 session.test.ts(가짜 타이머)가 고정한다. 여기서는 저장됨이 될 때까지 기다린다(느린 CI에서도 흔들리지 않게)
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  expect(await writes(page)).toBe(1);
  expect(await stored(page)).toMatchObject({ text: "CSRF는 브라우저가 쿠키를 자동으로 붙이는 점을 노린다", rev: 1 });
});

test("새로고침해도 노트가 그대로이고, 이어 쓰면 rev가 오른다", tag, async ({ page }) => {
  await open(page);
  await box(page).fill("첫 메모");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  await page.reload();
  await expect(box(page)).toHaveValue("첫 메모");
  await box(page).fill("첫 메모\n이어서 씀");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  expect(await stored(page)).toMatchObject({ text: "첫 메모\n이어서 씀", rev: 2 });
});

test("비로그인: 입력 칸 없이 로그인 안내와 [로그인] [회원가입]만 보인다", tag, async ({ page }) => {
  await open(page, { login: false });
  await expect(panel(page).getByText("로그인하면 이 용어에 대한 내 노트를 남길 수 있어요")).toBeVisible();
  await expect(panel(page).getByRole("textbox")).toHaveCount(0);
  await expect(panel(page).getByRole("link", { name: "로그인" })).toHaveAttribute("href", /\/auth\/login\?next=%2Fterms%2Fcsrf%3Ftab%3Dnote/);
  await expect(panel(page).getByRole("link", { name: "회원가입" })).toHaveAttribute("href", /\/auth\/signup\?next=/);
  expect(await writes(page)).toBe(0);
});

test("노트가 있으면 탭 이름 옆에 점(화면 읽기 '노트 있음')이 붙고, 내용을 다 지우면 점이 빠진다(항목은 빈 노트로 남는다)", tag, async ({ page }) => {
  await open(page, { seed: { text: "있는 노트", rev: 1 }, url: "/terms/csrf" });
  await expect(noteTab(page)).toHaveAccessibleName("노트 있음");
  await expect(page.locator(".la-term-tab-dot")).toHaveCount(1);
  await noteTab(page).click();
  await expect(box(page)).toHaveValue("있는 노트");
  await box(page).fill("");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  await expect(noteTab(page)).toHaveAccessibleName("노트");
  await expect(page.locator(".la-term-tab-dot")).toHaveCount(0);
  expect(await stored(page)).toMatchObject({ text: "", rev: 2 }); // 지운 것이 아니라 빈 노트
});

test("내 단어장: 노트가 있는 용어에만 '노트' 링크가 있고, 누르면 그 용어의 노트 탭에서 내용이 열린다", tag, async ({ page }) => {
  await open(page, { seed: { text: "단어장에서 열기", rev: 1 }, url: "/me" });
  await expect(page.locator(".la-note-link")).toHaveCount(1); // csrf에만
  const link = page.getByRole("link", { name: "노트 열기: CSRF" });
  await expect(link).toHaveAttribute("href", "/terms/csrf?tab=note");
  await link.click();
  await expect(page).toHaveURL(/\/terms\/csrf\?tab=note$/);
  await expect(box(page)).toHaveValue("단어장에서 열기");
});

test("저장 실패: 쓴 글은 화면에 그대로 있고 '저장하지 못했어요' + [다시 저장], 고쳐지면 저장된다", tag, async ({ page }) => {
  await open(page);
  await setFlag(page, "fake-note-fail", "500");
  await box(page).fill("실패해도 남아야 하는 글");
  await expect(state(page)).toContainText("저장하지 못했어요", { timeout: 10_000 });
  await expect(box(page)).toHaveValue("실패해도 남아야 하는 글");
  expect(await stored(page)).toBeNull();
  await page.waitForTimeout(2000);
  expect(await writes(page)).toBe(0); // 500은 자동으로 다시 보내지 않는다
  await setFlag(page, "fake-note-fail", null);
  await panel(page).getByRole("button", { name: "다시 저장" }).click();
  await expect(state(page)).toHaveText("저장됨");
  expect(await stored(page)).toMatchObject({ text: "실패해도 남아야 하는 글", rev: 1 });
});

test("429(요청 많음): 글은 그대로, 잠시 뒤 자동으로 다시 시도해 저장된다(백오프)", tag, async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  await setFlag(page, "fake-note-fail", "429");
  await box(page).fill("요청이 몰릴 때 쓴 글");
  await expect(state(page)).toContainText("곧 다시 시도해요", { timeout: 10_000 }); // 1.5초 뒤 첫 시도가 429
  await expect(box(page)).toHaveValue("요청이 몰릴 때 쓴 글");
  await expect(panel(page).getByRole("button", { name: "지금 저장" })).toBeVisible();
  await setFlag(page, "fake-note-fail", null); // 서버가 풀린다
  await expect(state(page)).toHaveText("저장됨", { timeout: 20_000 }); // 5초 뒤 자동 재시도
  expect(await stored(page)).toMatchObject({ text: "요청이 몰릴 때 쓴 글", rev: 1 });
});

test("로그인이 풀리면(401) 글은 그대로, 새 탭 로그인 링크와 [다시 저장]이 나온다(이 화면을 떠나지 않아 글을 잃지 않는다)", tag, async ({ page }) => {
  await open(page);
  await setFlag(page, "fake-note-fail", "401");
  await box(page).fill("로그인이 풀린 사이에 쓴 글");
  await expect(state(page)).toContainText("로그인이 풀렸어요", { timeout: 10_000 });
  await expect(box(page)).toHaveValue("로그인이 풀린 사이에 쓴 글");
  const login = panel(page).getByRole("link", { name: /^로그인/ });
  await expect(login).toHaveAttribute("target", "_blank");
  await expect(login).toHaveAttribute("href", /\/auth\/login\?next=/);
  await setFlag(page, "fake-note-fail", null);
  await panel(page).getByRole("button", { name: "다시 저장" }).click();
  await expect(state(page)).toHaveText("저장됨");
});

test("불러오기 실패: 입력 칸이 잠기고 '노트를 불러오지 못했어요' + [다시 불러오기], 되면 서버의 노트가 열린다", tag, async ({ page }) => {
  await open(page, { seed: { text: "서버에 있는 노트", rev: 4 }, url: "/" });
  await setFlag(page, "fake-note-load-fail", "500");
  await page.goto(URL_NOTE);
  await expect(panel(page).getByText("노트를 불러오지 못했어요.")).toBeVisible();
  await expect(panel(page).getByRole("textbox")).toBeDisabled(); // 서버 내용을 모른 채 덮어쓰지 않게
  await setFlag(page, "fake-note-load-fail", null);
  await panel(page).getByRole("button", { name: "다시 불러오기" }).click();
  await expect(box(page)).toBeEnabled();
  await expect(box(page)).toHaveValue("서버에 있는 노트");
});

test("충돌: 다른 창에서 바뀌면 내 글은 그대로 두고 알린다. [다른 창의 내용으로 바꾸기]를 고르면 서버 글로 바뀐다(키보드로)", tag, async ({ page }) => {
  await open(page, { seed: { text: "처음 글", rev: 1 } });
  await expect(box(page)).toHaveValue("처음 글");
  await otherWindow(page, "다른 창에서 쓴 글", 2);
  await box(page).fill("내가 쓴 글");
  const alert = panel(page).getByRole("alert");
  await expect(alert).toContainText("다른 창에서 이 노트가 바뀌었어요", { timeout: 10_000 });
  await expect(box(page)).toHaveValue("내가 쓴 글"); // 내 글은 지워지지 않는다
  await expect(alert.getByRole("region", { name: "다른 창에서 저장한 내용" })).toHaveText("다른 창에서 쓴 글");
  expect(await stored(page)).toMatchObject({ text: "다른 창에서 쓴 글", rev: 2 }); // 서버(가짜)는 덮어쓰이지 않았다
  await box(page).pressSequentially(" 더");
  await page.waitForTimeout(2200);
  expect(await stored(page)).toMatchObject({ rev: 2 }); // 충돌 중에는 입력해도 자동으로 덮어쓰지 않는다
  await expect(box(page)).toHaveValue("내가 쓴 글 더");

  const take = alert.getByRole("button", { name: "다른 창의 내용으로 바꾸기" });
  await take.focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("다른 창에서 쓴 글");
  await expect(state(page)).toHaveText("저장됨");
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  await expect(box(page)).toBeFocused(); // 안내가 사라져도 초점이 길을 잃지 않는다
  // 이어 쓰면 서버의 rev(2)를 기준으로 저장된다
  await box(page).fill("다른 창에서 쓴 글 + 이어서");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  expect(await stored(page)).toMatchObject({ text: "다른 창에서 쓴 글 + 이어서", rev: 3 });
});

test("충돌: [지금 내용으로 덮어쓰기]를 고르면 서버의 최신 rev로 내 글이 저장된다", tag, async ({ page }) => {
  await open(page, { seed: { text: "처음 글", rev: 1 } });
  await expect(box(page)).toHaveValue("처음 글");
  await otherWindow(page, "다른 창에서 쓴 글", 5);
  await box(page).fill("내가 쓴 글");
  const alert = panel(page).getByRole("alert");
  await expect(alert).toBeVisible({ timeout: 10_000 });
  await alert.getByRole("button", { name: "지금 내용으로 덮어쓰기" }).click();
  await expect(state(page)).toHaveText("저장됨");
  await expect(box(page)).toHaveValue("내가 쓴 글");
  expect(await stored(page)).toMatchObject({ text: "내가 쓴 글", rev: 6 }); // 서버 rev(5) 다음
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
});

test("글자 수: 상한에 가까우면 남은 글자 수, 넘으면 경고와 저장 안 함(요청 없음), 줄이면 저장된다", tag, async ({ page }) => {
  await open(page);
  await expect(panel(page).locator(".la-note-count")).toHaveText("0 / 2,000");
  await box(page).fill("가".repeat(1900));
  await expect(panel(page).locator(".la-note-count")).toContainText("1,900 / 2,000 · 100자 남음");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  const before = await writes(page);

  await box(page).fill("가".repeat(2001));
  await expect(panel(page).locator(".la-note-count")).toContainText("2,001 / 2,000 · 2,000자를 넘었어요");
  await expect(box(page)).toHaveAttribute("aria-invalid", "true");
  await expect(state(page)).toHaveText("글자 수를 줄이면 저장돼요.");
  await page.waitForTimeout(2500);
  expect(await writes(page)).toBe(before); // 저장 전에 막는다: 요청이 가지 않았다
  expect(await stored(page)).toMatchObject({ rev: 1 });

  await box(page).fill("가".repeat(2000)); // 딱 상한은 저장된다
  await expect(box(page)).not.toHaveAttribute("aria-invalid", "true");
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  expect(await stored(page)).toMatchObject({ rev: 2 });
});

test("일반 텍스트: <script>·<img onerror>·javascript:·마크다운 입력이 글자 그대로 보이고 아무것도 실행되지 않는다", tag, async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await open(page);
  const hostile = ["<script>alert(1)</script>", '<img src=x onerror="window.__xss=1">', "javascript:alert(1)", "**굵게** [링크](https://example.com) `코드`", '"><svg onload=alert(1)>'].join("\n");
  await box(page).fill(hostile);
  await expect(state(page)).toHaveText("저장됨", { timeout: 10_000 });
  expect(await stored(page)).toMatchObject({ text: hostile }); // 서버(가짜)에도 글자 그대로
  await page.reload();
  await expect(box(page)).toHaveValue(hostile); // 다시 불러와도 글자 그대로
  await expect(panel(page).locator("script, img, svg, a, strong, em, code, mark, b")).toHaveCount(0);
  expect(await page.evaluate(() => (globalThis as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);

  // 충돌 안내가 보여 주는 '다른 창에서 저장한 내용'도 글자 그대로
  await otherWindow(page, '<img src=x onerror="window.__xss=2"><script>alert(3)</script>', 9);
  await box(page).fill(`${hostile}\n더`);
  const server = panel(page).getByRole("region", { name: "다른 창에서 저장한 내용" });
  await expect(server).toHaveText('<img src=x onerror="window.__xss=2"><script>alert(3)</script>', { timeout: 10_000 });
  await expect(server.locator("img, script")).toHaveCount(0);
  expect(await page.evaluate(() => (globalThis as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test("키보드만으로: 탭 고르기 → 입력 칸 → 입력 칸을 떠나면 기다리지 않고 바로 저장", tag, async ({ page }) => {
  await page.clock.install(); // 아래에서 시계를 멈춘다: 1.5초 뒤 저장(타이머)이면 시간이 멈춰 저장되지 않으므로, 입력 칸을 떠나는 순간의 저장임을 속도와 무관하게 가려낸다
  await open(page, { url: "/terms/csrf" });
  await noteTab(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?tab=note$/);
  await expect(panel(page).getByRole("heading", { name: "내 노트" })).toBeVisible(); // 노트 화면 조각이 그려진 뒤(개발 서버는 처음 변환하느라 느리다)
  await page.keyboard.press("Tab"); // 탭 줄 → 노트 패널
  await expect(panel(page)).toBeFocused();
  await expect(box(page)).toBeEnabled(); // 노트를 불러온 뒤(불러오는 동안에는 입력 칸이 아직 없다)
  await page.clock.pauseAt(new Date(Date.now() + 60_000)); // 이 뒤로 앱의 시간은 흐르지 않는다
  await page.keyboard.press("Tab"); // → 입력 칸
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("키보드로 쓴 노트");
  await expect(state(page)).toHaveText("저장 전");
  await page.keyboard.press("Shift+Tab"); // 입력 칸을 떠난다(blur): 시간이 멈춰 있으니 타이머로는 저장될 수 없다
  await expect(state(page)).toHaveText("저장됨");
  expect(await stored(page)).toMatchObject({ text: "키보드로 쓴 노트", rev: 1 });
});

test("다른 탭으로 바꾸면 기다리지 않고 저장하고, 돌아와도 쓰던 글이 그대로다", tag, async ({ page }) => {
  await page.clock.install(); // 시계를 멈춘 채 확인한다(위 키보드 테스트와 같은 이유)
  await open(page, { url: "/terms/csrf" });
  await noteTab(page).click();
  await expect(box(page)).toBeEnabled();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await box(page).fill("탭을 바꾸기 전에 쓴 글");
  await page.getByRole("tab", { name: "설명" }).click(); // 타이머가 돌기 전에 떠난다
  await expect.poll(() => stored(page)).toMatchObject({ text: "탭을 바꾸기 전에 쓴 글", rev: 1 });
  await noteTab(page).click();
  await expect(box(page)).toHaveValue("탭을 바꾸기 전에 쓴 글");
  await expect(state(page)).toHaveText("저장됨");
});

test("저장 안 된 글이 있으면 쪽을 떠날 때 브라우저가 확인하고, 저장되면 확인 없이 닫힌다", tag, async ({ page }) => {
  await open(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.type());
    void d.dismiss(); // 머무르기
  });
  await setFlag(page, "fake-note-fail", "500");
  await expect(box(page)).toBeEnabled();
  await box(page).click(); // 브라우저는 사용자가 한 번도 입력하지 않은 페이지에는 떠나기 확인을 띄우지 않는다(실제 사용처럼 직접 입력)
  await box(page).pressSequentially("저장되지 못한 글");
  await expect(state(page)).toContainText("저장하지 못했어요", { timeout: 10_000 });
  await page.close({ runBeforeUnload: true }); // 닫기 명령만 보내고 돌아오므로, 확인창 이벤트는 기다려서 본다
  await expect.poll(() => dialogs).toEqual(["beforeunload"]);
  expect(page.isClosed()).toBe(false); // 머무르기를 골라 그대로 열려 있다
  await expect(box(page)).toHaveValue("저장되지 못한 글"); // 글도 그대로

  await setFlag(page, "fake-note-fail", null);
  await panel(page).getByRole("button", { name: "다시 저장" }).click();
  await expect(state(page)).toHaveText("저장됨");
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true); // 저장된 뒤에는 확인 없이 닫힌다
  expect(dialogs).toEqual(["beforeunload"]); // 더 묻지 않았다
});

test("같은 용어에서 퀴즈와 노트가 서로 방해하지 않는다: 쓰던 노트가 퀴즈를 풀어도 남고, 퀴즈 기록도 그대로 저장된다", tag, async ({ page }) => {
  await installQuiz(page);
  await open(page, { url: "/terms/csrf" });
  await noteTab(page).click();
  await box(page).fill("퀴즈 풀기 전에 쓴 노트");
  await page.getByRole("tab", { name: "퀴즈" }).click(); // 노트는 이때 저장된다
  const quiz = page.locator("#term-panel-quiz");
  for (const qid of Object.keys(RIGHT) as (keyof typeof RIGHT)[]) {
    const right = Q[qid]!.choices.find((c) => c.id === RIGHT[qid])!.text;
    await quiz.getByRole("radio", { name: right, exact: true }).check();
  }
  await quiz.getByRole("button", { name: "제출", exact: true }).click();
  await expect(quiz.locator(".la-quiz-save")).toContainText("기록을 저장했어요");
  await noteTab(page).click();
  await expect(box(page)).toHaveValue("퀴즈 풀기 전에 쓴 노트");
  await expect(state(page)).toHaveText("저장됨");
  expect(await stored(page)).toMatchObject({ text: "퀴즈 풀기 전에 쓴 노트", rev: 1 });
  const quizRecord = await page.evaluate((e) => (JSON.parse(localStorage.getItem("fake-quiz") ?? "{}") as Record<string, Record<string, { score: number }>>)[e]?.csrf, EMAIL);
  expect(quizRecord).toMatchObject({ score: 3, total: 3 });

  // 반대로 노트를 고치고 퀴즈 탭으로 돌아가도 푼 결과가 그대로
  await box(page).fill("퀴즈 푼 뒤에 고친 노트");
  await page.getByRole("tab", { name: "퀴즈" }).click();
  await expect(quiz.getByText(/3문제 중 3문제/).first()).toBeVisible();
  await expect.poll(() => stored(page)).toMatchObject({ text: "퀴즈 푼 뒤에 고친 노트", rev: 2 }); // 탭 바꿈 때 바로 저장되는지는 위 테스트가 시계를 멈추고 확인한다
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`접근성(${colorScheme}): 노트 탭의 입력·저장 실패·충돌·상한 초과에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const violations = async (label: string) => {
      const r = await new AxeBuilder({ page }).include("#term-panel-note").analyze();
      expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`), label).toEqual([]);
    };
    await open(page, { seed: { text: "접근성 검사용 노트", rev: 1 } });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(box(page)).toHaveValue("접근성 검사용 노트");
    await violations("입력");

    await box(page).fill("가".repeat(2005));
    await expect(state(page)).toHaveText("글자 수를 줄이면 저장돼요.");
    await violations("상한 초과");

    await setFlag(page, "fake-note-fail", "500");
    await box(page).fill("저장 실패 검사");
    await expect(state(page)).toContainText("저장하지 못했어요", { timeout: 10_000 });
    await violations("저장 실패");

    await setFlag(page, "fake-note-fail", null);
    await otherWindow(page, "다른 창 글", 7);
    await panel(page).getByRole("button", { name: "다시 저장" }).click();
    await expect(panel(page).getByRole("alert")).toBeVisible();
    await violations("충돌");
  });

  test(`접근성(${colorScheme}): 비로그인 안내와 불러오기 실패에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page, { login: false });
    await expect(panel(page).getByText("로그인하면 이 용어에 대한 내 노트를 남길 수 있어요")).toBeVisible();
    const a = await new AxeBuilder({ page }).include("#term-panel-note").analyze();
    expect(a.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test(`접근성(${colorScheme}): 불러오기 실패(입력 칸 잠김)에서 axe 위반 없음`, tag, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page, { url: "/" });
    await setFlag(page, "fake-note-load-fail", "500");
    await page.goto(URL_NOTE);
    await expect(panel(page).getByText("노트를 불러오지 못했어요.")).toBeVisible();
    const b = await new AxeBuilder({ page }).include("#term-panel-note").analyze();
    expect(b.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
}

test("390px: 노트 탭이 가로로 넘치지 않고 입력 칸·버튼이 44px 이상", tag, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await setFlag(page, "fake-note-fail", "500");
  await box(page).fill("좁은 화면에서 쓴 글");
  await expect(state(page)).toContainText("저장하지 못했어요", { timeout: 10_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const right = await box(page).evaluate((el) => el.getBoundingClientRect().right);
  expect(right).toBeLessThanOrEqual(390);
  const h = await panel(page).getByRole("button", { name: "다시 저장" }).evaluate((el) => el.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(44);
});
