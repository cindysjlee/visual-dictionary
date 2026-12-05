// monitor.yml 규칙을 고정한다: 주소 검증 함수, 기본 주소 일치, 입력이 셸로 새지 않음, 권한·SHA 고정·비밀값·동시 실행 방지 유지
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_URL, isValidSiteUrl } from "./site-url.ts";

const yml = readFileSync(new URL("../.github/workflows/monitor.yml", import.meta.url), "utf8");
const lines = yml.split("\n").filter((l) => !l.trim().startsWith("#"));
const code = lines.join("\n");

describe("isValidSiteUrl", () => {
  it.each(["https://d1y3rvak3nd08u.cloudfront.net", "https://monitor-test.invalid", "https://example.com/", "https://localhost:8443"])("허용: %s", (u) => {
    expect(isValidSiteUrl(u)).toBe(true);
  });
  it.each([
    undefined,
    "",
    "http://example.com",
    "example.com",
    "ftp://example.com",
    "https://",
    "https://user@example.com",
    "https://example.com/path",
    "https://example.com?x=1",
    "https://exa mple.com",
    "https://example.com\n::error::x",
    "https://-bad.example.com",
    "javascript:alert(1)",
  ])("거부: %j", (u) => {
    expect(isValidSiteUrl(u)).toBe(false);
  });
});

describe("monitor.yml", () => {
  it("기본 주소가 스크립트의 기본 주소와 같다(입력 기본값·정기 실행 대체값 두 곳)", () => {
    expect(code.split(DEFAULT_SITE_URL).length - 1).toBe(2);
    for (const f of ["smoke-prod.ts", "monitor-browser.ts"]) expect(readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).toContain(DEFAULT_SITE_URL);
  });
  it("site_url 입력은 workflow_dispatch에 있고 환경변수 SITE_URL로만 전달된다", () => {
    expect(code).toMatch(/workflow_dispatch:\s*\n\s+inputs:\s*\n\s+site_url:/);
    expect(code).toMatch(/SITE_URL: \$\{\{ inputs\.site_url \|\| '/);
    expect(lines.filter((l) => l.includes("inputs.site_url")).length).toBe(2); // 실행 이름 + 환경변수
  });
  it("표현식(${{ }})이 run 스크립트 안에 들어가지 않는다(셸 주입 방지)", () => {
    for (let i = 0; i < lines.length; i++) {
      if (!/^\s+run:/.test(lines[i]!)) continue;
      const indent = lines[i]!.match(/^\s*/)![0].length;
      const body = [lines[i]!];
      for (let j = i + 1; j < lines.length && (lines[j]!.trim() === "" || lines[j]!.match(/^\s*/)![0].length > indent); j++) body.push(lines[j]!);
      expect(body.join("\n")).not.toContain("${{");
    }
  });
  it("실행 이름과 요약에 점검 주소가 보이고, 실행 전에 주소 형식을 검증한다", () => {
    expect(code).toMatch(/run-name: .*inputs\.site_url/);
    expect(code).toContain("GITHUB_STEP_SUMMARY");
    expect(code.indexOf("node scripts/site-url.ts")).toBeGreaterThan(-1);
    expect(code.indexOf("node scripts/site-url.ts")).toBeLessThan(code.indexOf("npm run smoke:prod"));
  });
  it("기존 규칙 유지: contents: read만, 비밀값 없음, 동시 실행 방지, 액션은 전체 해시 고정", () => {
    expect(lines.filter((l) => /^\s+[a-z-]+: (read|write)$/.test(l)).map((l) => l.trim())).toEqual(["contents: read", "contents: read"]);
    expect(code).not.toContain("secrets.");
    expect(code).not.toContain("pull_request_target");
    expect(code).toMatch(/concurrency:\s*\n\s+group: monitor-production\s*\n\s+cancel-in-progress: false/);
    const uses = code.match(/uses: \S+/g) ?? [];
    expect(uses.length).toBe(2);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });
});
