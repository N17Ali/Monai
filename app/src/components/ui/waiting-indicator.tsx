import { ThinkingDots } from "@/components/ai-elements/thinking";
import { cn } from "@/lib/utils";

export function WaitingIndicator({ label = "در حال بارگذاری", className }: { label?: string; className?: string }) {
  return <div className={cn("flex min-h-24 items-center justify-center", className)}>
    <ThinkingDots label={label} />
  </div>;
}
