import type { Transaction } from "../../../shared/contracts/transaction";
import type { TransferLink } from "../../../shared/contracts/accounts";

export const transferWindowMs = 10 * 60 * 1000;

export function transferSmsMatches(draft: Transaction, leg: Transaction, accountRef: string) {
  const outgoing = leg.kind === "transfer_out" || leg.kind === "cash_withdrawal";
  const sameDirection = outgoing
    ? draft.kind === "expense" || draft.kind === "transfer_out" || draft.kind === "cash_withdrawal"
    : leg.kind === "transfer_in" && (draft.kind === "income" || draft.kind === "transfer_in");
  return draft.status === "needs_review" && draft.source !== "manual" && !draft.dateWasInferred &&
    leg.status === "verified" && leg.source === "manual" && !leg.smsObservedAt &&
    leg.accountRef === accountRef && leg.amountRial > 0 && draft.amountRial === leg.amountRial && sameDirection &&
    Math.abs(Date.parse(leg.occurredAt) - Date.parse(draft.occurredAt)) <= transferWindowMs;
}

export function transferSmsCandidates(draft: Transaction, legs: Transaction[], links: TransferLink[], accountRef: string) {
  const linked = new Set(links.flatMap((link) => [link.outTxId, link.inTxId]));
  return legs.filter((item) => linked.has(item.id) && transferSmsMatches(draft, item, accountRef));
}
