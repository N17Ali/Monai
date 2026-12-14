import close from "@/assets/figma/close.svg?no-inline";
import { Button } from "@/components/ui/button";
import { TransferForm } from "@/features/accounts/transfer-form";
import { FlowDrawer } from "@/components/ui/flow-screen";
import type { Dispatch, SetStateAction } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { CaptureChoices } from "./capture-choices";
import { CaptureDialog } from "./capture-dialog";
import { ClipboardImportDialog } from "./clipboard-import-dialog";
import { ManualTransactionDialog } from "@/features/transactions/manual-transaction-dialog";
import type { CaptureStep } from "./capture";

export type { CaptureStep } from "./capture";

function MobileCaptureSheet({ capture, onCaptureChange, onConnectIos }: { capture: CaptureStep | null; onCaptureChange: Dispatch<SetStateAction<CaptureStep | null>>; onConnectIos?: () => void }) {
  const closeAll = () => onCaptureChange(null);
  const closeNested = () => onCaptureChange("choose");
  return <><Drawer onOpenChange={(open) => !open && closeAll()} open={capture === "choose"} showSwipeHandle><DrawerContent className="capture-choice-sheet [--drawer-content-height:min(415px,calc(100dvh-24px))] [--drawer-inset:0px]"><DrawerHeader className="flex-row items-center justify-between gap-2 px-[19px] pt-3 group-data-[swipe-axis=y]/drawer-popup:text-start">
    <div><DrawerTitle className="text-[22px] leading-[33px] font-bold">ثبت تراکنش</DrawerTitle><DrawerDescription className="text-xs">روش ورود اطلاعات را انتخاب کن</DrawerDescription></div>
    <Button aria-label="بستن" className="size-11 rounded-[13px]" onClick={closeAll} size="icon" variant="secondary"><img alt="" className="monai-icon" src={close} /></Button>
    </DrawerHeader><div className="flex-1 overflow-y-auto overscroll-contain"><CaptureChoices className="px-[19px] py-[11px]" onChoose={onCaptureChange} onConnectIos={onConnectIos} /></div></DrawerContent></Drawer><ManualTransactionDialog onOpenChange={(open) => !open && closeNested()} onSaved={closeAll} open={capture === "manual"} /></>;
}

function DesktopCaptureDialogs({ capture, onCaptureChange, onConnectIos }: { capture: CaptureStep | null; onCaptureChange: Dispatch<SetStateAction<CaptureStep | null>>; onConnectIos?: () => void }) {
  return <>
    <CaptureDialog onChoose={onCaptureChange} onConnectIos={onConnectIos} onOpenChange={(open) => !open && onCaptureChange(null)} open={capture === "choose"} />
    <ManualTransactionDialog onOpenChange={(open) => !open && onCaptureChange(null)} open={capture === "manual"} />
  </>;
}

export function CaptureSheet({ capture, onCaptureChange, onCreated, onConnectIos, returnToChoices }: { capture: CaptureStep | null; onCaptureChange: Dispatch<SetStateAction<CaptureStep | null>>; onCreated: (id?: string) => void; onConnectIos?: () => void; returnToChoices: boolean }) {
  const isMobile = useIsMobile();
  const back = () => onCaptureChange(returnToChoices ? "choose" : null);
  return <>
    {isMobile ? <MobileCaptureSheet capture={capture} onCaptureChange={onCaptureChange} onConnectIos={onConnectIos} />
      : <DesktopCaptureDialogs capture={capture} onCaptureChange={onCaptureChange} onConnectIos={onConnectIos} />}
    <ClipboardImportDialog onBack={back} onDone={() => onCaptureChange(null)} onCreated={onCreated} open={capture === "clipboard"} />
    <FlowDrawer open={capture === "transfer"} onBack={back} title="انتقال بین حساب‌ها" subtitle="ثبت تراکنش">
      {capture === "transfer" && <TransferForm onCancel={back} onSaved={() => onCaptureChange(null)} />}
    </FlowDrawer>
  </>;
}
