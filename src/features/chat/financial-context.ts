import { tool } from "ai";
import { z } from "zod";
import type { AccountProjection } from "../../../shared/contracts/accounts";
import type { Transaction } from "../../../shared/contracts/transaction";
import { rialToToman } from "../../../shared/money";
import { summarizeBalances, withLegacyBalances } from "../../../shared/parsing/balance";
import { containsSensitiveCode } from "../../../shared/parsing/sms";
import { formatJalaliDateTime } from "../../../shared/parsing/jalali";

const jalaliDate = z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/);
const MAX_ITEMS = 20;

export function minimizeFinancialNote(note: string | null): string | null {
  if (note === null || containsSensitiveCode(note)) return null;
  return note
    .replace(/[0-9۰-۹٠-٩](?:[\s.\-]*[0-9۰-۹٠-٩]){5,}/g, "••••")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "••••");
}

export function createTransactionItemsTool(transactions: Transaction[]) {
  return tool({
    description: "Get at most 20 verified transaction amounts and kinds in a specified Jalali date range, newest first.",
    inputSchema: z.strictObject({ fromJalali: jalaliDate, toJalali: jalaliDate }),
    execute: async ({ fromJalali, toJalali }) => {
      const items = [];
      for (const transaction of transactions) {
        const time = formatJalaliDateTime(transaction.occurredAt);
        const day = time.slice(0, 10);
        if (day < fromJalali || day > toJalali) continue;
        if (items.length === MAX_ITEMS) return { items, truncated: true };
        items.push({ kind: transaction.kind, amountToman: rialToToman(transaction.amountRial), occurredAt: time });
      }
      return { items, truncated: false };
    },
  });
}

export function createAccountBalancesTool(transactions: Transaction[], projection?: AccountProjection) {
  return tool({
    description: "Get the total latest known balance and up to 20 masked account balances with their Jalali timestamps.",
    inputSchema: z.strictObject({}),
    execute: async () => {
      if (projection) {
        const toman = (value: number | null) => value === null ? null : rialToToman(value);
        return {
          totalToman: toman(projection.totalRial),
          unassignedTransactionCount: projection.unassignedTransactionCount,
          truncated: projection.accounts.length > MAX_ITEMS,
          accounts: projection.accounts.slice(0, MAX_ITEMS).map((balance) => ({
            account: balance.maskedIdentifier ? `••••${balance.maskedIdentifier.slice(-4)}` : null,
            balanceToman: toman(balance.balanceRial),
            asOf: balance.asOf ? formatJalaliDateTime(balance.asOf) : null,
            computedThrough: balance.computedThrough ? formatJalaliDateTime(balance.computedThrough) : null,
            confidence: balance.confidence,
          })),
        };
      }
      const { accounts, totalRial } = summarizeBalances(withLegacyBalances(transactions));
      return {
        totalToman: rialToToman(totalRial),
        truncated: accounts.length > MAX_ITEMS,
        accounts: accounts.slice(0, MAX_ITEMS).map((balance) => ({
          account: balance.account.replace(/[0-9۰-۹٠-٩][0-9۰-۹٠-٩\s.\-]{2,}[0-9۰-۹٠-٩]/g, (digits) => `••••${digits.slice(-4)}`),
          balanceToman: rialToToman(balance.balanceRial),
          asOf: formatJalaliDateTime(balance.asOf),
        })),
      };
    },
  });
}
