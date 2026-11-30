"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, messageOf, qrUrl, unwrap, type LinkSort, type Me, type OwnedLink } from "@/lib/api";
import { formatCount, formatDay, linkStatus, plural } from "@/lib/format";
import { signInHref, useSession } from "@/lib/session";
import { Alert } from "./alert";
import { GitHubIcon, LinkIcon, MoreIcon, PlusIcon, SearchIcon } from "./icons";
import { ClaimDialog, DeleteDialog } from "./link-dialogs";
import { CopyButton, copyText } from "./short-link";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { useToast } from "./toast";
import { StatusBadge } from "./ui/badge";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

const PAGE_SIZE = 20;

const SORTS: { value: NonNullable<LinkSort>; label: string }[] = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "-clicks", label: "Most clicked" },
  { value: "clicks", label: "Least clicked" },
];

const SIGN_IN_ERRORS: Record<string, string> = {
  unavailable: "GitHub sign-in isn't set up on this server yet.",
  cancelled: "Sign-in was cancelled on GitHub.",
  failed: "Sign-in didn't complete. Please try again.",
};

export function Dashboard() {
  const session = useSession();
  return (
    <>
      <SiteHeader current="links" wide />
      <main id="main" className="mx-auto max-w-[1200px] px-6 pt-10 pb-16 max-sm:px-4 max-sm:pt-5">
        {/* The same nodes before and after hydration, so the prerendered card is the one painted. */}
        {session.status !== "signed-in" && (
          <div className={session.status === "loading" ? "signed-out-only" : undefined}>
            <SignedOut />
          </div>
        )}
        {session.status === "signed-in" && <Links me={session.me} onChange={session.refresh} />}
      </main>
      <SiteFooter wide />
    </>
  );
}

function SignedOut() {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("signin");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after hydration
    if (reason) setProblem(SIGN_IN_ERRORS[reason] ?? SIGN_IN_ERRORS.failed!);
  }, []);
  return (
    <div className="mx-auto max-w-[520px] rounded-xl border border-line p-8 text-center max-sm:p-6">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-soft text-neutral">
        <LinkIcon className="size-[22px]" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-[-0.02em]">Your links</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Sign in with GitHub to keep your links in one place, edit them, and see their clicks. Links you make while signed in never expire.
      </p>
      {problem && <Alert className="mt-4 text-left">{problem}</Alert>}
      <Button asChild className="mt-6">
        <a href={signInHref("/links")}>
          <GitHubIcon />
          Sign in with GitHub
        </a>
      </Button>
      <p className="mt-4 text-[13px] text-muted">
        Scissor asks GitHub only for your public profile: no repositories, no email.
      </p>
    </div>
  );
}

type Page = { items: OwnedLink[]; total: number };

function Links({ me, onChange }: { me: Me; onChange: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<NonNullable<LinkSort>>("-created_at");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [claiming, setClaiming] = useState(false);
  const [deleting, setDeleting] = useState<OwnedLink | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let live = true;
    api
      .GET("/api/v1/links", { params: { query: { q: search || undefined, sort, limit: PAGE_SIZE, offset } } })
      .then(unwrap)
      .then((data) => {
        if (!live) return;
        setPage(data);
        setError(null);
      })
      .catch((err) => live && setError(messageOf(err)));
    return () => {
      live = false;
    };
  }, [search, sort, offset, version]);

  function reload() {
    setVersion((v) => v + 1);
    onChange();
  }

  async function setDisabled(link: OwnedLink, disabled: boolean) {
    try {
      unwrap(await api.PATCH("/api/v1/links/{code}", { params: { path: { code: link.code } }, body: { disabled } }));
      toast(disabled ? `/${link.code} disabled` : `/${link.code} is redirecting again`);
      reload();
    } catch (err) {
      toast(messageOf(err));
    }
  }

  const noLinksAtAll = page !== null && page.total === 0 && !search && me.link_count === 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] max-sm:text-2xl">Your links</h1>
          <p className="mt-1.5 text-sm text-muted max-sm:text-[13px]">
            {plural(me.link_count, "link")} · {plural(me.clicks_last_30_days, "click")} in the last 30 days
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setClaiming(true)} className="max-sm:hidden">
            Claim a link
          </Button>
          <Button asChild>
            <Link href="/">
              <PlusIcon />
              New link
            </Link>
          </Button>
        </div>
      </div>

      {noLinksAtAll ? (
        <EmptyState onClaim={() => setClaiming(true)} />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-3 max-sm:mt-4 max-sm:gap-2">
            <label className="flex h-10 max-w-[420px] min-w-0 flex-[1_1_280px] items-center gap-2 rounded-lg border border-field px-3 max-sm:h-11 max-sm:flex-1">
              <span className="sr-only">Search links</span>
              <SearchIcon className="text-subtle" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search code or destination"
                className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none placeholder:text-subtle max-sm:text-base"
              />
            </label>
            <label htmlFor="sort" className="text-sm text-muted max-sm:sr-only">
              Sort
            </label>
            <select
              id="sort"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as NonNullable<LinkSort>);
                setOffset(0);
              }}
              className="h-10 rounded-lg border border-field bg-white px-2.5 text-sm max-sm:h-11"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {error && <Alert className="mt-4">{error}</Alert>}

          {page === null && !error && <TableSkeleton />}

          {page && page.total === 0 && (
            <div className="mt-4 rounded-xl border border-line px-6 py-10 text-center">
              <p className="text-[15px] font-semibold">No links match &ldquo;{search}&rdquo;</p>
              <p className="mt-1 text-[13px] text-muted">Search looks at the code and the destination.</p>
              <Button variant="outline" size="sm" className="mt-3.5" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </div>
          )}

          {page && page.total > 0 && (
            <>
              <LinkTable links={page.items} onDisable={setDisabled} onDelete={setDeleting} />
              <LinkCards links={page.items} onDisable={setDisabled} onDelete={setDeleting} />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                <span>
                  Showing {formatCount(offset + 1)}–{formatCount(offset + page.items.length)} of {formatCount(page.total)}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                    Previous
                  </Button>
                  <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= page.total} onClick={() => setOffset(offset + PAGE_SIZE)}>
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
          <Button variant="outline" onClick={() => setClaiming(true)} className="mt-4 w-full sm:hidden">
            Claim a link
          </Button>
        </>
      )}

      <ClaimDialog
        open={claiming}
        onOpenChange={setClaiming}
        onClaimed={(link) => {
          toast(`/${link.code} is now in your links`);
          reload();
        }}
      />
      {deleting && (
        <DeleteDialog
          code={deleting.code}
          clicks={deleting.clicks}
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          onDeleted={() => {
            toast(`/${deleting.code} deleted`);
            reload();
          }}
        />
      )}
    </>
  );
}

type RowProps = { links: OwnedLink[]; onDisable: (link: OwnedLink, disabled: boolean) => void; onDelete: (link: OwnedLink) => void };

function detailHref(code: string) {
  return `/links/${encodeURIComponent(code)}`;
}

function LinkTable({ links, onDisable, onDelete }: RowProps) {
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-line max-md:hidden">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <thead>
          <tr className="bg-wash text-left text-muted">
            <th scope="col" className="border-b border-line px-4 py-3 font-medium">Short link</th>
            <th scope="col" className="border-b border-line px-4 py-3 font-medium">Destination</th>
            <th scope="col" className="border-b border-line px-4 py-3 text-right font-medium">Clicks</th>
            <th scope="col" className="border-b border-line px-4 py-3 font-medium">Created</th>
            <th scope="col" className="border-b border-line px-4 py-3 font-medium">Status</th>
            <th scope="col" className="border-b border-line px-4 py-3"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {links.map((link) => (
            <tr key={link.code} className="border-b border-soft last:border-b-0">
              <td className="px-4 py-3.5 whitespace-nowrap">
                <a href={detailHref(link.code)} className="font-mono text-[13.5px] font-medium text-accent hover:underline">
                  /{link.code}
                </a>
              </td>
              <td title={link.url} className="max-w-[360px] truncate px-4 py-3.5 text-neutral">{link.url}</td>
              <td className="px-4 py-3.5 text-right tabular-nums">{formatCount(link.clicks)}</td>
              <td className="px-4 py-3.5 whitespace-nowrap text-muted">{link.created_at ? formatDay(link.created_at) : "—"}</td>
              <td className="px-4 py-3.5"><StatusBadge status={linkStatus(link)} /></td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <CopyButton text={link.short_url} iconOnly label={`Copy short link /${link.code}`} toastMessage="Link copied" className="mr-1" />
                <RowMenu link={link} onDisable={onDisable} onDelete={onDelete} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LinkCards({ links, onDisable, onDelete }: RowProps) {
  return (
    <ul className="mt-4 flex flex-col gap-2.5 md:hidden">
      {links.map((link) => (
        <li key={link.code} className="rounded-xl border border-line px-3.5 pt-3.5 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <a href={detailHref(link.code)} className="flex min-h-8 items-center font-mono text-[15px] font-medium text-accent">
              /{link.code}
            </a>
            <StatusBadge status={linkStatus(link)} />
          </div>
          <p className="mt-0.5 truncate text-[13px] text-neutral">{link.url}</p>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-[13px] text-muted">
              <strong className="font-semibold text-ink">{formatCount(link.clicks)}</strong> {link.clicks === 1 ? "click" : "clicks"}
            </span>
            <span className="flex gap-1">
              <CopyButton text={link.short_url} iconOnly label={`Copy short link /${link.code}`} toastMessage="Link copied" variant="ghost" />
              <RowMenu link={link} onDisable={onDisable} onDelete={onDelete} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function RowMenu({ link, onDisable, onDelete }: { link: OwnedLink; onDisable: RowProps["onDisable"]; onDelete: RowProps["onDelete"] }) {
  const toast = useToast();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`More actions for /${link.code}`} className="text-muted data-[state=open]:border data-[state=open]:border-line data-[state=open]:bg-soft">
          <MoreIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem asChild>
          <a href={detailHref(link.code)}>Open details</a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={async () => toast((await copyText(link.short_url)) ? "Link copied" : "Couldn't copy the link")}>
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={qrUrl(link.code, "png")} download={`${link.code}-qr.png`}>Download QR</a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onDisable(link, !link.disabled)}>{link.disabled ? "Enable link" : "Disable link"}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" onSelect={() => onDelete(link)}>
          Delete…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EmptyState({ onClaim }: { onClaim: () => void }) {
  return (
    <div className="mt-6 rounded-xl border border-dashed border-field px-6 py-14 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-soft text-neutral">
        <LinkIcon className="size-[22px]" />
      </span>
      <h2 className="mt-4 text-lg font-semibold">No links yet</h2>
      <p className="mx-auto mt-1.5 max-w-[420px] text-sm leading-relaxed text-muted">
        Links you shorten while signed in show up here, with their clicks. Made one before signing in? Claim it with its edit key.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/">
            <PlusIcon />
            Shorten your first link
          </Link>
        </Button>
        <Button variant="outline" onClick={onClaim}>
          Claim a link
        </Button>
      </div>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div aria-hidden="true" className="mt-4 rounded-xl border border-line">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-soft px-4 py-4 last:border-b-0">
          <span className="h-3.5 w-24 animate-pulse rounded bg-soft" />
          <span className="h-3.5 flex-1 animate-pulse rounded bg-soft" />
          <span className="h-3.5 w-12 animate-pulse rounded bg-soft" />
        </div>
      ))}
    </div>
  );
}
