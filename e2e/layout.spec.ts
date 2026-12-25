import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./fixtures";

// Simulated iPhone safe areas (Dynamic Island + home indicator), set through the shell's CSS variables.
const SAFE_TOP = 59;
const SAFE_BOTTOM = 34;
const TAB_ICONS = 56; // docked bar: 56px of icons above the safe-area strip
const SHOTS = process.env.SHOTS_DIR || "/tmp/claude-0/s/296549502383/scratchpad/phase3-shots";

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];

type Route = { name: string; path: string | (() => Promise<string>); tabs: boolean; shot?: boolean; mustScroll?: boolean };

async function applySafeAreas(page: Page) {
  await page.addStyleTag({ content: `:root{--safe-top:${SAFE_TOP}px;--safe-bottom:${SAFE_BOTTOM}px}` });
  await page.waitForTimeout(150);
}

/** Smallest top of any visible text node or control (sr-only and zero-size elements ignored). */
async function firstVisibleTop(page: Page): Promise<{ top: number; what: string }> {
  return page.evaluate(() => {
    let best = { top: Infinity, what: "" };
    const all = document.querySelectorAll<HTMLElement>("body *");
    for (const el of all) {
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
      const control = el.matches("a,button,input,select,textarea,svg");
      if (!ownText && !control) continue;
      if (el.closest("svg") && !el.matches("svg")) continue;
      if (r.top < best.top) best = { top: r.top, what: `${el.tagName.toLowerCase()} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}"` };
    }
    return best;
  });
}

const routes: Route[] = [
  { name: "today", path: "/", tabs: true, shot: true, mustScroll: true },
  { name: "workouts", path: "/workouts", tabs: true, shot: true },
  { name: "progress", path: "/progress", tabs: true, shot: true, mustScroll: true },
  { name: "library", path: "/library", tabs: true, shot: true },
  { name: "settings", path: "/settings", tabs: true, shot: true },
  { name: "login", path: "/login", tabs: false },
  { name: "workout-preview", path: "", tabs: false, shot: true },
  { name: "template-builder", path: "", tabs: false },
];

test.describe("layout with simulated iPhone safe areas", () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      const login = await page.request.post("/api/login", { data: { email: E2E_EMAIL, password: E2E_PASSWORD } });
      expect(login.ok()).toBeTruthy();
      const templates = (await (await page.request.get("/api/templates")).json()) as { id: string }[];
      expect(templates.length).toBeGreaterThan(0);
      mkdirSync(SHOTS, { recursive: true });

      for (const r of routes) {
        const url = r.name === "template-builder" ? `/templates/${templates[0].id}` : r.name === "workout-preview" ? `/workouts/${templates[0].id}` : (r.path as string);
        await test.step(`${r.name} @ ${vp.width}`, async () => {
          await page.goto(url);
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(400);
          await applySafeAreas(page);

          // 1. Nothing in the status-bar / Dynamic Island zone.
          const first = await firstVisibleTop(page);
          expect(first.top, `${r.name}: first visible element ${first.what}`).toBeGreaterThanOrEqual(SAFE_TOP - 0.5);

          // 1b. Text on solid primary (teal) surfaces is light (guards against base styles beating utilities).
          const darkOnPrimary = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>(".bg-primary")].filter((e) => {
              const m = getComputedStyle(e).color.match(/\d+/g)!.map(Number);
              return (m[0] + m[1] + m[2]) / 3 < 200;
            }).map((e) => (e.textContent ?? "").trim().slice(0, 20)));
          expect(darkOnPrimary, `${r.name}: dark text on primary surface`).toEqual([]);

          // 2. No horizontal overflow anywhere that can scroll.
          const overflow = await page.evaluate(() =>
            [document.documentElement, document.body, ...document.querySelectorAll<HTMLElement>(".app, .page-body")]
              .filter((e) => e.scrollWidth > e.clientWidth + 0.5)
              .map((e) => `${e.tagName}.${e.className} ${e.scrollWidth}>${e.clientWidth}`));
          expect(overflow, `${r.name}: horizontal overflow`).toEqual([]);

          // 3. The document itself never scrolls (only .page-body does).
          expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 0.5)).toBe(true);

          const nav = page.getByRole("navigation", { name: "Primary" });
          if (r.tabs) {
            await expect(nav).toBeVisible();
            const box = (await nav.boundingBox())!;
            // Docked: full width, flush with the bottom edge, 56px of icons + the home-indicator strip.
            expect(box.x).toBeCloseTo(0, 0);
            expect(box.width).toBeCloseTo(vp.width, 0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(vp.height - (box.y + box.height), `${r.name}: gap below the tab bar`).toBeCloseTo(0, 0);
            expect(box.height, `${r.name}: bar height`).toBeCloseTo(TAB_ICONS + SAFE_BOTTOM, 0);
            // .app fills the real window (no dvh shortfall) and the bar sits on its bottom edge.
            const app = await page.evaluate(() => document.querySelector(".app")!.getBoundingClientRect().bottom - window.innerHeight);
            expect(app, `${r.name}: .app bottom vs window.innerHeight`).toBeCloseTo(0, 0);
            // Icons stay above the safe-area strip.
            const iconBottom = await page.evaluate(() => Math.max(...[...document.querySelectorAll('nav[aria-label="Primary"] svg')].map((v) => v.getBoundingClientRect().bottom)));
            expect(vp.height - iconBottom, `${r.name}: icons clear of the home indicator`).toBeGreaterThanOrEqual(SAFE_BOTTOM);
            for (const a of await nav.getByRole("link").all()) {
              const b = (await a.boundingBox())!;
              expect(b.height).toBeGreaterThanOrEqual(44);
              expect(b.width).toBeGreaterThanOrEqual(44);
            }
            // Visible text is not rendered (labels are sr-only): the visible pill has only an svg.
            expect(await nav.locator("svg").count()).toBe(4);

            // 4. The scroller scrolls while the tab bar stays put; the last item can clear the bar.
            const m = await page.evaluate(() => {
              const body = document.querySelector<HTMLElement>(".page-body")!;
              const n = document.querySelector<HTMLElement>('nav[aria-label="Primary"]')!;
              const before = n.getBoundingClientRect().top;
              const scrollable = body.scrollHeight > body.clientHeight + 1;
              body.scrollTop = body.scrollHeight;
              const after = n.getBoundingClientRect().top;
              const last = body.lastElementChild as HTMLElement;
              return { scrollable, scrolled: body.scrollTop, before, after, lastBottom: last.getBoundingClientRect().bottom, navTop: after };
            });
            if (r.mustScroll) expect(m.scrollable, `${r.name} should overflow so scrolling is exercised`).toBe(true);
            if (m.scrollable) {
              expect(m.scrolled).toBeGreaterThan(0);
              expect(m.after).toBe(m.before);
              expect(m.lastBottom, `${r.name}: last item bottom vs tab bar top`).toBeLessThanOrEqual(m.navTop - 8 + 0.5);
            }
            await page.evaluate(() => { document.querySelector(".page-body")!.scrollTop = 0; });
          } else {
            await expect(nav).toHaveCount(0);
            // Frame routes: a bottom action bar (builder) must clear the home indicator.
            const bar = await page.evaluate((vh) => {
              const el = document.querySelector<HTMLElement>("[data-frame] > div.border-t");
              if (!el) return null;
              const btn = el.querySelector("button, a");
              return btn ? vh - btn.getBoundingClientRect().bottom : null;
            }, vp.height);
            if (bar !== null) expect(bar).toBeGreaterThanOrEqual(SAFE_BOTTOM);
          }

          if (r.shot && vp.width === 390) await page.screenshot({ path: path.join(SHOTS, `${r.name}.png`) });
          if (!r.shot && vp.width === 390) await page.screenshot({ path: path.join(SHOTS, `${r.name}.png`) });
        });
      }
    });
  }
});
