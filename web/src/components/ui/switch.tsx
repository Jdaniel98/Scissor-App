"use client";

import { Switch as S } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Off uses the input-border grey (3.4:1 on white) so the control stays visible when off.
export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        "inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-field p-0.5 transition-colors data-[state=checked]:bg-ink max-sm:h-8 max-sm:w-[52px] max-sm:p-[3px]",
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-5 rounded-full bg-white transition-transform data-[state=checked]:translate-x-5 max-sm:size-[26px] max-sm:data-[state=checked]:translate-x-5" />
    </S.Root>
  );
}
