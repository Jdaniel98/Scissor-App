"use client";

import { useState } from "react";
import { ApiError, api, messageOf, qrUrl, unwrap, type CreatedLink } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { signInHref, useSession } from "@/lib/session";
import { Alert } from "./alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { FieldMessage, Input, Label } from "./ui/input";
import { CopyIcon, Spinner } from "./icons";
import { CopyButton, ShortUrl, copyText } from "./short-link";
import { useToast } from "./toast";

const URL_ERRORS = new Set(["invalid_url"]);
const CODE_ERRORS = new Set(["invalid_code", "code_taken"]);

export function ShortenForm() {
  const session = useSession();
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [created, setCreated] = useState<{ link: CreatedLink; owned: boolean } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const link = unwrap(
        await api.POST("/api/v1/links", { body: { url: url.trim(), code: code.trim() || undefined } }),
      );
      setCreated({ link, owned: session.status === "signed-in" });
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err : new Error(messageOf(err)));
    } finally {
      setBusy(false);
    }
  }

  const apiError = error instanceof ApiError ? error : null;
  const urlError = apiError && (URL_ERRORS.has(apiError.code) ? apiError.message : apiError.fieldMessage("url"));
  const codeError = apiError && (CODE_ERRORS.has(apiError.code) ? apiError.message : apiError.fieldMessage("code"));
  const generalError = error && !urlError && !codeError ? error : null;

  return (
    <section aria-label="Shorten a link" className="mx-auto max-w-[760px] rounded-xl border border-line bg-white p-6 max-sm:p-4">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="long-url">Long URL</Label>
          <Input
            id="long-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            required
            placeholder="https://example.com/a/very/long/path"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? "long-url-error" : undefined}
          />
          <FieldMessage id="long-url-error">{urlError}</FieldMessage>
        </div>
        <div className="flex flex-wrap items-start gap-3 max-sm:flex-col max-sm:items-stretch">
          <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5 max-sm:flex-none">
            <Label htmlFor="custom-code">
              Custom code <span className="font-normal text-muted">(optional)</span>
            </Label>
            <div className={`flex h-10 items-center overflow-hidden rounded-lg border max-sm:h-11 ${codeError ? "border-danger" : "border-field"}`}>
              <span aria-hidden="true" className="flex h-full items-center border-r border-line bg-wash px-2.5 font-mono text-[15px] text-muted">
                /
              </span>
              <input
                id="custom-code"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="launch-day"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={codeError ? "code-error code-help" : "code-help"}
                className="h-full min-w-0 flex-1 border-0 bg-white px-2.5 font-mono text-sm text-ink outline-none placeholder:text-subtle max-sm:text-base"
              />
            </div>
            <FieldMessage id="code-error">{codeError}</FieldMessage>
            <p id="code-help" className="text-[13px] text-muted">
              3–32 letters, digits, hyphens or underscores. Leave empty for a random code.
            </p>
          </div>
          <Button type="submit" disabled={busy} className="mt-[26px] px-[22px] text-[15px] max-sm:mt-0 max-sm:w-full">
            {busy && <Spinner />}
            {busy ? "Shortening…" : "Shorten"}
          </Button>
        </div>
        {generalError && (
          <Alert tone={apiError?.status === 429 ? "warning" : "error"} title={apiError?.status === 429 ? "Slow down a little" : undefined}>
            {apiError?.status === 429 ? "You've made a lot of links in the last minute. Try again shortly." : messageOf(generalError)}
          </Alert>
        )}
      </form>

      {created && <Result link={created.link} owned={created.owned} />}
    </section>
  );
}

function Result({ link, owned }: { link: CreatedLink; owned: boolean }) {
  return (
    <div role="status" className="mt-5 flex flex-col gap-5 border-t border-line pt-5">
      <div className="flex flex-wrap items-start gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the API, not optimizable */}
        <img src={qrUrl(link.code)} alt={`QR code for ${link.short_url}`} width={112} height={112} className="size-28 flex-none rounded-lg border border-line p-1 max-sm:hidden" />
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">Your short link</span>
            {owned ? (
              <Badge tone="active">Saved to your links</Badge>
            ) : link.expires_at ? (
              <Badge tone="neutral">Expires {formatDay(link.expires_at)}</Badge>
            ) : null}
          </div>
          <ShortUrl shortUrl={link.short_url} code={link.code} className="text-lg font-semibold" />
          <div className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2">
            <CopyButton text={link.short_url} label="Copy link" toastMessage="Link copied" />
            <Button asChild variant="outline" size="sm">
              <a href={qrUrl(link.code, "png")} download={`${link.code}-qr.png`}>
                Download QR
              </a>
            </Button>
            {owned && (
              <Button asChild variant="outline" size="sm">
                <a href={`/links/${encodeURIComponent(link.code)}`}>See clicks</a>
              </Button>
            )}
          </div>
        </div>
      </div>
      {!owned && <EditKey link={link} />}
    </div>
  );
}

function EditKey({ link }: { link: CreatedLink }) {
  const toast = useToast();
  function download() {
    const text = `Short link: ${link.short_url}\nEdit key: ${link.edit_key}\n\nUse the key to change or delete the link, or to move it into an account.\n`;
    const href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href, download: `scissor-${link.code}-edit-key.txt` });
    a.click();
    URL.revokeObjectURL(href);
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] border border-line bg-wash p-4">
      <div>
        <label htmlFor="edit-key" className="text-sm font-semibold">
          Save your edit key
        </label>
        <p className="mt-0.5 text-[13px] leading-normal text-muted">
          It&apos;s shown only once. You need it to change or delete this link, or to move it into an account later.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2">
        <Input
          id="edit-key"
          readOnly
          value={link.edit_key}
          onFocus={(e) => e.currentTarget.select()}
          className="flex-[1_1_280px] font-mono text-[13px] max-sm:col-span-2 max-sm:text-[13px]"
        />
        <Button onClick={async () => toast((await copyText(link.edit_key)) ? "Edit key copied" : "Couldn't copy; select the key instead")}>
          <CopyIcon className="size-[15px]" />
          Copy key
        </Button>
        <Button variant="outline" onClick={download}>
          Download .txt
        </Button>
      </div>
      <p className="text-[13px] leading-normal text-muted">
        Or{" "}
        <a href={signInHref("/links")} className="font-medium text-accent hover:underline">
          sign in with GitHub
        </a>{" "}
        and claim it with this key to keep it in your account; it then never expires.
      </p>
    </div>
  );
}
