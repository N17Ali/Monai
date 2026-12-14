import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import chevron from "@/assets/figma/settings-chevron.svg?no-inline";
import { SessionControls } from "@/features/auth/auth-gate";
import { useQuery } from "@tanstack/react-query";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { lazy, Suspense, useState } from "react";
import { FlowButton } from "@/components/ui/flow-screen";
import { AccountsView, AccountTools } from "@/features/accounts/accounts-view";
import { AiPrivacySettings } from "@/features/auth/ai-privacy-settings";
import { CategorySettings } from "@/features/categories/category-settings";
import { iosDevicesQuery, IosShortcutSettings } from "@/features/imports/ios-shortcut-settings";

const ForecastView = lazy(() => import("@/features/forecast/forecast-view").then(({ ForecastView }) => ({ default: ForecastView })));
const sections = ["accounts", "account-tools", "forecast", "categories", "rules", "bulk", "ios", "appearance", "privacy"] as const;
export type SettingsSection = (typeof sections)[number];
export const settingsParser = parseAsStringLiteral(sections).withOptions({ history: "push" });

const groups: { title: string; links: [SettingsSection, string, string][] }[] = [
  { title: "حساب‌ها", links: [
    ["accounts", "حساب‌ها و مانده‌ها", "ساخت حساب، ثبت مانده و بررسی مغایرت‌ها"],
    ["account-tools", "تطبیق و ادغام حساب‌ها", "شناسه‌های بانکی، ادغام حساب و رسیدگی به انتقال‌ها"],
    ["forecast", "پیش‌بینی جریان نقدی", "بودجه قابل مصرف و پرداخت‌های برنامه‌ریزی‌شده"],
  ] },
  { title: "دسته‌بندی", links: [
    ["categories", "مدیریت دسته‌ها", "ساخت، تغییر نام و بایگانی دسته‌ها"],
    ["rules", "قواعد پیشنهادی", "پیشنهاد دسته بر اساس توضیح تراکنش"],
    ["bulk", "مرور گروهی تراکنش‌های بدون دسته", "پیدا کردن تراکنش‌های مشابه و دسته‌بندی گروهی"],
  ] },
  { title: "برنامه", links: [
    ["ios", "اتصال iPhone", "ورود پیام‌های بانکی با میانبر iOS"],
    ["appearance", "ظاهر برنامه", "انتخاب تم روشن یا تیره"],
    ["privacy", "حریم خصوصی هوش مصنوعی", "مدیریت دسترسی به اطلاعات مالی در گفت‌وگو"],
  ] },
];

function Appearance() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  return <section className="space-y-3" aria-labelledby="appearance-heading">
    <h2 id="appearance-heading" className="font-bold">تم برنامه</h2>
    <p className="flow-hint">یک تم برای نمایش مانای انتخاب کن.</p>
    <div className="grid grid-cols-2 gap-3.5">
      {(["dark", "light"] as const).map((theme) => {
        const selected = dark === (theme === "dark");
        return <FlowButton key={theme} aria-pressed={selected} variant="secondary"
          className={`!h-auto flex-col rounded-[17px] p-3 ${selected ? "" : "bg-surface"}`}
          onClick={() => {
            document.documentElement.classList.toggle("dark", theme === "dark");
            localStorage.setItem("monai-theme", theme);
            setDark(theme === "dark");
          }}>
          <span aria-hidden="true" className={`grid h-[86px] w-full content-start gap-1.5 rounded-lg p-2.5 ${theme === "dark" ? "bg-[#100f19]" : "bg-white"}`}>
            <span className={`h-1.5 w-1/2 rounded-sm ${theme === "dark" ? "bg-[#d9c6ff]" : "bg-[#271348]"}`} />
            <span className={`h-[38px] rounded-sm ${theme === "dark" ? "bg-[#1b1927]" : "bg-[#d9c6ff]"}`} />
          </span>
          <span className={`grid min-h-11 w-full place-items-center rounded-xl text-sm ${selected ? "bg-primary text-primary-foreground" : "bg-surface-muted text-foreground"}`}>
            <span>{selected && <span aria-hidden="true">✓ </span>}{theme === "dark" ? "تم تیره" : "تم روشن"}</span>
          </span>
        </FlowButton>;
      })}
    </div>
  </section>;
}

export function settingsPageLabels(section: SettingsSection | null) {
  const active = groups.flatMap(({ links }) => links).find(([id]) => id === section);
  if (!active) return undefined;
  if (section === "privacy") return { title: "حریم خصوصی", description: "تنظیمات هوش مصنوعی" };
  if (section === "bulk") return { title: "مرور گروهی تراکنش‌ها", description: "دسته‌بندی", footer: true };
  return { title: active[1], description: section === "rules" ? "دسته‌بندی" : "تنظیمات", footer: section === "accounts" || section === "categories" };
}

export function SettingsView() {
  const [section, setSection] = useQueryState("section", settingsParser);
  const ios = useQuery(iosDevicesQuery);
  const pages = {
    accounts: <AccountsView />,
    "account-tools": <AccountTools />,
    forecast: <Suspense fallback={<WaitingIndicator />}><ForecastView /></Suspense>,
    categories: <CategorySettings key="categories" section="categories" />,
    rules: <CategorySettings key="rules" section="rules" />,
    bulk: <CategorySettings key="bulk" section="bulk" />,
    ios: ios.data ? <IosShortcutSettings devices={ios.data.devices} /> : ios.isLoading ? <WaitingIndicator /> : <p>اتصال iPhone در دسترس نیست.</p>,
    appearance: <Appearance />,
    privacy: import.meta.env.PROD ? <AiPrivacySettings /> : null,
  };
  if (section) return <div className="mx-auto max-w-3xl space-y-4">{pages[section]}</div>;

  return <div className="mx-auto max-w-3xl space-y-3">
    {groups.map(({ title, links }) => <section key={title}>
      <h2 className="mb-1.5 text-[13px] font-semibold text-muted-foreground">{title}</h2>
      <ul className="grid gap-1">
        {links.filter(([id]) => (id !== "ios" || ios.data) && (id !== "privacy" || import.meta.env.PROD)).map(([id, label, description]) => (
          <li key={id}>
            <button type="button" className="flex min-h-14 w-full items-center justify-between gap-4 rounded-[14px] border border-border bg-surface px-3 text-start hover:bg-surface-muted focus-visible:bg-surface-muted"
              onClick={() => void setSection(id)}>
              <span>
                <strong className="block text-sm">{label}</strong>
                <span className="block text-[11px] text-muted-foreground">{description}</span>
              </span>
              <img alt="" className="monai-icon" src={chevron} />
            </button>
          </li>
        ))}
      </ul>
    </section>)}
    <SessionControls />
  </div>;
}
