import type { FormHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function PromptInput({ className, ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return <form className={cn("flex items-end gap-2 rounded-2xl border border-border bg-surface px-1.5 py-0.5", className)} {...props} />;
}

export function PromptInputTextarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <Textarea className={cn("min-h-12 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent", className)} {...props} />;
}

export function PromptInputSubmit({ disabled, children = "ارسال" }: { disabled?: boolean; children?: React.ReactNode }) {
  return <Button className="w-[68px] rounded-[15px] px-1 text-[13px] font-bold" disabled={disabled} type="submit">{children}</Button>;
}
