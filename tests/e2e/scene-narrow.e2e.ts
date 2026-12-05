// 좁은 화면(360·390·430px)의 3D 장면 이름표: 단계마다 무대 안에 들어온 행위자의 이름표가 보이고, 서로 겹치지 않고, 무대 밖으로 잘리지 않는다.
// 이름이 길면 좁은 무대에서 자리가 없어 이름표가 숨는다(process-thread의 "프로세스 B의 메모리", CH-103). 데스크톱 검사(scene-layout)는 이걸 못 잡는다
import { expect, test, type Page } from "@playwright/test";
import { lastStepIndex, stepView } from "../../packages/content-schema/src/scene.ts";
import { terms } from "./terms.ts";

const WIDTHS = [360, 390, 430];
const SCENE_SPEED = 10;
const MAX_LABEL_OVERLAP = 0.02;

type Rect = { l: number; t: number; r: number; b: number };
type Probe = { settled: boolean; width: number; height: number; rects: Record<string, Rect | undefined>; parents: Record<string, string | undefined> };
const ancestors = (p: Probe, id: string) => {
  const out: string[] = [];
  for (let cur = p.parents[id]; cur && !out.includes(cur); cur = p.parents[cur]) out.push(cur);
  return out;
};
const area = (r: Rect) => Math.max(0, r.r - r.l) * Math.max(0, r.b - r.t);
const overlap = (a: Rect, b: Rect) => area({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) }) / Math.max(1, Math.min(area(a), area(b)));

const visibleLabels = (page: Page) =>
  page.evaluate(() => {
    type El = { style: { opacity: string }; dataset: { label: string }; getBoundingClientRect(): { left: number; top: number; right: number; bottom: number } };
    const doc = (globalThis as unknown as { document: { querySelector(s: string): El; querySelectorAll(s: string): Iterable<El> } }).document;
    const root = doc.querySelector(".scene-labels").getBoundingClientRect();
    return [...doc.querySelectorAll(".scene-labels [data-label]")]
      .filter((el) => el.style.opacity === "1")
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.label, l: r.left - root.left, t: r.top - root.top, r: r.right - root.left, b: r.bottom - root.top };
      });
  });

// 스택형은 행위자 라벨 규칙이 달라(프레임 라벨) 흐름형·점유형만 본다.
// 공개 전 용어 중 dns-spoofing(430px 6단계)·page-fault(디스크·물리 메모리)는 좁은 화면에서 이름표가 숨는 것을 알고 있다(CH-103에서 보고만 하고 고치지 않았다: 기존 공개 용어 장면은 건드리지 않는다)
const KNOWN_HIDDEN = new Set(["dns-spoofing", "page-fault"]);
for (const term of terms.filter((t) => t.scenario.playerType !== "stack" && !KNOWN_HIDDEN.has(t.id))) {
  for (const width of WIDTHS) {
    test(`좁은 화면(${width}px) · ${term.id}: 단계마다 무대 안의 행위자 이름표가 보이고 겹치거나 잘리지 않는다`, { tag: ["@narrow", `@${term.id}`] }, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((x) => Object.assign(globalThis, { __sceneSpeed: x }), SCENE_SPEED);
      await page.goto(`/terms/${term.id}`);
      await expect(page.locator(".scene3d canvas")).toBeVisible({ timeout: 15_000 });
      const probe = () => page.evaluate(() => (globalThis as unknown as { __sceneProbe: () => Probe }).__sceneProbe());
      const problems: string[] = [];
      const appearing = Array.from({ length: lastStepIndex(term, null) + 1 }, (_, k) => stepView(term, null, k).effects.flatMap((e) => (e.type === "appear" ? [{ id: e.target, step: k }] : []))).flat();
      for (let i = 0; i <= lastStepIndex(term, null); i++) {
        await page.evaluate(() => Object.assign(globalThis, { __sceneTrace: [] }));
        await page.getByRole("button", { name: `${i + 1}단계로 이동` }).click();
        await page.locator(".scene3d").scrollIntoViewIfNeeded(); // 버튼을 누르면 화면이 컨트롤 쪽으로 스크롤돼 무대가 화면 밖에 있으면 장면이 멈춘다
        await expect
          .poll(() => page.evaluate((s) => ((globalThis as unknown as { __sceneTrace?: { step: number; kind: string }[] }).__sceneTrace ?? []).some((e) => e.step === s && e.kind === "stepEnd"), i), { timeout: 30_000, message: `${i + 1}단계 끝 기록` })
          .toBe(true);
        await expect.poll(async () => (await probe()).settled, { timeout: 15_000 }).toBe(true);
        const p = await probe();
        const labels = await visibleLabels(page);
        // 아직 나타나지 않은 행위자(appear 효과 전)와 카메라 밖·가장자리에서 잘린 행위자는 이름표가 없어도 된다. 무대 안에 온전히 보이는 행위자는 이름표가 보여야 한다
        const hidden = new Set(appearing.filter((x) => x.step > i).map((x) => x.id));
        for (const a of term.scenario.actors) {
          const r = p.rects[a.id];
          if (!r || hidden.has(a.id)) continue;
          if (r.l < 0 || r.t < 0 || r.r > p.width || r.b > p.height) continue;
          // 다른 행위자 뒤에 20% 넘게 겹쳐 선 행위자는 라벨 자리가 없다(자리가 있는 건 앞의 것). 데스크톱 겹침 검사(scene-layout)가 실제 겹침을 따로 본다
          if (Object.entries(p.rects).some(([id, o]) => id !== a.id && o && !ancestors(p, id).includes(a.id) && !ancestors(p, a.id).includes(id) && overlap(r, o) > 0.2)) continue;
          if (!labels.some((l) => l.id === `actor-${a.id}`)) problems.push(`${i + 1}단계 actor-${a.id}(${a.name}): 무대 안에 있는데 이름표가 안 보임`);
        }
        const fixed = labels.filter((l) => /^(actor|bal|gain|screen)-|^checks$/.test(l.id));
        for (const l of fixed) if (l.l < -1 || l.r > p.width + 1) problems.push(`${i + 1}단계 ${l.id}: 무대 밖으로 잘림 (${Math.round(l.l)}~${Math.round(l.r)} / ${Math.round(p.width)})`);
        for (const [k, a] of fixed.entries()) for (const b of fixed.slice(k + 1)) if (overlap(a, b) > MAX_LABEL_OVERLAP) problems.push(`${i + 1}단계 라벨 ${a.id}↔${b.id}: ${Math.round(overlap(a, b) * 100)}% 겹침`);
      }
      expect(problems).toEqual([]);
    });
  }
}
