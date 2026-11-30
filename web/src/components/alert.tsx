import { cn } from "@/lib/utils";
import { AlertIcon } from "./icons";

export function Alert({ tone = "error", title, children, className }: { tone?: "error" | "warning"; title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[13px] leading-normal",
        tone === "warning" ? "border-[#fde68a] bg-warn-bg text-warn" : "border-danger-line bg-error-bg text-error",
        className,
      )}
    >
      <AlertIcon className="mt-px size-[18px]" />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
