import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const verdict = (page: Page) => page.locator(".verdict");
const sunny = async (page: Page, main = true) => Number.parseInt((await page.locator(main ? ".way.main > b" : ".way:not(.main) > b").textContent()) ?? "", 10);
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(verdict(page)).toContainText("less sun", { timeout: 20_000 });
});

test("the shady side has less sun, and the page passes the accessibility check", async ({ page }) => {
  expect(await sunny(page)).toBeLessThan(await sunny(page, false));
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("winter mode finds more sun", async ({ page }) => {
  await page.getByRole("button", { name: "December" }).click();
  await page.getByLabel("Time of day").fill("840");
  await page.getByRole("button", { name: "Sun", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Take the sunny side");
  await expect(page.locator(".way.main > p")).toHaveText("Sunny side");
  await expect(verdict(page)).toContainText("more sun");
  expect(await sunny(page)).toBeGreaterThan(await sunny(page, false));
});
test("after sunset everything is shade, and the page still reads well", async ({ page }) => {
  await page.getByLabel("Time of day").fill("1260");
  await expect(verdict(page)).toContainText("The sun is down");
  await expect(page.locator(".way.main > b")).toHaveText("0 min");
  const r = await new AxeBuilder({ page }).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});
test("zero extra minutes never costs time", async ({ page }) => {
  await page.getByRole("button", { name: "0", exact: true }).click();
  await expect(verdict(page)).toContainText(/No extra time|Nothing shadier/);
});
test("an address can be found by keyboard, and the link opens the same walk", async ({ page }) => {
  await page.route("https://geosearch.planninglabs.nyc/**", (r) =>
    r.fulfill({
      json: { features: [{ properties: { label: "200 WILLOUGHBY AVENUE, Brooklyn, NY, USA" }, geometry: { coordinates: [-73.964165, 40.691783] } }] },
    }),
  );
  const to = page.getByRole("combobox", { name: "To" });
  await to.fill("200 willoughby");
  await expect(page.getByRole("option")).toHaveText("200 Willoughby Avenue");
  await to.press("Enter");
  await expect(to).toHaveValue("200 Willoughby Avenue");
  await expect(page).toHaveURL(/Willoughby/);
  await page.reload();
  await expect(to).toHaveValue("200 Willoughby Avenue");
  await expect(page.locator(".turns li").first()).toBeVisible();
});
test("a broken address search says what to do instead", async ({ page }) => {
  await page.route("https://geosearch.planninglabs.nyc/**", (r) => r.fulfill({ status: 503 }));
  await page.getByRole("combobox", { name: "From" }).fill("union street");
  await expect(page.getByText("Tap the map instead")).toBeVisible();
});
test("tapping the map moves each end in turn", async ({ page, isMobile }) => {
  const map = page.locator("canvas");
  const box = await map.boundingBox();
  const spot = { x: (box?.width ?? 0) * 0.3, y: (box?.height ?? 0) * 0.6 };
  if (isMobile) await map.tap({ position: spot });
  else await map.click({ position: spot });
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue("A point on the map");
  await expect(page.locator(".hint")).toHaveText("Tap the map to move B");
});
test("a missing map file is explained", async ({ page }) => {
  await page.route("**/map.json", (r) => r.abort());
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("did not load");
});
