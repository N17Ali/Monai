import { z } from "zod";
import { json, parseJson } from "../../shared/http";
import type { TransactionStorage } from "../transactions/transaction.storage";
import { requireActiveAccount, type AccountStorage } from "./accounts.storage";
import { transferSmsCandidates } from "./transfer-evidence";

const choice = z.object({ accountRef: z.string().uuid(), legId: z.string().min(1).max(100) });

export function createTransferEvidenceRoutes(accounts: AccountStorage, transactions: TransactionStorage) {
  return async function transferEvidenceRoutes(request: Request, path: string): Promise<Response | null> {
    const match = /^\/api\/enrichment\/([^/]+)\/transfer-match$/.exec(path);
    if (!match || !transactions.attachTransferSms || !transactions.listTransferLinks) return null;
    const draftId = match[1];
    if (request.method === "GET") {
      const accountRef = new URL(request.url).searchParams.get("accountRef");
      if (!accountRef) return json({ candidates: [] });
      await requireActiveAccount(accounts, accountRef);
      const [drafts, legs, links] = await Promise.all([
        transactions.listDrafts(), transactions.listVerified(), transactions.listTransferLinks(),
      ]);
      const draft = drafts.find((item) => item.id === draftId);
      if (!draft) return json({ error: "پیش‌نویس پیدا نشد" }, { status: 404 });
      return json({ candidates: transferSmsCandidates(draft, legs, links, accountRef).map(
        ({ id, kind, occurredAt, amountRial, userNote }) => ({ id, kind, occurredAt, amountRial, userNote }),
      ) });
    }
    if (request.method === "POST") {
      const { accountRef, legId } = await parseJson(request, choice);
      await requireActiveAccount(accounts, accountRef);
      const attached = await transactions.attachTransferSms(draftId, legId, accountRef);
      return attached
        ? json({ status: "attached", id: legId })
        : json({ error: "تطبیق پیام با انتقال ممکن نیست. اطلاعات را دوباره بررسی کنید." }, { status: 409 });
    }
    return null;
  };
}
