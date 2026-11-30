import Link from "next/link";
import { Logo } from "./logo";

export function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <div className="mx-auto max-w-[1120px] px-6 py-3 max-sm:px-4 max-sm:py-2">
          <Logo />
        </div>
      </header>
      <main id="main" className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="max-w-[440px] text-center">
          <p aria-hidden="true" className="font-mono text-5xl font-medium text-line">/</p>
          <h1 className="mt-4 text-2xl font-bold tracking-[-0.02em]">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
          <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white hover:bg-ink/85">
            Make your own short link
          </Link>
        </div>
      </main>
    </div>
  );
}
