import { queryOptions } from "@tanstack/react-query";
import { categoryListSchema, categoryPreferencesSchema, type CategoryRule } from "@shared/contracts/category";
import { api } from "@/shared/api/client";

export const categoryKeys = { all: ["categories"] as const };
export const categoriesQuery = queryOptions({
  queryKey: [...categoryKeys.all, "taxonomy"],
  queryFn: async () => categoryListSchema.parse(await api<unknown>("/api/categories")),
  staleTime: 30_000,
});
export const categoryRulesQuery = queryOptions({
  queryKey: [...categoryKeys.all, "rules"],
  queryFn: () => api<{ rules: CategoryRule[] }>("/api/category-rules"),
});
export const categoryPreferencesQuery = queryOptions({
  queryKey: [...categoryKeys.all, "preferences"],
  queryFn: async () => categoryPreferencesSchema.parse(await api<unknown>("/api/categories/preferences")),
});
