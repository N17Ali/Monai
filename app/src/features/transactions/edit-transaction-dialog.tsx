import { FlowDrawer } from "@/components/ui/flow-screen";
import { rialToToman } from "@shared/money";
import type { Transaction } from "@shared/contracts/transaction";
import { TransactionForm, transactionFormDate } from "./transaction-form";
import { useUpdateTransaction } from "./api";

function editDefaults(transaction: Transaction) {
  const kind = transaction.kind === "refund" || transaction.kind === "income" || transaction.kind === "transfer_in"
    ? transaction.kind === "refund" ? "income" : transaction.kind
    : transaction.kind === "transfer_out" ? "transfer_out" : "expense";
  return {
    kind,
    amountToman: rialToToman(transaction.amountRial),
    occurredAt: transactionFormDate(transaction.occurredAt),
    note: transaction.userNote ?? "",
    accountRef: transaction.accountRef,
    categoryId: transaction.categoryId,
  } as const;
}

export function EditTransactionDialog({ transaction, open, onOpenChange, onDelete }: { transaction: Transaction | null; open: boolean; onOpenChange: (value: boolean) => void; onDelete: (transaction: Transaction) => void }) {
  const mutation = useUpdateTransaction();
  return <FlowDrawer open={open && transaction != null} onBack={() => onOpenChange(false)} title="ویرایش تراکنش" subtitle={transaction?.userNote ?? undefined}>
    {open && transaction && <TransactionForm
      key={transaction.id}
      defaultValues={editDefaults(transaction)}
      resetKey={transaction.id}
      pending={mutation.isPending}
      submitLabel="ذخیره تغییرات"
      onCancel={() => onOpenChange(false)}
      onDelete={() => onDelete(transaction)}
      onSubmit={(values) => mutation.mutate({ id: transaction.id, ...values }, { onSuccess: () => onOpenChange(false) })}
      onCategoryOnlySubmit={(categoryId) => mutation.mutate({ id: transaction.id, categoryId }, { onSuccess: () => onOpenChange(false) })}
    />}
  </FlowDrawer>;
}
