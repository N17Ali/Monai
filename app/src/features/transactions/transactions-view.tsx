import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import filterIcon from "@/assets/figma/filter.svg?no-inline";
import searchIcon from "@/assets/figma/search.svg?no-inline";
import { Input } from "@/components/ui/input";
import { categoriesQuery } from "@/features/categories/api";
import { cn, toPersianDigits } from "@/lib/utils";
import { TransactionRow, transactionDayLabel } from "./transaction-row";
import { Delete01Icon, Edit01Icon, ReceiptIcon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";
import { kindLabels, type Transaction } from "@shared/contracts/transaction";
import { Button } from "@/components/ui/button";
import { useDeleteTransaction, transactionsInfiniteQuery, transactionsQuery } from "./api";
import { EditTransactionDialog } from "./edit-transaction-dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";

const kinds = [["all", "همه"], ["income", "درآمد"], ["expense", "هزینه"], ["transfer", "انتقال"]] as const;
type Kind = (typeof kinds)[number][0];

function SwipeableTransactionCard({ item, category, onEdit, onDelete }: { item: Transaction; category?: string; onEdit: () => void; onDelete: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startX = useRef<number | null>(null);
  const startOffset = useRef(0);
  const suppressClick = useRef(false);
  const actionWidth = 116;
  const offset = dragging ? dragX : revealed ? actionWidth : 0;

  return <div className="relative overflow-hidden">
    <div className="absolute inset-y-0 left-0 flex w-[116px] items-center justify-center gap-2 px-2" aria-hidden={!revealed}>
      <Button aria-label="ویرایش تراکنش" className="size-11 rounded-full bg-[#e9aa22] text-white shadow-sm hover:bg-[#d99a12]" onClick={(event) => { event.stopPropagation(); onEdit(); setRevealed(false); }} size="icon" tabIndex={revealed ? 0 : -1}><HugeiconsIcon icon={Edit01Icon} size={19} /></Button>
      <Button aria-label="حذف تراکنش" className="size-11 rounded-full bg-[#e5484d] text-white shadow-sm hover:bg-[#d0373c]" onClick={(event) => { event.stopPropagation(); onDelete(); setRevealed(false); }} size="icon" tabIndex={revealed ? 0 : -1}><HugeiconsIcon icon={Delete01Icon} size={19} /></Button>
    </div>
    <article
      className={`swipe-transaction-card relative touch-pan-y bg-surface will-change-transform ${dragging ? "" : "transition-transform duration-[220ms] ease-[var(--ease-drawer)]"}`}
      style={{ transform: `translate3d(${offset}px,0,0)` }}
      onClick={() => {
        if (suppressClick.current) { suppressClick.current = false; return; }
        if (revealed) setRevealed(false);
        else setDetailsOpen(!detailsOpen);
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        startX.current = event.clientX;
        startOffset.current = revealed ? actionWidth : 0;
        setDragX(startOffset.current);
        setDragging(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (startX.current == null) return;
        const delta = event.clientX - startX.current;
        setDragX(Math.max(0, Math.min(actionWidth, startOffset.current + delta)));
      }}
      onPointerUp={(event) => {
        if (startX.current == null) return;
        const delta = event.clientX - startX.current;
        const finalOffset = Math.max(0, Math.min(actionWidth, startOffset.current + delta));
        suppressClick.current = Math.abs(delta) > 5;
        startX.current = null;
        setDragging(false);
        setDragX(0);
        setRevealed(finalOffset > actionWidth / 2);
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { startX.current = null; setDragging(false); setDragX(0); }}
    >
      <TransactionRow category={category} detailsOpen={detailsOpen} item={item} />
      <button
        aria-expanded={detailsOpen}
        aria-controls={`transaction-details-${item.id}`}
        aria-label={`جزئیات تراکنش ${item.userNote || item.bankDescription || kindLabels[item.kind]}`}
        className="absolute inset-0 w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        type="button"
      />
    </article>
  </div>;
}

export function TransactionsView({ onImport, onManual }: { onImport?: () => void; onManual?: () => void } = {}) {
  const { data, isPending, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery(transactionsInfiniteQuery());
  const deleteMutation = useDeleteTransaction();
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [day, setDay] = useState("");
  const needle = toPersianDigits(search.trim().toLocaleLowerCase("fa"));
  const filtering = needle.length > 0 || kind !== "all" || !!day;
  const all = useQuery({ ...transactionsQuery, enabled: filtering });
  const { data: taxonomy } = useQuery(categoriesQuery);
  const categories = new Map(taxonomy?.categories.map(({ id, name }) => [id, name]));
  const transactions = filtering
    ? (all.data?.transactions ?? []).filter((item) => {
        if (kind === "transfer" ? !item.kind.startsWith("transfer_") : kind !== "all" && item.kind !== kind) return false;
        if (day && transactionDayLabel(item.occurredAt) !== day) return false;
        const category = item.categoryId ? categories.get(item.categoryId) : undefined;
        return [item.userNote, item.bankDescription, item.accountId, category, kindLabels[item.kind]]
          .some((value) => value && toPersianDigits(value.toLocaleLowerCase("fa")).includes(needle));
      })
    : data?.pages.flatMap((page) => page.transactions) ?? [];

  useEffect(() => {
    const node = sentinelRef.current;
    if (filtering || !node || !hasNextPage || isFetchingNextPage || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
    }, { rootMargin: "300px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [filtering, hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isPending) return <WaitingIndicator label="در حال دریافت تراکنش‌ها" />;
  if (isError) return <div role="alert" className="rounded-xl border border-expense/30 bg-expense/10 p-5"><p className="text-sm text-expense">تراکنش‌ها بارگذاری نشدند.</p><Button className="mt-3" onClick={() => void refetch()} variant="secondary"><HugeiconsIcon icon={Refresh01Icon} size={16} />تلاش دوباره</Button></div>;
  if (!transactions.length && !filtering) return <div className="grid min-h-72 place-content-center text-center"><HugeiconsIcon className="mx-auto text-primary" icon={ReceiptIcon} size={36} /><h2 className="mt-4 font-bold">هنوز تراکنش تأییدشده‌ای نیست</h2><p className="mt-2 text-sm text-muted-foreground">پیام بانکی وارد کن یا یک تراکنش را دستی ثبت کن.</p>{(onImport || onManual) && <div className="mt-5 flex flex-wrap justify-center gap-2">{onImport && <Button onClick={onImport}>ورود پیام بانکی</Button>}{onManual && <Button onClick={onManual} variant="outline">ثبت دستی</Button>}</div>}</div>;
  const groups = transactions.reduce((result, item) => { const label = transactionDayLabel(item.occurredAt); const group = result.get(label) ?? []; group.push(item); result.set(label, group); return result; }, new Map<string, Transaction[]>());
  return <><div className="grid gap-3.5">
    <div className="flex items-center gap-2">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">جست‌وجوی تراکنش</span>
        <img alt="" className="monai-icon pointer-events-none absolute inset-s-3 top-1/2 -translate-y-1/2" src={searchIcon} />
        <Input className="rounded-[14px] bg-surface ps-9 text-[13px] dark:bg-surface" onChange={(event) => setSearch(event.currentTarget.value)} placeholder="جست‌وجوی تراکنش" type="search" value={search} />
      </label>
      <Button aria-controls={filterOpen ? "transaction-filter" : undefined} aria-expanded={filterOpen} aria-label="فیلتر تراکنش‌ها" className="rounded-[14px]" onClick={() => setFilterOpen(!filterOpen)} size="icon" variant="secondary">
        <img alt="" className="monai-icon" src={filterIcon} />
      </Button>
    </div>
    <div aria-label="نوع تراکنش" className="grid grid-cols-4 gap-2" role="group">
      {kinds.map(([value, label]) => <Button aria-pressed={kind === value} className={cn("h-11 min-w-0 rounded-[14px] px-1 font-semibold", kind !== value && "text-foreground")} key={value} onClick={() => setKind(value)} variant={kind === value ? "default" : "secondary"}>{label}</Button>)}
    </div>
    {filterOpen && <label className="grid gap-1 text-sm" id="transaction-filter">زمان تراکنش
      <select className="h-11 rounded-xl border border-border bg-surface px-3 text-sm" onChange={(event) => setDay(event.target.value)} value={day}>
        <option value="">همه تاریخ‌ها</option><option>امروز</option><option>دیروز</option>
      </select>
    </label>}
    {filtering && all.isPending && <WaitingIndicator label="در حال دریافت نتایج جست‌وجو" />}
    {filtering && all.isError && <p className="text-sm text-expense" role="alert">نتایج جست‌وجو بارگذاری نشدند. <Button onClick={() => void all.refetch()} variant="secondary">تلاش دوباره</Button></p>}
    {filtering && all.isSuccess && !transactions.length && <p className="py-8 text-center text-sm text-muted-foreground">تراکنشی مطابق جست‌وجو و فیلترها پیدا نشد.</p>}
    {[...groups].map(([label, items]) => <section key={label}>
      <h2 className="mb-[18px] font-bold">{label}</h2>
      <div className="divide-y divide-border overflow-hidden rounded-[17px] border border-border bg-surface">
        {items.map((item) => <SwipeableTransactionCard category={item.categoryId ? categories.get(item.categoryId) : undefined} item={item} key={item.id} onEdit={() => { setEditing(item); setEditOpen(true); }} onDelete={() => setDeleting(item)} />)}
      </div>
    </section>)}
    {!filtering && <><div ref={sentinelRef} />
      {isFetchingNextPage && <WaitingIndicator label="در حال دریافت تراکنش‌های بیشتر" className="min-h-12" />}
      {hasNextPage && typeof IntersectionObserver === "undefined" && !isFetchingNextPage && <Button className="w-full" onClick={() => void fetchNextPage()} variant="outline">نمایش تراکنش‌های بیشتر</Button>}
      {!hasNextPage && <p className="sr-only">همه تراکنش‌ها نمایش داده شد.</p>}
    </>}
  </div><EditTransactionDialog transaction={editing} onDelete={setDeleting} open={editOpen} onOpenChange={setEditOpen} /><Drawer open={deleting != null} onOpenChange={(open) => { if (!open) setDeleting(null); }} showSwipeHandle><DrawerContent><DrawerHeader className="text-start"><DrawerTitle>حذف تراکنش؟</DrawerTitle><DrawerDescription>این تراکنش برای همیشه حذف می‌شود و قابل بازگردانی نیست.</DrawerDescription></DrawerHeader><DrawerFooter className="pt-8"><Button disabled={deleteMutation.isPending} onClick={() => setDeleting(null)} variant="outline">انصراف</Button><Button disabled={deleteMutation.isPending} onClick={() => { if (!deleting) return; deleteMutation.mutate(deleting.id, { onSuccess: () => { if (editing?.id === deleting.id) setEditOpen(false); setDeleting(null); } }); }} variant="destructive">{deleteMutation.isPending ? "در حال حذف..." : "حذف دائمی"}</Button></DrawerFooter></DrawerContent></Drawer></>;
}
