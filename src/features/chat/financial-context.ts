import { tool } from "ai";
import { z } from "zod";
import type { Transaction } from "../../../shared/contracts/transaction";
import { rialToToman } from "../../../shared/money";
import { summarizeBalances, withLegacyBalances } from "../../../shared/parsing/balance";
import { formatJalaliDateTime } from "../../../shared/parsing/jalali";

const jalaliDate = z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/);
const MAX_ITEMS = 20;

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

export function createAccountBalancesTool(transactions: Transaction[]) {
  return tool({
    description: "Get the total latest known balance and up to 20 masked account balances with their Jalali timestamps.",
    inputSchema: z.strictObject({}),
    execute: async () => {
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
