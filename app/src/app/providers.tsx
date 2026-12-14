import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react";
import { useState, type PropsWithChildren } from "react";
import { Toaster } from "sonner";
import { Alert02Icon, AlertCircleIcon, Cancel01Icon, InformationCircleIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

export function Providers({ children }: PropsWithChildren) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } }));
  return <NuqsAdapter>
    <QueryClientProvider client={client}>
      {children}
      <Toaster
        className="monai-toaster"
        closeButton
        containerAriaLabel="اعلان‌ها"
        dir="rtl"
        icons={{
          close: <HugeiconsIcon aria-hidden="true" icon={Cancel01Icon} size={15} />,
          error: <HugeiconsIcon aria-hidden="true" icon={AlertCircleIcon} size={18} />,
          info: <HugeiconsIcon aria-hidden="true" icon={InformationCircleIcon} size={18} />,
          success: <HugeiconsIcon aria-hidden="true" icon={Tick02Icon} size={18} />,
          warning: <HugeiconsIcon aria-hidden="true" icon={Alert02Icon} size={18} />,
        }}
        offset={32}
        position="bottom-left"
        toastOptions={{ closeButtonAriaLabel: "بستن اعلان" }}
      />
    </QueryClientProvider>
  </NuqsAdapter>;
}
