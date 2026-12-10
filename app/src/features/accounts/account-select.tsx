import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { accountsQuery } from "./api";

function maskedDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[*•xX\s-]/g, "");
}

export function AccountSelect({ value, onChange, bankAlias }: {
  value?: string | null;
  onChange: (value: string | null) => void;
  bankAlias?: { bankId: string | null; accountId: string | null };
}) {
  const { data } = useQuery(accountsQuery);
  const accounts = data?.accounts?.filter((item) => item.status === "active" || item.id === value);
  if (!accounts?.length) return null;
  const digits = bankAlias?.accountId ? maskedDigits(bankAlias.accountId) : "";
  const suggestions = !value && bankAlias?.bankId && /^\d{4,24}$/.test(digits) ? accounts.filter((item) => {
    if (item.status !== "active" || item.bankId !== bankAlias.bankId || !item.maskedIdentifier) return false;
    const alias = maskedDigits(item.maskedIdentifier);
    return /^\d{4,6}$/.test(alias) && digits.endsWith(alias);
  }) : [];
  return <><label className="block text-sm font-medium">
    حساب
    <select className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2" onChange={(event) => onChange(event.target.value || null)} value={value ?? ""}>
      <option value="">نیازمند تعیین حساب</option>
      {accounts.map((account) => <option disabled={account.status === "archived"} key={account.id} value={account.id}>{account.name}</option>)}
    </select>
  </label>{suggestions.length === 1 && <Button className="mt-2" onClick={() => onChange(suggestions[0].id)} size="sm" type="button" variant="outline">
    پیشنهاد حساب · {suggestions[0].name}
  </Button>}</>;
}
