"use client";

import { useRef, useState } from "react";
import type { LinkStats } from "@/lib/api";
import { formatCount, formatDay, formatLongDay, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

type Day = LinkStats["daily"][number];

/**
 * A round axis top with room above the peak for its tooltip, and a whole number halfway:
 * 31 → 40, 5 → 8, 1 → 2, 0 → 4.
 */
export function niceTop(peak: number): number {
  if (peak <= 0) return 4;
  const target = peak * 1.1;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 1.5, 2, 2.5, 4, 5, 8, 10]) {
    const top = m * magnitude;
    if (top >= target && Number.isInteger(top / 2)) return top;
  }
  return 10 * magnitude;
}

/**
 * One tab stop for the whole chart; Left/Right/Home/End move between days (roving
 * tabindex). Hover and focus show the same tooltip. The table view gives the raw numbers.
 */
export function ClicksChart({ daily }: { daily: Day[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(daily.length - 1);
  const [asTable, setAsTable] = useState(false);
  const bars = useRef<(HTMLButtonElement | null)[]>([]);

  const peak = Math.max(0, ...daily.map((d) => d.clicks));
  const peakIndex = peak > 0 ? daily.findIndex((d) => d.clicks === peak) : -1;
  const top = niceTop(peak);
  const total = daily.reduce((sum, d) => sum + d.clicks, 0);
  const shown = active ?? (peakIndex >= 0 ? peakIndex : null);
  const first = daily[0];
  const last = daily[daily.length - 1];

  function move(to: number) {
    const next = Math.max(0, Math.min(daily.length - 1, to));
    setFocusIndex(next);
    setActive(next);
    bars.current[next]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent, i: number) {
    const keys: Record<string, number> = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: daily.length - 1 };
    const to = keys[event.key];
    if (to === undefined) return;
    event.preventDefault();
    move(to);
  }

  const labelIdx = [0, Math.round((daily.length - 1) / 4), Math.round((daily.length - 1) / 2), Math.round(((daily.length - 1) * 3) / 4), daily.length - 1];

  return (
    <section aria-labelledby="chart-title" className="rounded-xl border border-line px-5 pt-5 pb-4 max-sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="chart-title" className="text-base font-semibold max-sm:text-[15px]">Clicks per day</h2>
        <span className="text-[13px] text-muted max-sm:text-xs">
          Last 30 days, UTC · <span className="max-sm:hidden">hover or focus</span><span className="sm:hidden">tap</span> a bar for its count
        </span>
      </div>

      {asTable ? (
        <div className="mt-4 max-h-[260px] overflow-y-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <caption className="sr-only">Clicks per day</caption>
            <thead className="sticky top-0 bg-wash text-left text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Day</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date} className="border-t border-soft">
                  <td className="px-3 py-1.5">{formatDay(d.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCount(d.clicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-8 flex gap-3">
          <div aria-hidden="true" className="-mt-[7px] mb-[7px] flex h-[200px] min-w-[18px] flex-col justify-between text-right text-xs text-muted tabular-nums max-sm:h-[140px]">
            <span>{top}</span>
            <span>{top / 2}</span>
            <span>0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div
              role="group"
              aria-roledescription="bar chart"
              aria-label={`Clicks per day from ${first ? formatLongDay(first.date) : ""} to ${last ? formatLongDay(last.date) : ""}: ${plural(total, "click")} in total${peak > 0 ? `, peak of ${peak}` : ""}. Use the arrow keys to move between days.`}
              className="relative flex h-[200px] items-end gap-1 border-b border-axis bg-[linear-gradient(var(--color-line)_1px,transparent_1px)] bg-[length:100%_50%] max-sm:h-[140px] max-sm:gap-0.5"
              onMouseLeave={() => setActive(null)}
            >
              {daily.map((d, i) => {
                const pct = (d.clicks / top) * 100;
                const isShown = shown === i;
                const strong = i === peakIndex || active === i;
                return (
                  <div key={d.date} className="relative flex h-full min-w-0 flex-1 items-end">
                    <button
                      ref={(el) => {
                        bars.current[i] = el;
                      }}
                      type="button"
                      tabIndex={i === focusIndex ? 0 : -1}
                      aria-label={`${formatLongDay(d.date)}, ${plural(d.clicks, "click")}`}
                      onMouseEnter={() => setActive(i)}
                      onFocus={() => {
                        setFocusIndex(i);
                        setActive(i);
                      }}
                      onBlur={() => setActive(null)}
                      onClick={() => setActive(i)}
                      onKeyDown={(e) => onKeyDown(e, i)}
                      className="group flex h-full w-full items-end focus-visible:outline-none"
                    >
                      <span
                        className={cn(
                          "block w-full rounded-t-[3px] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent max-sm:rounded-t-[2px]",
                          strong ? "bg-accent-strong" : "bg-accent",
                        )}
                        style={{ height: `${Math.max(pct, d.clicks > 0 ? 1.5 : 0)}%` }}
                      />
                    </button>
                    {isShown && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "pointer-events-none absolute z-10 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white",
                          i < 4 ? "left-0" : i > daily.length - 5 ? "right-0" : "left-1/2 -translate-x-1/2",
                        )}
                        style={{ bottom: `calc(${pct}% + 8px)` }}
                      >
                        {formatDay(d.date)} · {plural(d.clicks, "click")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div aria-hidden="true" className="mt-2 flex justify-between text-xs text-muted">
              {labelIdx.map((idx, n) => (
                <span key={idx} className={n % 2 === 1 ? "max-sm:hidden" : undefined}>
                  {daily[idx] ? formatDay(daily[idx].date) : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <button type="button" onClick={() => setAsTable((v) => !v)} className="mt-3 min-h-9 text-[13px] font-medium text-accent hover:underline">
        {asTable ? "Show as chart" : "Show as table"}
      </button>
    </section>
  );
}
