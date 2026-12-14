import type { ReactNode } from "react";
import logo from "@/assets/figma/monai-logo.png";
import { cn } from "@/lib/utils";

export function PageHeading({ title, subtitle, action, className }: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return <header className={cn("flex h-20 shrink-0 items-center justify-between gap-3 px-5", className)}>
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="relative h-11 w-[66px] shrink-0" aria-hidden="true">
        <span className="absolute top-[5px] left-1 h-[34.75px] w-[58px] overflow-hidden">
          <img alt="" className="absolute -top-[35.125px] -left-[67px] h-32 w-48 max-w-none" src={logo} />
        </span>
      </span>
      <div className="min-w-0">
        <h1 className="text-[23px] leading-[35px] font-bold">{title}</h1>
        {subtitle && <p className="text-xs leading-[18px] text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
    {action}
  </header>;
}
