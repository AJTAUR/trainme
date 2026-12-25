import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./fixtures";

const SHOTS = process.env.SHOTS_DIR || "/tmp/claude-0/s/296549502383/scratchpad/phase1b-shots";
const label = (page: Page) => page.getByRole("region", { name: "Week" }).locator("p[aria-live]");
const scroller = (page: Page) => page.locator(".week-scroller");
const metrics = (page: Page) => scroller(page).evaluate((el) => ({ left: el.scrollLeft, width: el.clientWidth, total: el.scrollWidth }));

test("week strip: swipe, chevrons, select a day, Today chip", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.request.post("/api/login", { data: { email: E2E_EMAIL, password: E2E_PASSWORD } })).ok()).toBeTruthy();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  mkdirSync(SHOTS, { recursive: true });

  // Three panels; the visible week is the middle one.
  const m0 = await metrics(page);
  expect(m0.total).toBeCloseTo(m0.width * 3, 0);
  expect(m0.left).toBeCloseTo(m0.width, 0);
  const startLabel = await label(page).innerText();
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);

  // A real touch swipe (CDP) moves exactly one week forward and re-centres.
  const cdp = await page.context().newCDPSession(page);
  const box = (await scroller(page).boundingBox())!;
  const y = box.y + box.height / 2;
  const x0 = box.x + box.width * 0.85;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - (box.width * 0.6 * i) / 12, y }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(label(page)).not.toHaveText(startLabel);
  await expect.poll(async () => Math.abs((await metrics(page)).left - m0.width)).toBeLessThan(2);
  const nextLabel = await label(page).innerText();
  await page.screenshot({ path: path.join(SHOTS, "week-next.png") });
  await expect(page.getByRole("button", { name: "Today", exact: true })).toBeVisible();

  // Chevrons: back to the first week (chip disappears), then forward twice.
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(label(page)).toHaveText(startLabel);
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Next week" }).click(); // rapid taps accumulate
  await expect.poll(() => label(page).innerText()).not.toMatch(new RegExp(`^(${startLabel}|${nextLabel})$`));
  await expect.poll(async () => Math.abs((await metrics(page)).left - m0.width)).toBeLessThan(2);

  // Select a day in another week: the title becomes the date and the To Do reflects it.
  const day = page.getByRole("region", { name: "Week" }).getByRole("button", { name: /^Wed / });
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { level: 2 }).first()).not.toHaveText("Today");
  await expect(page.getByRole("heading", { name: /^Wednesday, / })).toBeVisible();
  await expect(page.getByRole("button", { name: /plan this day/i })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "week-selected.png") });

  // Today chip jumps back and re-selects today.
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(label(page)).toHaveText(startLabel);
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);
  await expect.poll(async () => Math.abs((await metrics(page)).left - m0.width)).toBeLessThan(2);

  // Swiping backwards works too, and the page itself never scrolls horizontally.
  await scroller(page).evaluate((el) => el.scrollTo({ left: 0, behavior: "smooth" }));
  await expect(label(page)).not.toHaveText(startLabel);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
