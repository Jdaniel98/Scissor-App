import { cn } from "@/lib/utils";
import type { Status } from "@/lib/format";

const tones: Record<Status["tone"], string> = {
  active: "bg-success-bg text-success",
  neutral: "bg-soft text-neutral",
  warning: "bg-warn-bg text-warn",
  danger: "bg-error-bg text-error",
};

export function Badge({ tone, children, className }: { tone: Status["tone"]; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  return <Badge tone={status.tone}>{status.label}</Badge>;
}
