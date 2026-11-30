import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export function uniqueCode(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Sign in through the real OAuth routes; the e2e server's fake GitHub accepts "user-<id>-<login>". */
export async function signIn(page: Page, login = uniqueCode("user")): Promise<string> {
  const id = Math.floor(Math.random() * 1_000_000_000);
  const start = await page.request.get("/auth/github/login?next=/links", { maxRedirects: 0 });
  const state = new URL(start.headers()["location"]!).searchParams.get("state");
  await page.goto(`/auth/github/callback?code=user-${id}-${login}&state=${state}`);
  await expect(page).toHaveURL(/\/links$/);
  return login;
}

export async function createLink(request: APIRequestContext, code: string, url = "https://example.com/e2e") {
  const response = await request.post("/api/v1/links", { data: { url, code } });
  expect(response.status()).toBe(201);
  return (await response.json()) as { code: string; short_url: string; edit_key: string; expires_at: string | null };
}

export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
