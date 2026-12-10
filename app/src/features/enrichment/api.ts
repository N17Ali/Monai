import { queryOptions } from "@tanstack/react-query";
import { enrichmentListResponseSchema } from "@shared/contracts/api";
import type { EnrichmentUpdateInput } from "@shared/contracts/transaction";
import { api } from "@/shared/api/client";

export const enrichmentKeys = { all: ["enrichment"] as const };
export const enrichmentQuery = queryOptions({
  queryKey: enrichmentKeys.all,
  queryFn: async () => enrichmentListResponseSchema.parse(await api<unknown>("/api/enrichment")),
  refetchOnWindowFocus: "always",
});

export function verifyDraft(id: string, values: EnrichmentUpdateInput) {
  return api(`/api/enrichment/${id}`, { method: "POST", body: JSON.stringify(values) });
}
