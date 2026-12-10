import { queryOptions } from "@tanstack/react-query";
import type { Category, CategoryRule } from "@shared/contracts/category";
import { api } from "@/shared/api/client";

export const categoryKeys = { all: ["categories"] as const };
export const categoriesQuery = queryOptions({
  queryKey: [...categoryKeys.all, "taxonomy"],
  queryFn: () => api<{ categories: Category[] }>("/api/categories"),
  staleTime: 30_000,
});
export const categoryRulesQuery = queryOptions({
  queryKey: [...categoryKeys.all, "rules"],
  queryFn: () => api<{ rules: CategoryRule[] }>("/api/category-rules"),
});
