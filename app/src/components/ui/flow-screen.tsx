import type { ComponentProps, ReactNode } from "react";
import back from "@/assets/figma/back.svg?no-inline";
import { Button } from "./button";
import { Drawer, DrawerContent } from "./drawer";
import { PageHeading } from "./page-heading";
import { cn } from "@/lib/utils";

export function FlowHeading({ title, subtitle, onBack }: { title: string; subtitle?: ReactNode; onBack: () => void }) {
  return <PageHeading action={<Button aria-label="بازگشت" className="size-11 rounded-[13px]" onClick={onBack} size="icon" type="button" variant="secondary">
    <img alt="" className="monai-icon rotate-180" src={back} />
  </Button>} subtitle={subtitle} title={title} />;
}

export function FlowDrawer({ open, onBack, title, subtitle, initialFocus, children }: {
  open: boolean; onBack: () => void; title: string; subtitle?: string; initialFocus?: ComponentProps<typeof DrawerContent>["initialFocus"]; children: ReactNode;
}) {
  return <Drawer open={open} onOpenChange={(next) => { if (!next) onBack(); }}>
    <DrawerContent aria-label={title} className="flow-drawer" initialFocus={initialFocus}>
      <FlowHeading onBack={onBack} subtitle={subtitle} title={title} />
      {children}
    </DrawerContent>
  </Drawer>;
}

export function FlowActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flow-actions", className)}>{children}</div>;
}

export function FlowButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button className={cn("flow-button", className)} {...props} />;
}
