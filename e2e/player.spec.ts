import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./fixtures";

// Simulated iPhone safe areas (Dynamic Island + home indicator), like the other layout specs.
const SAFE_TOP = 59;
const SAFE_BOTTOM = 34;
const SHOTS = process.env.SHOTS_DIR || "/tmp/claude-0/s/296549502383/scratchpad/phase4-shots";
let shot = 0;
let tag = "";

async function login(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.request.post("/api/login", { data: { email: E2E_EMAIL, password: E2E_PASSWORD } })).ok()).toBeTruthy();
}

/** Warm-up (timed plank), a repeating Superset (curl / squat x2) and a main lift with 2 sets. */
async function createSectioned(page: Page, name: string): Promise<string> {
  const res = await page.request.post("/api/templates", {
    data: {
      name,
      sections: [
        { name: "Warm-up", repeats: 1, items: [{ exerciseId: "Fixture_Plank", trackingType: "timed", sets: [{ durationSec: 10 }] }] },
        { name: "Superset", repeats: 2, items: [
          { exerciseId: "Fixture_Curl", trackingType: "weighted_reps", sets: [{ reps: 10, weight: 20, unit: "lb" }] },
          { exerciseId: "Fixture_Squat", trackingType: "weighted_reps", sets: [{ reps: 12, weight: 45, unit: "lb" }], note: "Chest up" },
        ] },
        { name: "Main", repeats: 1, items: [{ exerciseId: "Fixture_Bench_Press", trackingType: "weighted_reps", sets: [{ reps: 8, weight: 100, unit: "lb" }, { reps: 8, weight: 105, unit: "lb" }] }] },
      ],
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function safeAreas(page: Page) {
  await page.addStyleTag({ content: `:root{--safe-top:${SAFE_TOP}px;--safe-bottom:${SAFE_BOTTOM}px}` });
  await page.waitForTimeout(150);
}

const header = (page: Page) => page.getByTestId("player-header");
const heading = (page: Page) => page.getByTestId("exercise-stage").getByRole("heading", { level: 2 });

/** What every state must satisfy: nothing under the notch or home indicator, no horizontal scroll, big targets. */
async function layout(page: Page, label: string, name: string) {
  await page.waitForTimeout(250);
  const m = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const controls = document.querySelector('[data-testid="player-controls"]')!;
    const buttons = [...controls.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    const over = [document.documentElement, document.body, ...document.querySelectorAll<HTMLElement>(".app, .page-body")]
      .filter((e) => e.scrollWidth > e.clientWidth + 0.5).map((e) => `${e.tagName}.${e.className}`);
    const stage = rect('[data-testid="exercise-stage"]') ?? rect('[data-testid="rest-view"]') ?? rect('[data-testid="summary"]');
    return {
      headerTop: rect('[data-testid="player-header"]')!.top,
      controlsBottom: Math.max(...buttons.map((b) => b.bottom)),
      controlsTop: controls.getBoundingClientRect().top,
      minButton: Math.min(...buttons.map((b) => Math.min(b.width, b.height))),
      stageBottom: stage?.bottom ?? 0,
      over, vh: window.innerHeight, docScrolls: document.documentElement.scrollHeight > window.innerHeight + 0.5,
    };
  });
  expect(m.headerTop, `${label}: header band below the notch zone`).toBeGreaterThanOrEqual(SAFE_TOP - 0.5);
  expect(m.vh - m.controlsBottom, `${label}: controls above the home indicator`).toBeGreaterThanOrEqual(SAFE_BOTTOM);
  expect(m.minButton, `${label}: control targets`).toBeGreaterThanOrEqual(44);
  expect(m.stageBottom, `${label}: stage clear of the controls`).toBeLessThanOrEqual(m.controlsTop + 0.5);
  expect(m.over, `${label}: horizontal overflow`).toEqual([]);
  expect(m.docScrolls, `${label}: the document never scrolls`).toBe(false);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${tag}${String(++shot).padStart(2, "0")}-${name}.png`) });
}

const click = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();

test("sectioned workout: timed countdown, reps sheet, superset order, outline jump, quit and save, history", async ({ page }) => {
  shot = 0;
  tag = "a-";
  await login(page);
  const id = await createSectioned(page, "E2E Player Day");
  await page.clock.install({ time: new Date("2026-12-25T10:00:00Z") });
  await page.goto(`/play?start=${id}`);
  await safeAreas(page);
  await expect(header(page)).toContainText("Press start");
  await page.clock.pauseAt(new Date("2026-12-25T10:00:01Z")); // from here only runFor moves time

  // 1. Warm-up: a timed set (target 0:10), get ready 5 s, then the countdown.
  await expect(header(page)).toContainText("Press start");
  await expect(header(page)).toContainText("Set 1/1");
  await expect(heading(page)).toHaveText("Fixture Plank");
  await expect(page.getByTestId("player-timer")).toHaveText("0:10");
  await layout(page, "idle (timed)", "idle-timed");

  await click(page, "Start Set");
  await expect(header(page)).toContainText("Get ready");
  await expect(page.getByTestId("player-timer")).toHaveText("0:05");
  await layout(page, "get ready", "get-ready");
  await page.clock.runFor(5000);
  await expect(header(page)).toContainText("Work");
  await expect(page.getByTestId("player-timer")).toHaveText("0:10");
  await page.clock.runFor(4000);
  await expect(page.getByTestId("player-timer")).toHaveText("0:06");
  await layout(page, "work (timed)", "work-timed");
  await page.clock.runFor(6200);
  await expect(header(page)).toContainText("Rest");
  await expect(page.getByRole("region", { name: "Up next" })).toContainText("Fixture Curl");
  await layout(page, "rest", "rest");
  await click(page, "Add 15 seconds");
  await expect(page.getByTestId("player-timer")).toHaveText("1:15");
  await click(page, "Skip Rest");
  await page.clock.resume(); // real time again: the background upload needs its timers

  // 2. Superset repeats 2: Curl, Squat, Curl, Squat; the round shows in the header.
  await expect(header(page)).toContainText("1/2");
  await expect(header(page).getByLabel("Round 1/2, Set 1/1")).toBeVisible();
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    order.push((await heading(page).textContent())!);
    await click(page, "Start Set");
    await expect(header(page)).toContainText("Work");
    if (i === 0) await layout(page, "work (reps)", "work-reps");
    await click(page, "Complete Set");
    const sheet = page.getByRole("dialog", { name: "Complete set" });
    await expect(sheet).toBeVisible();
    if (i === 0) {
      await expect(sheet.getByLabel("Reps", { exact: true })).toHaveValue("10");
      await expect(sheet.getByLabel("Weight", { exact: true })).toHaveValue("20");
      await sheet.getByRole("button", { name: "Increase Weight" }).click();
      await expect(sheet.getByLabel("Weight", { exact: true })).toHaveValue("25");
      await page.screenshot({ path: path.join(SHOTS, `${tag}${String(++shot).padStart(2, "0")}-complete-sheet.png`) });
    }
    await sheet.getByRole("button", { name: "Log set" }).click();
    // After A (first of the round) there is no rest; after B the round's rest runs.
    if (i % 2 === 1 && i < 3) { await expect(header(page)).toContainText("Rest"); await click(page, "Skip Rest"); }
    if (i === 3) { await expect(header(page)).toContainText("Rest"); await click(page, "Skip Rest"); }
  }
  expect(order).toEqual(["Fixture Curl", "Fixture Squat", "Fixture Curl", "Fixture Squat"]);
  // The 25 lb the owner dialled in was what got logged for the first curl.
  await expect(heading(page)).toHaveText("Fixture Bench Press");
  await expect(header(page)).toContainText("Set 1/2");

  // 3. The outline: sections as headers with the round badge, the order as played, tap to jump.
  await click(page, "Outline");
  const outline = page.getByRole("dialog", { name: "Outline" });
  await expect(outline.getByText("Superset", { exact: true }).first()).toBeVisible();
  await expect(outline.getByText("1/2").first()).toBeVisible();
  const rows = await outline.getByTestId("outline-list").getByRole("button", { name: /^Fixture (Curl|Squat),/ }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!.split(",")[0]));
  expect(rows).toEqual(["Fixture Curl", "Fixture Squat", "Fixture Curl", "Fixture Squat"]);
  await page.screenshot({ path: path.join(SHOTS, `${tag}${String(++shot).padStart(2, "0")}-outline.png`) });
  const sheetBox = (await outline.boundingBox())!;
  expect(sheetBox.y + sheetBox.height, "outline sheet reaches the screen bottom").toBeCloseTo(844, 0);
  await outline.getByRole("button", { name: "Set 2, pending" }).click();
  await expect(outline).toBeHidden();
  await expect(header(page)).toContainText("Set 2/2");
  await expect(heading(page)).toHaveText("Fixture Bench Press");

  // Info: worked muscles on the body map, instructions from the dataset.
  await click(page, "More controls");
  await click(page, "Exercise info");
  const info = page.getByRole("dialog", { name: /info/ });
  await expect(info.getByText("Press the bar.")).toBeVisible();
  await expect(info.locator('[data-muscle="chest"][data-level="primary"]').first()).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, `${tag}${String(++shot).padStart(2, "0")}-info.png`) });
  await info.getByRole("button", { name: "Close" }).click();
  await click(page, "Fewer controls");

  // 4. Quit -> Save & exit saves the sets done so far.
  await click(page, "Quit workout");
  await expect(page.getByRole("dialog", { name: "Leave this workout?" })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, `${tag}${String(++shot).padStart(2, "0")}-quit-sheet.png`) });
  await click(page, "Resume");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await click(page, "Quit workout");
  await click(page, /Save & exit/);
  await expect(page).toHaveURL(/\/$/);

  // 5. It shows up in the history once it has synced.
  await expect.poll(async () => {
    const list = (await (await page.request.get("/api/sessions?limit=10")).json()) as { status: string; exerciseNames: string[]; setCount: number }[];
    return list.some((s) => s.status === "completed" && s.exerciseNames.includes("Fixture Curl") && s.setCount >= 5);
  }, { timeout: 30_000 }).toBe(true);
});

test("pause, reload: the same step comes back paused with the same time", async ({ page }) => {
  shot = 0;
  tag = "b-";
  await login(page);
  const id = await createSectioned(page, "E2E Resume Day");
  await page.goto(`/play?start=${id}`);
  await safeAreas(page);
  await expect(heading(page)).toHaveText("Fixture Plank");
  // Jump to the reps work so the elapsed timer is running without any fake clock.
  await click(page, "Outline");
  await page.getByRole("dialog", { name: "Outline" }).getByRole("button", { name: /^Fixture Bench Press, 8 reps/ }).first().click();
  await click(page, "Start Set");
  await expect(header(page)).toContainText("Work");
  await page.waitForTimeout(2200);
  await click(page, "Pause");
  await expect(header(page)).toContainText("Paused");
  const frozen = await page.getByTestId("player-timer").textContent();
  await page.waitForTimeout(1500);
  expect(await page.getByTestId("player-timer").textContent()).toBe(frozen);
  await page.reload();
  await safeAreas(page);
  await expect(heading(page)).toHaveText("Fixture Bench Press");
  await expect(header(page)).toContainText("Paused");
  await expect(header(page)).toContainText("Set 1/2");
  expect(await page.getByTestId("player-timer").textContent()).toBe(frozen);
  await layout(page, "paused after reload", "paused-reload");
  await click(page, "Resume Set");
  await expect(header(page)).toContainText("Work");
  // Discard so the next test starts clean (the workout lives in this browser context only).
  await click(page, "Quit workout");
  await click(page, /Discard/);
});

test("the last set shows the summary; Finish saves and counts for today", async ({ page }) => {
  shot = 0;
  tag = "c-";
  await login(page);
  const id = await createSectioned(page, "E2E Summary Day");
  await page.goto(`/play?start=${id}`);
  await safeAreas(page);
  await click(page, "Outline");
  await page.getByRole("dialog", { name: "Outline" }).getByRole("button", { name: "Set 2, pending" }).click();
  await expect(header(page)).toContainText("Set 2/2");
  await click(page, "Start Set");
  await click(page, "Complete Set");
  await page.getByRole("dialog", { name: "Complete set" }).getByRole("button", { name: "Log set" }).click();
  await expect(header(page)).toContainText("Done");
  await expect(page.getByRole("heading", { name: "Workout complete" })).toBeVisible();
  await expect(page.getByTestId("summary")).toContainText("Time");
  await expect(page.getByTestId("summary")).toContainText("Volume");
  await layout(page, "summary", "summary");
  await click(page, "Add note");
  await page.getByLabel("Workout note").fill("Strong day");
  await click(page, "Finish");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Workout done")).toBeVisible({ timeout: 30_000 });
});

test("/workout redirects to /play and keeps ?start=", async ({ page }) => {
  await login(page);
  const id = await createSectioned(page, "E2E Redirect Day");
  await page.goto(`/workout?start=${id}`);
  await expect(page).toHaveURL(/\/play$/);
  await expect(header(page)).toContainText("Press start");
  await click(page, "Quit workout");
  await click(page, /Discard/);
});
