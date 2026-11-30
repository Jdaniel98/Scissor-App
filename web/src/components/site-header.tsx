"use client";

import Link from "next/link";
import { useRef } from "react";
import type { Me } from "@/lib/api";
import { signInHref, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { ChevronDown, GitHubIcon } from "./icons";
import { Logo } from "./logo";

type Props = { current?: "links"; wide?: boolean };

export function SiteHeader({ current, wide = false }: Props) {
  const session = useSession();
  return (
    <header className="border-b border-line">
      <div className={cn("mx-auto flex items-center justify-between gap-4 px-6 py-3 max-sm:px-4 max-sm:py-2", wide ? "max-w-[1200px]" : "max-w-[1120px]")}>
        <div className="flex items-center gap-6">
          <Logo />
          {session.status === "signed-in" && (
            <nav aria-label="Main" className="flex gap-1 max-sm:hidden">
              <NavLink href="/links" current={current === "links"}>Links</NavLink>
              <NavLink href="/docs">API docs</NavLink>
            </nav>
          )}
        </div>
        <div className="flex min-h-10 min-w-[180px] items-center justify-end gap-2 max-sm:min-w-0">
          {session.status === "signed-in" && <AccountMenu me={session.me} />}
          {session.status !== "signed-in" && (
            <div className={cn("flex items-center gap-2", session.status === "loading" && "signed-out-only")}>
              <a href="/docs" className="inline-flex h-10 items-center px-3 text-sm text-muted hover:text-ink max-sm:hidden">
                API docs
              </a>
              <Button asChild variant="outline">
                <a href={signInHref("/links")}>
                  <GitHubIcon />
                  <span className="max-sm:hidden">Sign in with GitHub</span>
                  <span className="sm:hidden">Sign in</span>
                </a>
              </Button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function NavLink({ href, current, children }: { href: string; current?: boolean; children: React.ReactNode }) {
  const cls = cn("rounded-md px-3 py-2 text-sm", current ? "bg-soft font-medium" : "text-muted hover:text-ink");
  if (href.startsWith("/docs")) return <a href={href} className={cls}>{children}</a>;
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={cls}>
      {children}
    </Link>
  );
}

export function Avatar({ me, size = 32 }: { me: Me; size?: number }) {
  if (me.avatar_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a static export has no image optimizer
      <img src={me.avatar_url} alt="" width={size} height={size} className="rounded-full bg-line" style={{ width: size, height: size }} />
    );
  }
  return (
    <span aria-hidden="true" className="flex items-center justify-center rounded-full bg-line text-[13px] font-semibold text-neutral before:content-[attr(data-initial)]" data-initial={me.login.slice(0, 1).toUpperCase()} style={{ width: size, height: size }} />
  );
}

function AccountMenu({ me }: { me: Me }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex h-10 items-center gap-2.5 rounded-lg border border-transparent pr-2 pl-1 data-[state=open]:border-line data-[state=open]:bg-soft max-sm:h-11">
          <Avatar me={me} />
          {/* The name includes the visible login, so voice control users can say what they see. */}
          <span className="text-sm font-medium">
            <span className="sr-only">Account menu for </span>
            <span className="max-sm:sr-only">{me.login}</span>
          </span>
          <ChevronDown className="text-muted transition-transform in-data-[state=open]:rotate-180" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <div className="mb-1.5 border-b border-soft px-2.5 pt-2 pb-2.5">
            <p className="text-xs text-muted">Signed in with GitHub as</p>
            <p className="mt-0.5 text-sm font-semibold">{me.login}</p>
          </div>
          <DropdownMenuItem asChild>
            <Link href="/links">Your links</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/docs">API docs</a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => form.current?.requestSubmit()}>Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <form ref={form} method="post" action="/auth/logout" hidden />
    </>
  );
}
