import chevron from "@/assets/figma/capture-chevron.svg?no-inline";
import receipt from "@/assets/figma/receipt.svg?no-inline";
import review from "@/assets/figma/review.svg?no-inline";
import transfer from "@/assets/figma/transfer.svg?no-inline";
import { cn } from "@/lib/utils";

const choices = [
  ["clipboard", review, "ورود پیام بانکی", "پیام را جای‌گذاری کن و پیش‌نویس بگیر"],
  ["manual", receipt, "ثبت دستی", "مبلغ، تاریخ و دسته را وارد کن"],
  ["transfer", transfer, "انتقال بین حساب‌ها", "جابه‌جایی بین حساب‌های خودت"],
] as const;

export function CaptureChoices({ onChoose, onConnectIos, className }: { onChoose: (choice: "clipboard" | "manual" | "transfer") => void; onConnectIos?: () => void; className?: string }) {
  return <div className={cn("grid gap-[11px]", className)}>
    {choices.map(([id, icon, title, description]) => <button
      aria-label={id === "clipboard" ? "خواندن پیام بانکی" : id === "manual" ? "ثبت دستی" : undefined}
      className={cn("choice-card flex min-h-16 items-center gap-2.5 rounded-[13px] border border-border px-2.5 text-start focus-visible:outline-ring", id === "clipboard" ? "bg-surface-muted" : "bg-surface")}
      key={id}
      onClick={() => onChoose(id)}
      type="button"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-[13px] bg-surface-muted"><img alt="" className="monai-icon" src={icon} /></span>
      <span className="min-w-0 flex-1"><strong className="block text-[15px] leading-[23px]">{title}</strong><small className="block text-xs leading-[18px] text-muted-foreground">{description}</small></span>
      <img alt="" className="monai-icon" src={chevron} />
    </button>)}
    {onConnectIos && <button className="choice-card hidden min-h-11 rounded-[13px] border border-border bg-surface px-3 text-start lg:block" onClick={onConnectIos} type="button">اتصال iPhone</button>}
    <p className="text-[11px] leading-[17px] text-muted-foreground">پیام‌های حاوی رمز ذخیره نمی‌شوند.</p>
  </div>;
}
