import { expect, test } from "@playwright/test";
import { createLink, expectAccessible, signIn, uniqueCode } from "./helpers";

test("shows clicks and changes the destination", async ({ page }) => {
  await signIn(page);
  const { code } = await createLink(page.request, uniqueCode("detail"));
  for (let i = 0; i < 3; i++) await page.request.get(`/${code}`, { maxRedirects: 0 });

  await page.goto(`/links/${code}`);
  await expect(page.getByRole("heading", { level: 1, name: `/${code}` })).toBeVisible();
  await expect(page.getByText(/^3\s*clicks$/)).toBeVisible();
  await expect(page.getByRole("group", { name: /3 clicks in total/ })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel("Destination").fill("https://example.com/moved");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  const redirect = await page.request.get(`/${code}`, { maxRedirects: 0 });
  expect(redirect.headers()["location"]).toBe("https://example.com/moved");
});

test("the chart is one tab stop, and arrow keys move between days", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard navigation");
  await signIn(page);
  const { code } = await createLink(page.request, uniqueCode("chart"));
  await page.goto(`/links/${code}`);
  const bars = page.getByRole("group", { name: /Clicks per day/ }).getByRole("button");
  await expect(bars).toHaveCount(30);
  await expect(page.locator('[aria-roledescription="bar chart"] button[tabindex="0"]')).toHaveCount(1);

  await bars.last().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(bars.nth(28)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(bars.first()).toBeFocused();
  await expect(bars.first()).toHaveAttribute("tabindex", "0");

  await page.getByRole("button", { name: "Show as table" }).click();
  await expect(page.getByRole("table", { name: "Clicks per day" }).getByRole("row")).toHaveCount(31);
});

test("an edit key unlocks a link made without an account", async ({ page, request }) => {
  const link = await createLink(request, uniqueCode("keyed"));
  await page.goto(`/links/${link.code}`);
  await expect(page.getByRole("heading", { name: "Manage this link" })).toBeVisible();
  await page.getByLabel("Edit key").fill("not-the-right-key");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#unlock-error")).toContainText("doesn't match");

  await page.getByLabel("Edit key").fill(link.edit_key);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("switch", { name: "Active" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Disabled", { exact: true })).toBeVisible();
});

test("deleting needs the code typed out", async ({ page }) => {
  await signIn(page);
  const { code } = await createLink(page.request, uniqueCode("doomed"));
  await page.goto(`/links/${code}`);
  await page.getByRole("button", { name: "Delete link…" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Delete link" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill(code);
  await confirm.click();
  await expect(page).toHaveURL(/\/links$/);
  expect((await page.request.get(`/${code}`, { maxRedirects: 0 })).status()).toBe(404);
});
