"use client";

import { splitShortUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyIcon } from "./icons";
import { useToast } from "./toast";
import { Button, type ButtonProps } from "./ui/button";

/** host/ in the body face, the code in mono: the code is the part people type. */
export function ShortUrl({ shortUrl, code, className, codeClassName }: { shortUrl: string; code: string; className?: string; codeClassName?: string }) {
  const parts = splitShortUrl(shortUrl, code);
  return (
    <a href={shortUrl} className={cn("font-medium break-all text-accent hover:underline", className)}>
      {parts.base}
      <span className={cn("font-mono text-[0.95em]", codeClassName)}>{parts.code}</span>
    </a>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyButton({ text, label = "Copy", toastMessage = "Copied", iconOnly = false, ...props }: { text: string; label?: string; toastMessage?: string; iconOnly?: boolean } & ButtonProps) {
  const toast = useToast();
  return (
    <Button
      variant="outline"
      size={iconOnly ? "icon" : "sm"}
      aria-label={iconOnly ? label : undefined}
      onClick={async () => toast((await copyText(text)) ? toastMessage : "Couldn't copy; select the text instead")}
      {...props}
    >
      <CopyIcon className="size-[15px]" />
      {!iconOnly && label}
    </Button>
  );
}
