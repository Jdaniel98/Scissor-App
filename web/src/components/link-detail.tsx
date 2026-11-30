"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, api, bearer, messageOf, qrUrl, unwrap, type Link as LinkT, type LinkStats } from "@/lib/api";
import { formatCount, formatDay, linkStatus, timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Alert } from "./alert";
import { ClicksChart } from "./clicks-chart";
import { ChevronLeft, Spinner } from "./icons";
import { DeleteDialog } from "./link-dialogs";
import { CopyButton, ShortUrl } from "./short-link";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { useToast } from "./toast";
import { StatusBadge } from "./ui/badge";
import { Button } from "./ui/button";
import { FieldMessage, Input, Label } from "./ui/input";
import { Switch } from "./ui/switch";

type Access = { status: "checking" } | { status: "granted"; key: string | null } | { status: "needs-key" };

function codeFromPath(): string {
  // FastAPI serves this one page for every /links/<code>; the code comes from the URL.
  const segment = window.location.pathname.split("/").filter(Boolean)[1] ?? "";
  return decodeURIComponent(segment);
}

export function LinkDetail() {
  const session = useSession();
  const [code, setCode] = useState<string | null>(null);
  const [link, setLink] = useState<LinkT | null>(null);
  const [missing, setMissing] = useState(false);
  const [stats, setStats] = useState<LinkStats | null>(null);
  const [access, setAccess] = useState<Access>({ status: "checking" });

  useEffect(() => {
    const c = codeFromPath();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the code is only known in the browser
    setCode(c);
    document.title = `/${c} · Scissor`;
    api
      .GET("/api/v1/links/{code}", { params: { path: { code: c } } })
      .then(unwrap)
      .then(setLink)
      .catch(() => setMissing(true));
  }, []);

  useEffect(() => {
    if (!code || session.status === "loading") return;
    if (session.status === "signed-out") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- derived from the session once it resolves
      setAccess({ status: "needs-key" });
      return;
    }
    api
      .GET("/api/v1/links/{code}/stats", { params: { path: { code } } })
      .then(unwrap)
      .then((s) => {
        setStats(s);
        setAccess({ status: "granted", key: null });
      })
      .catch(() => setAccess({ status: "needs-key" }));
  }, [code, session.status]);

  const signedIn = session.status === "signed-in";

  return (
    <>
      <SiteHeader current="links" wide />
      <main id="main" className="mx-auto max-w-[1200px] px-6 pt-6 pb-16 max-sm:px-4 max-sm:pt-2">
        <Link href={signedIn ? "/links" : "/"} className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hover:text-ink max-sm:min-h-11">
          <ChevronLeft />
          {signedIn ? "All links" : "Home"}
        </Link>

        {missing && (
          <div className="mt-6 rounded-xl border border-line p-8 text-center">
            <h1 className="text-xl font-semibold">No link with that code</h1>
            <p className="mt-1.5 text-sm text-muted">It may have been deleted, or the address has a typo.</p>
          </div>
        )}

        {!missing && (!link || !code) && <p className="mt-6 text-sm text-muted">Loading…</p>}

        {link && code && (
          <Loaded
            link={link}
            stats={stats}
            access={access}
            onLink={setLink}
            onUnlocked={(s, key) => {
              setStats(s);
              setAccess({ status: "granted", key });
            }}
            signedIn={signedIn}
          />
        )}
      </main>
      <SiteFooter wide />
    </>
  );
}

type LoadedProps = {
  link: LinkT;
  stats: LinkStats | null;
  access: Access;
  signedIn: boolean;
  onLink: (link: LinkT) => void;
  onUnlocked: (stats: LinkStats, key: string) => void;
};

function Loaded({ link, stats, access, signedIn, onLink, onUnlocked }: LoadedProps) {
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();
  const key = access.status === "granted" ? access.key : null;

  return (
    <>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-6 max-sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-[28px] font-medium tracking-[-0.03em] break-all max-sm:text-2xl">/{link.code}</h1>
            <StatusBadge status={linkStatus(link)} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <ShortUrl shortUrl={link.short_url} code={link.code} codeClassName="text-[13.5px]" />
            <CopyButton text={link.short_url} toastMessage="Link copied" />
          </div>
        </div>
        {stats && (
          <div className="text-right max-sm:text-left">
            <p className="text-[40px] leading-none font-bold tracking-[-0.03em] tabular-nums max-sm:text-[32px]">
              {formatCount(stats.total_clicks)} <span className="text-[15px] font-medium tracking-normal text-muted">{stats.total_clicks === 1 ? "click" : "clicks"}</span>
            </p>
            <p className="mt-2 text-[13px] text-muted">
              {stats.last_clicked_at ? `Last click ${timeAgo(stats.last_clicked_at)}` : "No clicks yet"}
              {link.created_at && ` · Created ${formatDay(link.created_at)}`}
            </p>
          </div>
        )}
      </div>

      {access.status === "needs-key" && <Unlock code={link.code} signedIn={signedIn} onUnlocked={onUnlocked} />}

      {stats && (
        <div className="mt-6">
          <ClicksChart daily={stats.daily} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-start gap-4">
        {access.status === "granted" && <Settings link={link} editKey={key} onSaved={onLink} />}
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
          <section aria-labelledby="qr-title" className="rounded-xl border border-line p-5 max-sm:flex max-sm:items-center max-sm:gap-4 max-sm:p-4">
            <h2 id="qr-title" className="text-base font-semibold max-sm:sr-only">QR code</h2>
            {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
            <img src={qrUrl(link.code)} alt={`QR code for ${link.short_url}`} width={160} height={160} className="mt-4 size-40 rounded-lg border border-line p-1 max-sm:mt-0 max-sm:size-24" />
            <div className="mt-4 flex flex-wrap gap-2 max-sm:mt-0 max-sm:flex-1">
              <Button asChild variant="outline" size="sm" className="max-sm:w-full">
                <a href={qrUrl(link.code, "png")} download={`${link.code}-qr.png`}>Download PNG</a>
              </Button>
              <Button asChild variant="outline" size="sm" className="max-sm:hidden">
                <a href={qrUrl(link.code, "svg")} download={`${link.code}-qr.svg`}>Download SVG</a>
              </Button>
            </div>
          </section>

          {access.status === "granted" && (
            <section aria-labelledby="danger-title" className="rounded-xl border border-danger-line p-5 max-sm:p-4">
              <h2 id="danger-title" className="text-base font-semibold">Delete this link</h2>
              <p className="mt-1 mb-4 text-[13px] leading-normal text-muted">Removes the link and its click history. This can&apos;t be undone.</p>
              <Button variant="danger-outline" onClick={() => setDeleting(true)} className="max-sm:w-full">
                Delete link…
              </Button>
            </section>
          )}
        </div>
      </div>

      <DeleteDialog
        code={link.code}
        clicks={stats?.total_clicks ?? 0}
        editKey={key}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() => {
          toast(`/${link.code} deleted`);
          window.location.assign(signedIn ? "/links" : "/");
        }}
      />
    </>
  );
}

function Unlock({ code, signedIn, onUnlocked }: { code: string; signedIn: boolean; onUnlocked: (stats: LinkStats, key: string) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const stats = unwrap(await api.GET("/api/v1/links/{code}/stats", { params: { path: { code } }, headers: bearer(key.trim()) }));
      onUnlocked(stats, key.trim());
    } catch (err) {
      setError(err instanceof ApiError && err.code === "edit_key_invalid" ? "That key doesn't match this link." : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="unlock-title" className="mt-6 max-w-[560px] rounded-xl border border-line p-5 max-sm:p-4">
      <h2 id="unlock-title" className="text-base font-semibold">Manage this link</h2>
      <p className="mt-1 text-[13px] leading-normal text-muted">
        {signedIn
          ? "This link isn't in your account. Enter its edit key to see clicks and change it."
          : "Enter the edit key you saved when you made it, or sign in if it's in your account."}
      </p>
      <form onSubmit={unlock} className="mt-4 flex flex-wrap items-start gap-2">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
          <Label htmlFor="unlock-key" className="sr-only">Edit key</Label>
          <Input
            id="unlock-key"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the edit key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "unlock-error" : undefined}
            className="font-mono text-[13px] max-sm:text-[13px]"
          />
          <FieldMessage id="unlock-error">{error}</FieldMessage>
        </div>
        <Button type="submit" disabled={busy || !key.trim()} className="max-sm:w-full">
          {busy && <Spinner />}
          Continue
        </Button>
      </form>
    </section>
  );
}

function toInputs(expiresAt: string | null | undefined) {
  if (!expiresAt) return { never: true, date: "", time: "23:59" };
  const iso = new Date(expiresAt).toISOString();
  return { never: false, date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

function Settings({ link, editKey, onSaved }: { link: LinkT; editKey: string | null; onSaved: (link: LinkT) => void }) {
  const toast = useToast();
  const initial = { url: link.url, active: !link.disabled, ...toInputs(link.expires_at) };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const expiresAt = form.never || !form.date ? null : `${form.date}T${form.time || "23:59"}:00Z`;
  const initialExpires = initial.never ? null : `${initial.date}T${initial.time}:00Z`;
  const changed = form.url !== initial.url || form.active !== initial.active || expiresAt !== initialExpires;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body: { url?: string; disabled?: boolean; expires_at?: string | null } = {};
    if (form.url !== initial.url) body.url = form.url.trim();
    if (form.active !== initial.active) body.disabled = !form.active;
    if (expiresAt !== initialExpires) body.expires_at = expiresAt;
    try {
      const updated = unwrap(await api.PATCH("/api/v1/links/{code}", { params: { path: { code: link.code } }, body, headers: bearer(editKey) }));
      onSaved(updated);
      setForm({ url: updated.url, active: !updated.disabled, ...toInputs(updated.expires_at) });
      toast("Changes saved");
    } catch (err) {
      setError(err instanceof ApiError ? err : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const apiError = error instanceof ApiError ? error : null;
  const urlError = apiError?.code === "invalid_url" ? apiError.message : apiError?.fieldMessage("url");
  const expiryError = apiError?.code === "invalid_expiry" ? apiError.message : apiError?.fieldMessage("expires_at");
  const other = error && !urlError && !expiryError ? (typeof error === "string" ? error : error.message) : null;

  return (
    <section aria-labelledby="settings-title" className="box-border min-w-0 flex-[999_1_520px] rounded-xl border border-line p-5 max-sm:p-4">
      <h2 id="settings-title" className="text-base font-semibold">Settings</h2>
      <form onSubmit={save} className="mt-4 flex flex-col gap-5 max-sm:gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="destination">Destination</Label>
          <Input
            id="destination"
            type="url"
            value={form.url}
            onChange={(e) => set("url", e.target.value)}
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? "destination-error destination-help" : "destination-help"}
            className="text-sm"
          />
          <FieldMessage id="destination-error">{urlError}</FieldMessage>
          <p id="destination-help" className="text-[13px] text-muted">The short link and its QR code follow the new destination as soon as you save.</p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-soft pt-5 max-sm:pt-4">
          <div>
            <p id="active-label" className="text-sm font-medium">Active</p>
            <p className="mt-0.5 text-[13px] text-muted">Turn off to stop redirecting. Visitors see a &ldquo;no longer available&rdquo; page.</p>
          </div>
          <Switch checked={form.active} onCheckedChange={(v) => set("active", v)} aria-labelledby="active-label" />
        </div>

        <fieldset className="flex flex-col gap-2 border-t border-soft pt-5 max-sm:pt-4">
          <legend className="float-left mb-2 text-sm font-medium">Expiry</legend>
          <label className="clear-both inline-flex min-h-10 items-center gap-2 text-sm max-sm:min-h-11">
            <input type="checkbox" checked={form.never} onChange={(e) => set("never", e.target.checked)} className="size-4 accent-ink max-sm:size-5" />
            Never expires
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="expiry-date" className="sr-only">Expiry date</label>
            <Input id="expiry-date" type="date" disabled={form.never} value={form.date} onChange={(e) => set("date", e.target.value)} className="w-auto px-2.5 text-sm" aria-describedby={expiryError ? "expiry-error" : undefined} />
            <label htmlFor="expiry-time" className="sr-only">Expiry time</label>
            <Input id="expiry-time" type="time" disabled={form.never} value={form.time} onChange={(e) => set("time", e.target.value)} className="w-auto px-2.5 text-sm" />
            <span className="text-[13px] text-muted">UTC</span>
          </div>
          <FieldMessage id="expiry-error">{expiryError}</FieldMessage>
        </fieldset>

        {other && <Alert>{other}</Alert>}

        <div className="flex justify-end gap-2 border-t border-soft pt-5 max-sm:pt-4">
          <Button variant="outline" disabled={!changed || busy} onClick={() => { setForm(initial); setError(null); }} className="max-sm:flex-1">
            Cancel
          </Button>
          <Button type="submit" disabled={!changed || busy} className="max-sm:flex-1">
            {busy && <Spinner />}
            Save changes
          </Button>
        </div>
      </form>
    </section>
  );
}
