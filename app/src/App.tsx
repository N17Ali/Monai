import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { SettingsView, settingsPageLabels, settingsParser, type SettingsSection } from "@/features/settings/settings-view";
import { useQuery } from "@tanstack/react-query";
import { useQueryState } from "nuqs";
import { lazy, Suspense, useState } from "react";
import { AppShell } from "@/app/app-shell";
import { viewParser, type View } from "@/app/navigation";
import { enrichmentQuery } from "@/features/enrichment/api";
import { Home } from "@/features/home/home-view";
import { EnrichmentView } from "@/features/enrichment/enrichment-view";
import { useCaptureFlow } from "@/features/imports/capture";
import { CaptureSheet } from "@/features/imports/capture-sheet";
import { iosDevicesQuery } from "@/features/imports/ios-shortcut-settings";
import { TransactionsView } from "@/features/transactions/transactions-view";

const ChatView = lazy(() => import("@/features/chat/chat-view").then((module) => ({ default: module.ChatView })));

export { Home } from "@/features/home/home-view";

export default function App() {
  const [view, setView] = useQueryState("view", viewParser);
  const [settingsSection, setSettingsSection] = useQueryState("section", settingsParser);
  const [settingsReturnView, setSettingsReturnView] = useState<Exclude<View, "settings">>("home");
  const [reviewReturnView, setReviewReturnView] = useState<View>("home");
  const [importedDraftId, setImportedDraftId] = useState<string>();
  const capture = useCaptureFlow((id) => { if (view !== "enrichment") setReviewReturnView(view); setImportedDraftId(id); void setView("enrichment"); });
  const { data, isError: reviewFailed } = useQuery(enrichmentQuery);
  const { data: ios } = useQuery(iosDevicesQuery);
  function openSettings(section: SettingsSection | null) {
    if (view !== "settings") setSettingsReturnView(view);
    void setView("settings");
    void setSettingsSection(section);
  }
  const currentSettings = settingsPageLabels(settingsSection);
  const content: Record<View, React.ReactNode> = {
    home: <Home onCapture={() => capture.choose("clipboard")} onManual={() => capture.choose("manual")} onEnrichment={() => { setReviewReturnView("home"); void setView("enrichment"); }} onTransactions={() => void setView("transactions")} onAccounts={() => openSettings("accounts")} />,
    transactions: <TransactionsView onImport={() => capture.choose("clipboard")} onManual={() => capture.choose("manual")} />,
    enrichment: <EnrichmentView key={importedDraftId} initialReviewId={importedDraftId} onBack={() => { setImportedDraftId(undefined); void setView(reviewReturnView); }} />,
    chat: <Suspense fallback={<WaitingIndicator label="در حال آماده‌سازی گفت‌وگو" />}><ChatView /></Suspense>,
    settings: <SettingsView />,
  };
  return <AppShell
    onCapture={capture.open}
    fullScreenReview={view === "enrichment" && !reviewFailed && !!data?.drafts.length}
    onView={(value) => {
      if (value === "enrichment" && view !== "enrichment") setReviewReturnView(view);
      if (value !== "enrichment") setImportedDraftId(undefined);
      if (value === "settings") openSettings(null);
      else void setView(value);
    }}
    settingsPage={currentSettings && { ...currentSettings, onBack: () => void setSettingsSection(null) }}
    settingsReturnView={settingsReturnView}
    pendingCount={data?.count ?? 0}
    view={view}
  >
    {content[view]}
    <CaptureSheet capture={capture.step} onCaptureChange={capture.setStep} onCreated={capture.review} returnToChoices={capture.returnToChoices} onConnectIos={ios ? () => { capture.close(); openSettings("ios"); } : undefined} />
  </AppShell>;
}
