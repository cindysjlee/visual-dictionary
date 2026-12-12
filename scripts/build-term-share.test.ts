import { describe, expect, it } from "vitest";
import { originOf, renderShare } from "./build-term-share.ts";

const html = `<!doctype html><html><head>
<title>보안·CS 개념 시각화 사전</title>
<meta name="description" content="기본 설명" />
<meta property="og:type" content="website" />
<meta property="og:title" content="기본 제목" />
<meta property="og:description" content="기본 설명" />
<meta property="og:image" content="https://example.cloudfront.net/og-image.png" />
<meta name="twitter:title" content="기본 제목" />
<meta name="twitter:description" content="기본 설명" />
</head><body><div id="root"></div></body></html>`;

describe("renderShare", () => {
  const out = renderShare(html, { id: "csrf", name: "CSRF", summary: 'a "b" <c> & d' }, originOf(html));

  it("제목·설명·og·twitter 태그를 그 용어 것으로 바꾸고 og:url을 넣는다", () => {
    expect(out).toContain("<title>CSRF — 보안·CS 개념 시각화 사전</title>");
    expect(out).toContain('<meta property="og:title" content="CSRF — 보안·CS 개념 시각화 사전" />');
    expect(out).toContain('<meta property="og:url" content="https://example.cloudfront.net/terms/csrf" />');
    expect(out).not.toContain("기본 제목");
    expect(out).not.toContain("기본 설명");
  });

  it("그 용어 JSON을 미리 받는다(useJson의 fetch와 같은 cors 모드)", () => {
    expect(out).toContain('<link rel="preload" href="/content/terms/csrf.json" as="fetch" crossorigin />');
    expect(out.indexOf("rel=\"preload\"")).toBeLessThan(out.indexOf("</head>"));
  });

  it("요약의 특수문자는 속성 안에서 이스케이프된다", () => {
    expect(out).toContain('content="a &quot;b&quot; &lt;c&gt; &amp; d"');
  });

  it("그 밖의 부분(og:image, 본문)은 그대로", () => {
    expect(out).toContain('<meta property="og:image" content="https://example.cloudfront.net/og-image.png" />');
    expect(out).toContain('<div id="root"></div>');
  });

  it("index.html에 태그가 없으면 던진다", () => {
    expect(() => renderShare(html.replace(/<meta name="description"[^>]*>/, ""), { id: "x", name: "X", summary: "s" }, "https://e")).toThrow();
  });
});
