import { queryOptions } from "@tanstack/react-query";
import type { AccountProjection } from "@shared/contracts/accounts";
import { api } from "@/shared/api/client";

export const accountsQuery = queryOptions({
  queryKey: ["accounts"],
  queryFn: () => api<AccountProjection>("/api/accounts"),
});

export const accountHistoryQuery = queryOptions({
  queryKey: ["accounts", "history"],
  queryFn: () => api<AccountProjection>("/api/accounts?history"),
});
