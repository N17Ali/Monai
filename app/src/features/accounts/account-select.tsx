import { useQuery } from "@tanstack/react-query";
import { accountsQuery } from "./api";

export function AccountSelect({ value, onChange }: { value?: string | null; onChange: (value: string | null) => void }) {
  const { data } = useQuery(accountsQuery);
  const accounts = data?.accounts?.filter((item) => item.status === "active" || item.id === value);
  if (!accounts?.length) return null;
  return <label className="block text-sm font-medium">
    حساب
    <select className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2" onChange={(event) => onChange(event.target.value || null)} value={value ?? ""}>
      <option value="">نیازمند تعیین حساب</option>
      {accounts.map((account) => <option disabled={account.status === "archived"} key={account.id} value={account.id}>{account.name}</option>)}
    </select>
  </label>;
}
