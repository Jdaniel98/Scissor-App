import { expect, test } from "@playwright/test";
import { createLink, expectAccessible, uniqueCode } from "./helpers";

test("shortens a link without signing in, and shows the edit key once", async ({ page }) => {
  const code = uniqueCode("launch");
  await page.goto("/");
  await expectAccessible(page);

  await page.getByLabel("Long URL").fill("https://example.com/products/launch?utm_source=newsletter");
  await page.getByLabel(/Custom code/).fill(code);
  await page.getByRole("button", { name: "Shorten" }).click();

  const form = page.getByRole("region", { name: "Shorten a link" });
  await expect(form.getByRole("link", { name: new RegExp(`/${code}$`) })).toBeVisible();
  await expect(form.getByText(/^Expires \d{1,2} [A-Z][a-z]{2}$/)).toBeVisible();
  await expect(page.getByLabel("Save your edit key")).toHaveValue(/^[\w-]{30,}$/);
  await expectAccessible(page);

  const redirect = await page.request.get(`/${code}`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers()["location"]).toBe("https://example.com/products/launch?utm_source=newsletter");
});

test("explains a refused destination next to the field", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Long URL").fill("http://192.168.1.1/admin");
  await page.getByRole("button", { name: "Shorten" }).click();
  const field = page.getByLabel("Long URL");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#long-url-error")).toBeVisible();
});

test("says when a custom code is taken", async ({ page, request }) => {
  const code = uniqueCode("taken");
  await createLink(request, code);
  await page.goto("/");
  await page.getByLabel("Long URL").fill("https://example.com/other");
  await page.getByLabel(/Custom code/).fill(code);
  await page.getByRole("button", { name: "Shorten" }).click();
  await expect(page.locator("#code-error")).toContainText(/in use/i);
});

test("gone and missing links get their own pages and status codes", async ({ page, request }) => {
  const missing = await page.goto("/no-such-link-here");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "No link here" })).toBeVisible();
  await expectAccessible(page);

  const link = await createLink(request, uniqueCode("paused"));
  const off = await request.patch(`/api/v1/links/${link.code}`, {
    data: { disabled: true },
    headers: { Authorization: `Bearer ${link.edit_key}` },
  });
  expect(off.ok()).toBeTruthy();
  const gone = await page.goto(`/${link.code}`);
  expect(gone?.status()).toBe(410);
  await expect(page.getByRole("heading", { name: "This link is no longer available" })).toBeVisible();
});
