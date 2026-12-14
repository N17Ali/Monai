import type { PropsWithChildren } from "react";
import add from "@/assets/figma/add.svg?no-inline";
import back from "@/assets/figma/back.svg?no-inline";
import logo from "@/assets/figma/monai-logo.png";
import wordmark from "@/assets/figma/monai-wordmark.svg?no-inline";
import navChat from "@/assets/figma/nav-chat.svg?no-inline";
import navHome from "@/assets/figma/nav-home.svg?no-inline";
import navReview from "@/assets/figma/nav-review.svg?no-inline";
import navTransactions from "@/assets/figma/nav-transactions.svg?no-inline";
import settings from "@/assets/figma/settings.svg?no-inline";
import sidebarChat from "@/assets/figma/sidebar-chat.svg?no-inline";
import sidebarHome from "@/assets/figma/sidebar-home.svg?no-inline";
import sidebarReview from "@/assets/figma/sidebar-review.svg?no-inline";
import sidebarSettings from "@/assets/figma/sidebar-settings.svg?no-inline";
import sidebarTransactions from "@/assets/figma/sidebar-transactions.svg?no-inline";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-heading";
import { cn } from "@/lib/utils";
import { viewLabels, type View } from "./navigation";

const mobileItems = [["home", navHome], ["transactions", navTransactions], ["capture", add], ["enrichment", navReview], ["chat", navChat]] as const;
const desktopItems = [["home", sidebarHome], ["transactions", sidebarTransactions], ["enrichment", sidebarReview], ["chat", sidebarChat], ["settings", sidebarSettings]] as const;
const month = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { month: "long", year: "numeric", timeZone: "Asia/Tehran" });
const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tehran" });
const year = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", timeZone: "Asia/Tehran" });

export function AppShell({ children, view, pendingCount, onView, onCapture, settingsPage, settingsReturnView, fullScreenReview }: PropsWithChildren<{
  view: View;
  pendingCount: number;
  fullScreenReview?: boolean;
  onView: (view: View) => void;
  onCapture: () => void;
  settingsPage?: { title: string; description: string; onBack: () => void; footer?: boolean };
  settingsReturnView: Exclude<View, "settings">;
}>) {
  const now = new Date();
  const title = view === "settings" && settingsPage ? settingsPage.title : view === "home" ? "نمای کلی" : viewLabels[view];
  const subtitles = {
    home: date.format(now),
    transactions: month.format(now),
    enrichment: undefined,
    chat: "دستیار مالی مانای",
    settings: settingsPage?.description ?? "حساب‌ها، دسته‌ها و برنامه",
  };
  function mobileSettingsAction() {
    if (view === "settings" && settingsPage) settingsPage.onBack();
    else onView(view === "settings" ? settingsReturnView : "settings");
  }

  return <div className="min-h-dvh bg-background lg:flex">
    <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 bg-surface py-[22px] ps-[22px] pe-2.5 lg:block">
      <nav aria-label="ناوبری اصلی" className="grid gap-3">
        <div aria-label="مانای" className="flex h-10 w-[126px] items-center gap-[7px]" role="img">
          <span className="relative block h-[20.371px] w-[34px] shrink-0 overflow-hidden">
            <img alt="" className="absolute -left-[39.28px] -top-[20.59px] h-[75.034px] w-[112.552px] max-w-none object-contain" src={logo} />
          </span>
          <img alt="" className="monai-wordmark shrink-0" src={wordmark} />
        </div>
        <Button className="rounded-[15px] font-bold" title="ثبت تراکنش" onClick={onCapture}>ثبت تراکنش</Button>
        {desktopItems.map(([id, icon]) => <button
          aria-current={view === id ? "page" : undefined}
          aria-label={id === "home" ? "نمای کلی" : id === "enrichment" ? "بررسی پیش‌نویس‌ها" : viewLabels[id]}
          className={cn("flex min-h-[49px] items-center gap-[9px] rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-surface-muted focus-visible:outline-ring", view === id && "bg-surface-muted text-primary")}
          key={id}
          onClick={() => onView(id)}
          type="button"
        >
          <img alt="" className="monai-icon" src={icon} />
          {id === "home" ? "نمای کلی" : id === "enrichment" ? "بررسی پیش‌نویس‌ها" : viewLabels[id]}
        </button>)}
      </nav>
    </aside>
    <main className={cn("min-w-0 flex-1", view !== "settings" && !fullScreenReview && "pb-(--mobile-nav-height) lg:pb-0")}>
      {!fullScreenReview && <PageHeading action={<Button aria-label={view === "settings" ? (settingsPage ? "بازگشت به تنظیمات" : "بازگشت") : "تنظیمات"} className="size-11 rounded-[13px]" onClick={mobileSettingsAction} size="icon" variant="secondary">
        <img alt="" className={cn("monai-icon", view === "settings" && "rotate-180")} src={view === "settings" ? back : settings} />
      </Button>} className="sticky top-0 z-20 bg-background lg:hidden" subtitle={subtitles[view]} title={title} />}
      <div className={cn("mx-auto w-full max-w-[var(--content-max-width)] px-5 pt-5 pb-5",
        view === "home" ? "lg:px-8 lg:pt-[18px]" : "lg:px-9 lg:pt-9",
        view === "settings" && settingsPage?.footer && "settings-footed")}>
        {view === "home" && <div className="mb-3 hidden h-[46px] items-center rounded-[8px] border border-border bg-surface px-[9px] lg:flex">
          <nav aria-label="مسیر صفحه" className="flex items-center gap-2.5 text-[13px]">
            <span className="font-medium text-muted-foreground">فضای مالی مانای</span>
            <span aria-hidden="true" className="text-base text-muted-foreground">‹</span>
            <span aria-current="page" className="font-bold">{title}</span>
          </nav>
        </div>}
        {!fullScreenReview && <header className={cn("hidden items-center justify-between lg:flex", view === "home" ? "mb-3" : "mb-[22px] min-h-[73px]")}>
          <div>
            <h1 className={cn("font-bold", view === "home" ? "text-[34px] leading-[51px]" : "text-[32px] leading-[50px]")}>{title}</h1>
            {subtitles[view] && <p className={cn("text-muted-foreground", view === "home" ? "mt-px text-sm leading-[21px]" : "text-xs")}>{view === "home" ? `${subtitles.home} ${year.format(now)}` : subtitles[view]}</p>}
          </div>
          {view === "settings" && settingsPage && <Button onClick={settingsPage.onBack} variant="secondary">بازگشت به تنظیمات</Button>}
        </header>}
        {children}
      </div>
    </main>
    {view !== "settings" && !fullScreenReview && <nav aria-label="ناوبری اصلی" className="fixed inset-x-0 bottom-0 z-30 flex h-(--mobile-nav-height) items-center justify-between border-t border-border bg-surface px-3.5 pb-[env(safe-area-inset-bottom,0px)] lg:hidden">
      {mobileItems.map(([id, icon]) => {
        if (id === "capture") return <button aria-label="ثبت تراکنش" className="grid min-h-[55px] w-full max-w-[62px] content-center justify-items-center gap-px rounded-[15px] text-xs font-semibold focus-visible:outline-ring" key={id} onClick={onCapture} type="button">
          <span aria-hidden="true" className="grid size-[35px] place-items-center rounded-xl bg-primary text-primary-foreground">
            <span className="size-[21px] bg-current mask-center mask-no-repeat" style={{ maskImage: `url("${icon}")` }} />
          </span>ثبت
        </button>;
        const label = id === "enrichment" ? "بررسی" : viewLabels[id];
        return <button aria-current={view === id ? "page" : undefined} aria-label={label} aria-description={id === "enrichment" && pendingCount > 0 ? `${new Intl.NumberFormat("fa-IR").format(pendingCount)} پیش‌نویس` : undefined}
          className={cn("flex min-h-[55px] w-full max-w-[62px] flex-col items-center justify-center gap-px rounded-[15px] text-xs leading-[18px] font-semibold text-muted-foreground focus-visible:outline-ring", view === id && "bg-surface-muted")}
          key={id} onClick={() => onView(id)} type="button">
          <img alt="" className="monai-icon" src={icon} /><span>{label}</span>
        </button>;
      })}
    </nav>}
  </div>;
}
