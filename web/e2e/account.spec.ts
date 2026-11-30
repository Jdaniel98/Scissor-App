import { expect, test } from "@playwright/test";
import { createLink, expectAccessible, signIn, uniqueCode } from "./helpers";

test("signed out, the dashboard offers sign-in and explains a failed one", async ({ page }) => {
  await page.goto("/links?signin=cancelled");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cancelled");
  await expect(page.getByRole("main").getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  await expectAccessible(page);
});

test("a new account starts empty, then lists, searches and disables its links", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "No links yet" })).toBeVisible();
  await expectAccessible(page);

  const code = uniqueCode("mine");
  await page.getByRole("link", { name: "Shorten your first link" }).click();
  await page.getByLabel("Long URL").fill("https://example.com/mine");
  await page.getByLabel(/Custom code/).fill(code);
  await page.getByRole("button", { name: "Shorten" }).click();
  await expect(page.getByText("Saved to your links")).toBeVisible();
  await expect(page.getByLabel("Save your edit key")).toHaveCount(0);

  await page.goto("/links");
  await expect(page.getByText("1 link · 0 clicks in the last 30 days")).toBeVisible();
  await expect(page.getByRole("link", { name: `/${code}` })).toBeVisible();
  await expectAccessible(page);

  await page.getByPlaceholder("Search code or destination").fill("nothing-matches-this");
  await expect(page.getByText(/No links match/)).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();

  await page.getByRole("button", { name: `More actions for /${code}` }).click();
  await page.getByRole("menuitem", { name: "Disable link" }).click();
  await expect(page.getByText("Disabled", { exact: true }).filter({ visible: true })).toBeVisible();
  expect((await page.request.get(`/${code}`, { maxRedirects: 0 })).status()).toBe(410);
});

test("claims a link made before signing in", async ({ page, request }) => {
  const link = await createLink(request, uniqueCode("anon"));
  await signIn(page);
  await page.getByRole("button", { name: "Claim a link" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Claim a link" });
  await dialog.getByLabel("Short code").fill(link.code);
  await dialog.getByLabel("Edit key").fill(link.edit_key);
  await dialog.getByRole("button", { name: "Claim link" }).click();
  await expect(page.getByText(`/${link.code} is now in your links`)).toBeVisible();
  await expect(page.getByRole("link", { name: `/${link.code}` })).toBeVisible();
  await expect(page.getByText("Active", { exact: true }).filter({ visible: true })).toBeVisible();
});

test("signs out from the account menu", async ({ page }) => {
  const login = await signIn(page);
  await page.getByRole("button", { name: `Account menu for ${login}` }).click();
  await expect(page.getByRole("menu")).toContainText(login);
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/links");
  await expect(page.getByRole("main").getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
});
