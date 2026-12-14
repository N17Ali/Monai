import { Delete01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { infiniteQueryOptions, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { createElement } from "react";
import { toast } from "sonner";
import { transactionListResponseSchema } from "@shared/contracts/api";
import type { VerifiedTransactionUpdateInput } from "@shared/contracts/transaction";
import { accountsQuery } from "@/features/accounts/api";
import { api } from "@/shared/api/client";
import { categoryPreferencesQuery } from "@/features/categories/api";

export const TRANSACTIONS_PAGE_SIZE = 50;

export const transactionKeys = { all: ["transactions"] as const };
export const transactionsQuery = queryOptions({
  queryKey: transactionKeys.all,
  queryFn: async () => {
    let page = transactionListResponseSchema.parse(await api<unknown>("/api/transactions"));
    const transactions = [...page.transactions];
    while (page.nextCursor) {
      const params = new URLSearchParams({ cursor: page.nextCursor });
      page = transactionListResponseSchema.parse(await api<unknown>(`/api/transactions?${params}`));
      transactions.push(...page.transactions);
    }
    return { transactions, nextCursor: null };
  },
});

export function transactionsInfiniteQuery(limit = TRANSACTIONS_PAGE_SIZE) {
  return infiniteQueryOptions({
    queryKey: [...transactionKeys.all, "pages", limit],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (pageParam) params.set("cursor", pageParam);
      const payload = transactionListResponseSchema.parse(await api<unknown>(`/api/transactions?${params}`));
      return { transactions: payload.transactions, nextCursor: payload.nextCursor ?? null };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useUpdateTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...values }: { id: string } & (VerifiedTransactionUpdateInput | { categoryId: string | null })) => {
      const path = `/api/transactions/${encodeURIComponent(id)}${"kind" in values ? "" : "/category"}`;
      return api(path, { method: "PATCH", body: JSON.stringify(values) });
    },
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: transactionKeys.all }), queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }), queryClient.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey })]);
      toast.success("تراکنش ویرایش شد");
    },
    onError: () => toast.error("ویرایش تراکنش انجام نشد"),
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: transactionKeys.all }), queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }), queryClient.invalidateQueries({ queryKey: categoryPreferencesQuery.queryKey })]);
      toast.success("تراکنش حذف شد", {
        className: "transaction-deleted-toast",
        icon: createElement(HugeiconsIcon, { "aria-hidden": true, icon: Delete01Icon, size: 18 }),
      });
    },
    onError: () => toast.error("حذف تراکنش انجام نشد"),
  });
}
