import { expect, test } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./fixtures";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

test("log in, schedule, build a workout, train, finish, see history and streak", async ({ page }) => {
  // 1. Log in
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  // 2. First run: choose workout days (today's weekday as seen by the browser)
  await expect(page.getByText("Choose your workout days")).toBeVisible();
  const todayName = DAY_NAMES[await page.evaluate(() => new Date().getDay())];
  const dayBtn = page.getByRole("button", { name: todayName, exact: true });
  await dayBtn.click();
  await expect(dayBtn).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Weekly days" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();

  // 3. Create a workout (sections builder) with a weighted and a timed exercise
  await page.goto("/workouts");
  await page.getByRole("link", { name: /New workout/ }).click();
  await page.getByLabel("Workout name").fill("E2E Day");

  await page.getByRole("button", { name: "Add exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Add exercise" });
  await picker.getByLabel("Search exercises").fill("Fixture Bench");
  await picker.getByRole("button", { name: /Fixture Bench Press/ }).click();
  await expect(page.getByRole("listitem", { name: "Fixture Bench Press" })).toBeVisible();

  await page.getByRole("button", { name: "Add exercise" }).click();
  await page.getByRole("dialog", { name: "Add exercise" }).getByLabel("Search exercises").fill("Fixture Plank");
  await page.getByRole("dialog", { name: "Add exercise" }).getByRole("button", { name: /Fixture Plank/ }).click();
  // Switch the second item (Plank) to a timed set.
  const plankRow = page.getByRole("listitem", { name: "Fixture Plank" });
  await plankRow.getByRole("button", { name: "Timed" }).click();
  await expect(plankRow.getByRole("button", { name: "Timed" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Workouts" })).toBeVisible();
  await expect(page.locator("[data-row-surface]").filter({ hasText: "E2E Day" }).first()).toBeVisible();
  await expect(page.getByText(/2 exercises/).first()).toBeVisible();

  // 4. Preview it, then start from the preview (the player)
  await page.locator("[data-row-surface]").filter({ hasText: "E2E Day" }).first().click();
  await expect(page.getByRole("heading", { name: "Workout preview" })).toBeVisible();
  await expect(page.getByText("Fixture Bench Press").first()).toBeVisible();
  await page.getByRole("link", { name: "Start Workout" }).click();
  await expect(page).toHaveURL(/\/play/);
  await expect(page.getByTestId("exercise-stage").getByRole("heading", { name: "Fixture Bench Press" })).toBeVisible();

  // 5. Log a set: Start Set, Complete Set, Log set
  await page.getByRole("button", { name: "Start Set" }).click();
  await page.getByRole("button", { name: "Complete Set" }).click();
  await page.getByRole("dialog", { name: "Complete set" }).getByRole("button", { name: "Log set" }).click();
  await expect(page.getByTestId("player-header")).toContainText("Rest");

  // 6. Save & exit
  await page.getByRole("button", { name: "Quit workout" }).click();
  await page.getByRole("button", { name: /Save & exit/ }).click();
  await expect(page).toHaveURL(/\/$/);

  // 7. History shows the session
  await page.goto("/history");
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Fixture Bench Press/).first()).toBeVisible();

  // 8. Home: streak card shows current 1
  await page.goto("/");
  await expect(page.getByText("Workout done")).toBeVisible();
  const streak = page.getByRole("region", { name: "Streak" });
  await expect(streak.locator("div", { hasText: /^1Current$/ })).toBeVisible();
});
