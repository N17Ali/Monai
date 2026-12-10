import type { AccountStorage } from "../features/accounts/accounts.storage";
import type { ChatStorage } from "../features/chat/chat.storage";
import type { ForecastStorage } from "../features/forecast/storage";
import type { CategoryStorage } from "../features/categories/category.storage";
import type { TransactionStorage } from "../features/transactions/transaction.storage";

// One composed storage port. A per-backend factory builds a concrete
// implementation, so the application module depends on this seam rather than
// on D1.
export type Storage = {
  forecast?: ForecastStorage;
  accounts?: AccountStorage;
  chat: ChatStorage;
  categories: CategoryStorage;
  transactions: TransactionStorage;
};
