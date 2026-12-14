import type { UIMessage } from "ai";
import { FINANCIAL_WIDGET_PART, MAX_CHAT_WIDGETS, widgetToolOutputSchema, type AiWidget } from "@shared/contracts/ai-widget";
import { Markdown } from "@/components/ai-elements/markdown";
import { FinancialWidget } from "./registry";

type VisiblePart = { key: number } & (
  { kind: "text" | "pending" | "fallback"; text: string } | { kind: "widget"; widget: AiWidget }
);

export function visibleAssistantParts(message: UIMessage, streaming = false) {
  let widgetCount = 0;
  const parts = message.parts.flatMap<VisiblePart>((part, index) => {
    if (part.type === "text" && part.text) return [{ kind: "text" as const, key: index, text: part.text }];
    if (part.type !== FINANCIAL_WIDGET_PART) return [];
    const widgetPart = part as typeof part & { state?: unknown; output?: unknown };
    if (widgetPart.state === "output-available") {
      const output = widgetToolOutputSchema.safeParse(widgetPart.output);
      if (!output.success) return [{ kind: "fallback" as const, key: index, text: "داده معتبر برای نمایش آماده نشد." }];
      if (output.data.widget) {
        if (widgetCount >= MAX_CHAT_WIDGETS) return [];
        widgetCount += 1;
        return [{ kind: "widget" as const, key: index, widget: output.data.widget }];
      }
      return [{ kind: "fallback" as const, key: index, text: output.data.summary.message ?? "داده‌ای برای نمایش در دسترس نیست." }];
    }
    if (widgetPart.state === "output-error" || widgetPart.state === "output-denied") {
      return [{ kind: "fallback" as const, key: index, text: "نمایش داده‌ها ممکن نبود." }];
    }
    if (streaming && (widgetPart.state === "input-streaming" || widgetPart.state === "input-available")) {
      return [{ kind: "pending" as const, key: index, text: "در حال آماده‌سازی نمایش داده‌ها…" }];
    }
    return [];
  });
  const fallback = !streaming && widgetCount === 0 ? parts.filter((part) => part.kind === "fallback").at(-1) : undefined;
  const pending = streaming && widgetCount === 0 ? parts.find((part) => part.kind === "pending") : undefined;
  return parts.filter((part) => part.kind === "text" || part.kind === "widget" || part === fallback || part === pending);
}

export function ChatMessageParts({ parts, onRefresh }: { parts: ReturnType<typeof visibleAssistantParts>; onRefresh?: () => void }) {
  return parts.map((part) => {
    if (part.kind === "text") return <Markdown content={part.text} key={part.key} />;
    if (part.kind === "widget") return <FinancialWidget key={part.key} onRefresh={onRefresh} widget={part.widget} />;
    return <p className="rounded bg-background p-3 text-sm text-muted-foreground" key={part.key} role="status">{part.text}</p>;
  });
}
