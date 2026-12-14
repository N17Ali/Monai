import back from "@/assets/figma/back.svg?no-inline";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-heading";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useManualTransaction } from "@/features/imports/capture";
import { newTransactionFormValues, TransactionForm } from "./transaction-form";

export function ManualForm({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const mutation = useManualTransaction();
  return <TransactionForm defaultValues={newTransactionFormValues()} resetKey="new" pending={mutation.isPending} submitLabel="ثبت تراکنش" onCancel={onCancel} onSubmit={(values) => mutation.mutate(values, { onSuccess: onDone })} />;
}

export function ManualTransactionDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (value: boolean) => void; onSaved?: () => void }) {
  const close = () => onOpenChange(false);
  return <Drawer onOpenChange={onOpenChange} open={open}>
    <DrawerContent className="manual-transaction-sheet bg-background [--drawer-content-height:100dvh] [--drawer-content-max-height:100dvh] [--drawer-inset:0px] max-lg:rounded-none lg:mx-auto lg:max-w-2xl lg:[--drawer-content-height:min(720px,95dvh)] lg:[--drawer-inset:8px]">
      <DrawerTitle className="sr-only">ثبت دستی تراکنش</DrawerTitle>
      <PageHeading action={<Button aria-label="بازگشت" className="size-11 rounded-[13px]" onClick={close} size="icon" variant="secondary">
        <img alt="" className="monai-icon rotate-180" src={back} />
      </Button>} subtitle="ثبت تراکنش" title="ثبت دستی" />
      {open && <ManualForm onCancel={close} onDone={onSaved ?? close} />}
    </DrawerContent>
  </Drawer>;
}
