import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./fixtures";

const SHOTS = process.env.SHOTS_DIR || "/tmp/claude-0/s/296549502383/scratchpad/phase3-shots";
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Created = { id: string };

async function login(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.request.post("/api/login", { data: { email: E2E_EMAIL, password: E2E_PASSWORD } })).ok()).toBeTruthy();
}

async function createWorkout(page: Page, name: string, extra: object = {}): Promise<string> {
  const exercises = (await (await page.request.get("/api/exercises?q=Fixture Squat")).json()) as { id: string }[];
  const res = await page.request.post("/api/templates", {
    data: { name, sections: [{ name: "Main", repeats: 1, items: [{ exerciseId: exercises[0].id, sets: [{ reps: 8, weight: 100, unit: "lb" }] }] }], ...extra },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as Created).id;
}

async function centre(el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width * 0.5, y: b.y + b.height * 0.5, w: b.width };
}

/** A real touch (CDP) press-and-hold; Chromium turns it into pointer events. */
async function longPress(cdp: CDPSession, page: Page, el: Locator, ms = 700) {
  const { x, y } = await centre(el);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function swipeLeft(cdp: CDPSession, page: Page, el: Locator, dx = 150) {
  const { x, y, w } = await centre(el);
  const x0 = x + w * 0.3;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - (dx * i) / 10, y: y + 1 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
}

const cardFor = (page: Page, name: string) => page.locator("[data-row-surface]").filter({ hasText: name }).first();

test("long-press a card -> edit mode -> change -> Apply updates that workout", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const id = await createWorkout(page, "Press Me");
  await page.goto("/workouts");
  const card = cardFor(page, "Press Me");
  await expect(card).toBeVisible();
  await expect(page.getByText("Press and hold to edit · Swipe left to delete")).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "workouts-list.png") });

  const cdp = await page.context().newCDPSession(page);
  // A quick tap still opens the preview (not edit).
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/workouts/${id}$`));
  await page.goBack();

  await longPress(cdp, page, cardFor(page, "Press Me"));
  await expect(page).toHaveURL(new RegExp(`/templates/${id}$`));
  await expect(page.getByLabel("Workout name")).toHaveValue("Press Me");
  await expect(page.getByRole("button", { name: "Apply" })).toBeVisible();

  await page.getByLabel("Workout name").fill("Pressed");
  await page.getByLabel("Set 1 reps").fill("12");
  await page.screenshot({ path: path.join(SHOTS, "builder-edit.png") });

  // Unsaved changes: closing asks first; keep editing.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("alertdialog", { name: "Discard changes?" })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "discard-dialog.png") });
  await page.getByRole("button", { name: "Keep editing" }).click();

  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("heading", { name: "Workouts" })).toBeVisible();
  await expect(page.getByText("Applied your changes to “Pressed”.")).toBeVisible();
  await expect(cardFor(page, "Pressed")).toBeVisible();
  const saved = (await (await page.request.get(`/api/templates/${id}`)).json()) as { name: string; sections: { items: { sets: { reps: number }[] }[] }[] };
  expect(saved.name).toBe("Pressed");
  expect(saved.sections[0].items[0].sets[0].reps).toBe(12);
});

test("a vertical scroll over a card never opens or edits it", async ({ page }) => {
  await login(page);
  for (let i = 0; i < 6; i++) await createWorkout(page, `Scroll ${i}`);
  await page.goto("/workouts");
  const cdp = await page.context().newCDPSession(page);
  const card = cardFor(page, "Scroll 0");
  const { x, y } = await centre(card);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 4, y: y - i * 25 }] });
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page).toHaveURL(/\/workouts$/);
  expect(await page.evaluate(() => document.querySelector(".page-body")!.scrollTop)).toBeGreaterThan(0);
  for (const b of await page.getByRole("button", { name: /^Delete / }).all()) await expect(b).toHaveAttribute("aria-hidden", "true");
});

test("swipe left -> Delete -> confirm dialog (Cancel keeps it, Delete removes it and the plan day becomes a rest day)", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const id = await createWorkout(page, "Swipe Me");
  // Plan it two days from now so the delete has a plan day to clear (net zero for later specs).
  const planned = (await page.evaluate(() => (new Date().getDay() + 2) % 7));
  const sched = (await (await page.request.get("/api/schedule")).json()) as { versions: { weekdays: number[] }[] };
  const before = sched.versions.at(-1)!.weekdays;
  expect((await page.request.put("/api/schedule", { data: { assignments: { [planned]: id } } })).ok()).toBeTruthy();

  await page.goto("/workouts");
  const cdp = await page.context().newCDPSession(page);
  const card = cardFor(page, "Swipe Me");
  await swipeLeft(cdp, page, card);
  const del = page.getByRole("button", { name: "Delete Swipe Me" }).first();
  await expect(del).toHaveAttribute("aria-hidden", "false");
  await page.screenshot({ path: path.join(SHOTS, "swipe-open.png") });
  await expect(page).toHaveURL(/\/workouts$/); // the swipe did not open the card

  await del.click();
  const dialog = page.getByRole("alertdialog", { name: "Delete this workout?" });
  await expect(dialog).toContainText("Swipe Me will be removed. Past sessions keep their history.");
  await page.screenshot({ path: path.join(SHOTS, "delete-dialog.png") });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect((await page.request.get(`/api/templates/${id}`)).status()).toBe(200);

  await swipeLeft(cdp, page, cardFor(page, "Swipe Me"));
  await page.getByRole("button", { name: "Delete Swipe Me" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(`Removed from ${DAY[planned]}. That day is now a rest day.`)).toBeVisible();
  expect((await page.request.get(`/api/templates/${id}`)).status()).toBe(404);
  await expect(page.locator("[data-row-surface]").filter({ hasText: "Swipe Me" })).toHaveCount(0);
  const after = (await (await page.request.get("/api/schedule")).json()) as { versions: { weekdays: number[] }[] };
  expect(after.versions.at(-1)!.weekdays).toEqual(before);
});

test("the ⋯ button reaches Edit, Duplicate and Delete without gestures", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const id = await createWorkout(page, "Menu Me");
  await page.goto("/workouts");
  await page.getByRole("button", { name: "More actions for Menu Me" }).first().click();
  await page.screenshot({ path: path.join(SHOTS, "menu-sheet.png") });
  // The sheet covers the whole screen (even though the button lives inside a transformed card) and ends at the bottom edge.
  const geo = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"]')!;
    const overlay = dlg.parentElement!.getBoundingClientRect();
    return { top: overlay.top, bottom: overlay.bottom, height: window.innerHeight, sheetBottom: dlg.getBoundingClientRect().bottom };
  });
  expect(geo.top).toBe(0);
  expect(geo.bottom).toBe(geo.height);
  expect(geo.sheetBottom).toBeCloseTo(geo.height, 0);
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByText("Copied as “Menu Me copy”.")).toBeVisible();
  await expect(page.locator("[data-row-surface]").filter({ hasText: "Menu Me copy" }).first()).toBeVisible();
  await page.getByRole("button", { name: "More actions for Menu Me" }).first().click();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page).toHaveURL(new RegExp(`/templates/${id}$`));
});

test("preview, exercise sheet and builder layout with the iPhone safe areas", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const rich = await page.request.post("/api/templates", {
    data: { name: "Rich Preview", sections: [
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "Fixture_Plank", sets: [{ durationSec: 60 }], note: "Easy pace" }] },
      { name: "Superset", repeats: 3, items: [
        { exerciseId: "Fixture_Curl", sets: [{ reps: 10, weight: 20, unit: "lb" }, { reps: 8, weight: 25, unit: "lb" }] },
        { exerciseId: "Fixture_Bench_Press", sets: [{ reps: 12, weight: 95, unit: "lb" }] },
      ] },
    ] },
  });
  expect(rich.status()).toBe(201);
  const richId = ((await rich.json()) as Created).id;

  await page.goto(`/workouts/${richId}`);
  await expect(page.getByRole("heading", { name: "Workout preview" })).toBeVisible();
  await page.addStyleTag({ content: ":root{--safe-top:59px;--safe-bottom:34px}" });
  await page.waitForTimeout(200);
  const m = await page.evaluate(() => {
    const bar = document.querySelector("[data-frame] > div.border-t")!;
    const btn = bar.querySelector("a,button")!.getBoundingClientRect();
    const top = document.querySelector("[data-frame] header h1")!.getBoundingClientRect().top;
    return { barGap: window.innerHeight - btn.bottom, btnH: btn.height, titleTop: top, overflowX: document.querySelector(".page-body")!.scrollWidth - document.querySelector(".page-body")!.clientWidth };
  });
  expect(m.titleTop).toBeGreaterThanOrEqual(59);
  expect(m.barGap).toBeGreaterThanOrEqual(34);
  expect(m.btnH).toBeGreaterThanOrEqual(44);
  expect(m.overflowX).toBeLessThanOrEqual(0);
  await page.screenshot({ path: path.join(SHOTS, "preview-top.png") });
  await page.evaluate(() => { const b = document.querySelector(".page-body")!; b.scrollTop = b.scrollHeight; });
  await page.screenshot({ path: path.join(SHOTS, "preview-bottom.png") });

  await page.getByRole("button", { name: "Fixture Curl, details" }).click();
  await expect(page.getByRole("dialog", { name: "Fixture Curl" })).toContainText("Curl up.");
  await page.screenshot({ path: path.join(SHOTS, "exercise-sheet.png") });
  const sheet = await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
    return { bottom: el.bottom, height: window.innerHeight };
  });
  expect(sheet.bottom).toBeLessThanOrEqual(sheet.height + 0.5);
  await page.getByRole("button", { name: "Close" }).click();

  await page.goto(`/templates/${richId}`);
  await expect(page.getByRole("button", { name: "Apply" })).toBeVisible();
  await page.addStyleTag({ content: ":root{--safe-top:59px;--safe-bottom:34px}" });
  await page.waitForTimeout(200);
  const b = await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>(".page-body")!;
    const apply = [...document.querySelectorAll("button")].find((x) => x.textContent === "Apply")!.getBoundingClientRect();
    const inputs = [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((i) => parseFloat(getComputedStyle(i).fontSize));
    return { gap: window.innerHeight - apply.bottom, overflowX: body.scrollWidth - body.clientWidth, minFont: Math.min(...inputs), top: document.querySelector("[data-frame] header")!.getBoundingClientRect().top };
  });
  expect(b.gap).toBeGreaterThanOrEqual(34);
  expect(b.overflowX).toBeLessThanOrEqual(0);
  expect(b.minFont).toBeGreaterThanOrEqual(16);
  await page.screenshot({ path: path.join(SHOTS, "builder-top.png") });
  await page.evaluate(() => { const bd = document.querySelector(".page-body")!; bd.scrollTop = 700; });
  await page.screenshot({ path: path.join(SHOTS, "builder-mid.png") });
});

test("library: tap an exercise -> detail sheet -> Add to a workout", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const id = await createWorkout(page, "Library Target");
  await page.goto("/library");
  await page.getByLabel("Search exercises").fill("Fixture Curl");
  await page.getByRole("button", { name: /Fixture Curl/ }).click();
  const sheet = page.getByRole("dialog", { name: "Fixture Curl" });
  await expect(sheet).toContainText("Curl up.");
  await page.screenshot({ path: path.join(SHOTS, "library-sheet.png") });
  await sheet.getByRole("button", { name: "Add to a workout" }).click();
  await page.getByRole("button", { name: /Library Target/ }).click();
  await page.screenshot({ path: path.join(SHOTS, "library-add-section.png") });
  await page.getByRole("button", { name: /^Main/ }).click();
  await expect(page.getByText("Added Fixture Curl to Library Target (Main).")).toBeVisible();
  const t = (await (await page.request.get(`/api/templates/${id}`)).json()) as { sections: { items: { exerciseId: string }[] }[] };
  expect(t.sections[0].items.map((i) => i.exerciseId)).toContain("Fixture_Curl");
});

test("Today shows an assigned workout and the Extras / Backups shortcuts; Settings saves the goal", async ({ page }) => {
  await login(page);
  mkdirSync(SHOTS, { recursive: true });
  const exercises = (await (await page.request.get("/api/exercises?q=Fixture Squat")).json()) as { id: string }[];
  const res = await page.request.post("/api/templates", {
    data: { name: "Assigned Today", kind: "main", durationMins: 40, sections: [{ name: "Main", repeats: 1, items: [{ exerciseId: exercises[0].id, sets: [{ reps: 5, weight: 135, unit: "lb" }] }] }] },
  });
  const id = ((await res.json()) as Created).id;
  const dow = await page.evaluate(() => new Date().getDay());
  const before = (await (await page.request.get("/api/schedule")).json()) as { assignments: Record<string, string> };
  expect((await page.request.put("/api/schedule", { data: { assignments: { ...before.assignments, [dow]: id } } })).ok()).toBeTruthy();

  await page.goto("/settings");
  await page.getByLabel("Shown on Today").fill("Squat 200 lbs by spring");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("Goal saved.")).toBeVisible();

  await page.goto("/");
  await expect(page.getByText("Squat 200 lbs by spring")).toBeVisible();
  await expect(page.getByRole("link", { name: "Extras" })).toHaveAttribute("href", "/workouts?tab=extras");
  await page.getByRole("link", { name: "Backups" }).click();
  await expect(page.getByRole("tab", { name: "Backups", selected: true })).toBeVisible();
  await expect(page.getByText("Quicker alternatives for busy days. They count toward your streak.")).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "backups-empty.png") });
  // Put the plan back for later specs.
  await page.request.put("/api/schedule", { data: { assignments: before.assignments } });
});
