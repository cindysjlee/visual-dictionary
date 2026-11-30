// 노트 화면의 일반 텍스트 표시(docs/11 4.4, 12절 보안): <script>·<img onerror>·javascript:·마크다운 같은 입력이 해석되지 않고 글자 그대로 나오는지,
// 그리고 노트 코드가 본문을 로그·콘솔·저장소·주소로 내보내지 않는지(소스 검사). 실제 브라우저에서 실행되지 않음은 E2E(notes.e2e.ts)가 확인한다
import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/store.ts", () => ({ useAuth: () => ({ status: "user", email: "u@example.com", provider: "email" }) }));
vi.mock("../progress/store.ts", () => ({ progress: { noteSaved: () => undefined } }));
const { NoteView } = await import("./NotePanel.tsx");
const { NoteSession } = await import("./session.ts");
const { ProgressError } = await import("../progress/api.ts");

const AT = "2026-11-30T00:00:00.000Z";
// React 서버 렌더링의 글자 이스케이프와 같은 규칙(여기서는 기대값을 직접 만든다)
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const render = (session: InstanceType<typeof NoteSession>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <NoteView session={session} termName="CSRF" active />
    </MemoryRouter>,
  );

const ATTACKS = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "javascript:alert(1)", '"><svg onload=alert(1)>', "**굵게** _기울임_ [링크](https://example.com) ==형광펜== `코드`", "&lt;b&gt;이미 이스케이프된 글&lt;/b&gt;"];

describe("일반 텍스트 표시", () => {
  it.each(ATTACKS)("입력 칸에 글자 그대로 들어간다(HTML·마크다운 해석 없음): %s", (text) => {
    const session = new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", { text, rev: 1, updatedAt: AT });
    const html = render(session);
    expect(html).toContain(esc(text));
    // 본문이 태그로 살아나지 않는다: 위험한 요소가 마크업 어디에도 없다
    for (const tag of ["<script", "<img", "<svg", "<a ", "<b>", "<strong", "<em>", "<code", "<mark"]) expect(html).not.toContain(tag);
  });

  it("줄바꿈은 글 그대로 두고 CSS(white-space: pre-wrap)로만 살린다: 줄 사이에 <br>을 넣지 않는다", () => {
    const session = new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", { text: "첫 줄\n둘째 줄", rev: 1, updatedAt: AT });
    const html = render(session);
    expect(html).toContain("첫 줄\n둘째 줄");
    expect(html).not.toContain("<br");
  });

  it("충돌 안내의 '다른 창에서 저장한 내용'도 글자 그대로 보인다(서버 글을 해석하지 않는다)", async () => {
    const hostile = "<img src=x onerror=alert(1)>\n<script>alert(2)</script>";
    const conflict = new ProgressError("Conflict", 409, { text: hostile, rev: 9, updatedAt: AT });
    const session = new NoteSession(async () => Promise.reject(conflict), "csrf", { text: "처음", rev: 3, updatedAt: AT });
    session.edit("내 글");
    session.flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(session.getSnapshot().status).toBe("conflict");
    const html = render(session);
    expect(html).toContain(esc(hostile));
    expect(html).toContain("내 글"); // 내 글도 그대로
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
  });

  it("글자 수·저장 상태는 연결되어 있다(textarea에 라벨, 글자 수는 aria-describedby, 상태는 aria-live)", () => {
    const session = new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", { text: "가나다", rev: 1, updatedAt: AT });
    const html = render(session);
    expect(html).toMatch(/<label[^>]*for="([^"]+)"[^>]*>CSRF 노트<\/label>/);
    const id = /<label[^>]*for="([^"]+)"/.exec(html)![1]!;
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain(`aria-describedby="${id}-count"`);
    expect(html).toContain(`id="${id}-count"`);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("3 / 2,000");
  });

  it("상한에 가까우면 남은 글자 수, 넘으면 경고와 aria-invalid", () => {
    const near = render(new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", { text: "가".repeat(1900), rev: 1, updatedAt: AT }));
    expect(near).toContain("100자 남음");
    expect(near).not.toContain("aria-invalid");
    const far = render(new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", { text: "가".repeat(100), rev: 1, updatedAt: AT }));
    expect(far).not.toContain("자 남음");
    const over = new NoteSession(async () => ({ rev: 1, updatedAt: AT, length: 0 }), "csrf", null);
    over.edit("가".repeat(2013));
    const html = render(over);
    expect(html).toContain("2,000자를 넘었어요");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("글자 수를 줄이면 저장돼요");
  });
});

describe("노트 코드 소스 검사(내용이 새는 길이 없다)", () => {
  const dir = new URL("./", import.meta.url);
  const sources = readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => [f, readFileSync(new URL(f, dir), "utf8")] as const);

  it("노트 코드 파일이 있다", () => {
    expect(sources.map(([f]) => f).sort()).toEqual(["NotePanel.tsx", "rules.ts", "session.ts"]);
  });

  it.each([
    ["HTML을 직접 넣는 방법", /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write/],
    ["마크다운·서식 표시(Marked)", /Marked|markdown/i],
    ["로그·콘솔", /console\./],
    ["브라우저 저장소", /localStorage|sessionStorage|indexedDB|document\.cookie/],
    ["분석·외부 전송", /sendBeacon|XMLHttpRequest|gtag|analytics/i],
    ["주소(URL)에 값을 싣는 방법", /URLSearchParams|history\.(push|replace)State|navigate\(/],
  ])("%s을(를) 쓰지 않는다", (_name, pattern) => {
    for (const [file, src] of sources) expect(src, file).not.toMatch(pattern);
  });
});
