"use client";

import { useState } from "react";
import { ApiError, api, bearer, messageOf, unwrap, type OwnedLink } from "@/lib/api";
import { plural } from "@/lib/format";
import { Alert } from "./alert";
import { Spinner } from "./icons";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { FieldMessage, Input, Label } from "./ui/input";

type DeleteProps = {
  code: string;
  clicks: number;
  editKey?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
};

/** Typing the code makes deleting a deliberate act; it can't be undone. */
export function DeleteDialog({ code, clicks, editKey, open, onOpenChange, onDeleted }: DeleteProps) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    if (typed !== code) return;
    setBusy(true);
    setError(null);
    try {
      unwrap(await api.DELETE("/api/v1/links/{code}", { params: { path: { code } }, headers: bearer(editKey) }));
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setTyped("");
          setError(null);
        }
      }}
    >
      <DialogContent>
        <DialogTitle>
          Delete <span className="font-mono font-medium">/{code}</span>?
        </DialogTitle>
        <DialogDescription>
          This removes the link and its {plural(clicks, "recorded click")}. Anyone who opens the short link or scans its QR code
          will get a &ldquo;not found&rdquo; page. This can&apos;t be undone.
        </DialogDescription>
        <form onSubmit={remove} className="mt-4 flex flex-col gap-1.5">
          <Label htmlFor="confirm-code">
            Type <code className="rounded bg-soft px-1.5 py-px font-mono text-[13px]">{code}</code> to confirm
          </Label>
          <Input
            id="confirm-code"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="font-mono text-[13.5px]"
          />
          {error && <Alert className="mt-2">{error}</Alert>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={typed !== code || busy}>
              {busy && <Spinner />}
              Delete link
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ClaimDialog({ open, onOpenChange, onClaimed }: { open: boolean; onOpenChange: (open: boolean) => void; onClaimed: (link: OwnedLink) => void }) {
  const [code, setCode] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  async function claim(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const clean = code.trim().replace(/^.*\//, "");
    try {
      const link = unwrap(
        await api.POST("/api/v1/links/{code}/claim", { params: { path: { code: clean } }, headers: bearer(key.trim()) }),
      );
      onOpenChange(false);
      setCode("");
      setKey("");
      onClaimed(link);
    } catch (err) {
      setError(err instanceof ApiError ? err : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const apiError = error instanceof ApiError ? error : null;
  const codeError = apiError?.code === "not_found" ? "No link has that code." : apiError?.code === "already_owned" ? apiError.message : undefined;
  const keyError = apiError?.code === "edit_key_invalid" ? "That key doesn't match this link." : undefined;
  const other = error && !codeError && !keyError ? (typeof error === "string" ? error : error.message) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Claim a link</DialogTitle>
        <DialogDescription>Made a link before signing in? Add it to your account with the edit key you saved. It then stops expiring.</DialogDescription>
        <form onSubmit={claim} className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="claim-code">Short code</Label>
            <Input
              id="claim-code"
              required
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="launch-day"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={codeError ? true : undefined}
              aria-describedby={codeError ? "claim-code-error" : undefined}
              className="font-mono text-[13.5px]"
            />
            <FieldMessage id="claim-code-error">{codeError}</FieldMessage>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="claim-key">Edit key</Label>
            <Input
              id="claim-key"
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste the key you saved"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              aria-invalid={keyError ? true : undefined}
              aria-describedby={keyError ? "claim-key-error" : undefined}
              className="font-mono text-[13px]"
            />
            <FieldMessage id="claim-key-error">{keyError}</FieldMessage>
          </div>
          {other && <Alert>{other}</Alert>}
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={busy || !code.trim() || !key.trim()}>
              {busy && <Spinner />}
              Claim link
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
