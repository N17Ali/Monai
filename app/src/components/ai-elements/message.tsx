import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Message({ from, className, ...props }: HTMLAttributes<HTMLDivElement> & { from: "user" | "assistant" | "system" }) {
  return <div className={cn("flex justify-start", className)} data-role={from} {...props} />;
}

export function MessageContent({ from, className, ...props }: HTMLAttributes<HTMLDivElement> & { from: "user" | "assistant" | "system" }) {
  return <div className={cn("rounded-[16px] border border-border px-3 py-3 text-sm leading-7", from === "user" ? "min-h-14 w-[81%] bg-surface-muted text-foreground" : "w-full bg-surface text-foreground", className)} {...props} />;
}

export function MessageResponse({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("whitespace-pre-wrap", className)} {...props} />;
}
