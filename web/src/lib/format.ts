import type { Link } from "./api";

const DAY_MS = 86_400_000;

/** "29 Oct", or "29 Oct 2025" when it isn't this year. Always UTC, like the API. */
export function formatDay(value: string | Date, now: Date = new Date()): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const sameYear = date.getUTCFullYear() === now.getUTCFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
    timeZone: "UTC",
  });
}

/** "27 November", for screen readers. */
export function formatLongDay(value: string | Date): string {
  const date = typeof value === "string" ? new Date(`${value}`) : value;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-GB");
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

export function timeAgo(value: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${plural(days, "day")} ago`;
  return `on ${formatDay(value, now)}`;
}

export type Status =
  | { tone: "active"; label: "Active" }
  | { tone: "neutral"; label: string }
  | { tone: "warning"; label: string }
  | { tone: "danger"; label: "Expired" };

/** One status per link, worded the same everywhere: "Expires 3 Dec" and so on. */
export function linkStatus(link: Pick<Link, "disabled" | "expires_at">, now: Date = new Date()): Status {
  if (link.expires_at) {
    const expires = new Date(link.expires_at);
    if (expires.getTime() <= now.getTime()) return { tone: "danger", label: "Expired" };
    if (link.disabled) return { tone: "neutral", label: "Disabled" };
    const label = `Expires ${formatDay(expires, now)}`;
    return expires.getTime() - now.getTime() <= 7 * DAY_MS
      ? { tone: "warning", label }
      : { tone: "neutral", label };
  }
  if (link.disabled) return { tone: "neutral", label: "Disabled" };
  return { tone: "active", label: "Active" };
}

/** Split "https://host/code" into the parts the UI styles differently. */
export function splitShortUrl(shortUrl: string, code: string): { base: string; code: string } {
  const base = shortUrl.endsWith(code) ? shortUrl.slice(0, -code.length) : `${shortUrl}/`;
  return { base: base.replace(/^https?:\/\//, ""), code };
}
