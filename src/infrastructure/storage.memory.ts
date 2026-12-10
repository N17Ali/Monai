import type { Transaction } from "../../shared/contracts/transaction";
import { createMemoryAccountStorage } from "../features/accounts/accounts.memory";
import { createMemoryChatStorage } from "../features/chat/chat.memory";
import { createMemoryForecastStorage } from "../features/forecast/storage";
import { createMemoryCategoryStorage } from "../features/categories/category.memory";
import { createMemoryTransactionStorage } from "../features/transactions/transaction.memory";
import type { Storage } from "./storage";

// Dev-and-test adapter. `seed` pre-populates verified transactions so callers
// that only read (for example the chat context) can be tested without writes.
export function createMemoryStorage(userId: string, seed: Transaction[] = []): Storage {
  const transactions = createMemoryTransactionStorage(userId, seed);
  return {
    forecast: createMemoryForecastStorage(),
    accounts: createMemoryAccountStorage(transactions),
    chat: createMemoryChatStorage(userId),
    categories: createMemoryCategoryStorage(userId),
    transactions,
  };
}
