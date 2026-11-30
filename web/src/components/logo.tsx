import Link from "next/link";

/** The "/" mark: the same slash that starts every short link. */
export function Logo() {
  return (
    <Link href="/" className="flex min-h-10 items-center gap-2 text-[17px] font-semibold max-sm:min-h-11">
      <span
        aria-hidden="true"
        className="inline-flex size-6 items-center justify-center rounded-md bg-ink font-mono text-[15px] leading-none font-medium text-white"
      >
        /
      </span>
      <span className="tracking-[-0.02em]">scissor</span>
    </Link>
  );
}
