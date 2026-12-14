import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { api } from "@/shared/api/client";
import { accountsQuery } from "./api";

function maskedDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[*•xX\s-]/g, "");
}

export function AccountSelect({ value, onChange, bankAlias, draftId }: {
  value?: string | null;
  onChange: (value: string | null) => void;
  bankAlias?: { bankId: string | null; accountId: string | null };
  draftId?: string;
}) {
  const { data } = useQuery(accountsQuery);
  const trusted = useQuery({
    queryKey: ["accounts", "suggestion", draftId],
    queryFn: () => api<{ accountRef: string | null }>(`/api/enrichment/${encodeURIComponent(draftId ?? "")}/account-suggestion`),
    enabled: !!draftId && !!bankAlias?.bankId && !!bankAlias.accountId && !value,
  });
  const accounts = data?.accounts?.filter((item) => item.status === "active" || item.id === value);
  if (!accounts?.length) return null;
  const confirmed = !value && accounts.find((item) => item.id === trusted.data?.accountRef && item.status === "active");
  const digits = bankAlias?.accountId ? maskedDigits(bankAlias.accountId) : "";
  const suggestions = !value && bankAlias?.bankId && /^\d{4,24}$/.test(digits) ? accounts.filter((item) => {
    if (item.status !== "active" || item.bankId !== bankAlias.bankId || !item.maskedIdentifier) return false;
    const alias = maskedDigits(item.maskedIdentifier);
    return /^\d{4,6}$/.test(alias) && digits.endsWith(alias);
  }) : [];
  const suggested = confirmed || (suggestions.length === 1 ? suggestions[0] : undefined);
  return <><label className="block text-sm font-medium">
    حساب
    <select className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2" onChange={(event) => onChange(event.target.value || null)} value={value ?? ""}>
      <option value="">نیازمند تعیین حساب</option>
      {accounts.map((account) => <option disabled={account.status === "archived"} key={account.id} value={account.id}>{account.name}{account.maskedIdentifier && ` · ${account.maskedIdentifier}`}</option>)}
    </select>
  </label>{suggested && <Button className="mt-2" onClick={() => onChange(suggested.id)} size="sm" type="button" variant="outline">
    پیشنهاد حساب · {suggested.name}
  </Button>}</>;
}
