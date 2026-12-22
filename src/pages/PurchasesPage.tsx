import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { takeHandoff } from "@/lib/photoHandoff";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { ArrowRightLeft, BookOpen, ChevronDown, Download, FileUp, Image as ImageIcon, Loader2, Plus, Printer, Search, Trash2, Wallet } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, SearchField, Segmented, ShowMore } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { useCards, cardByLast4 } from "@/components/expenses/Cards";
import { supabase } from "@/integrations/supabase/client";
import YanmarStatementDialog from "@/components/partReceipts/YanmarStatementDialog";
import PurchaseFormDialog, { type PurchaseFormInitial } from "@/components/purchases/PurchaseFormDialog";
import PurchaseDetailDialog, { BADGE_TONE } from "@/components/purchases/PurchaseDetailDialog";
import VendorPaymentDialog from "@/components/purchases/VendorPaymentDialog";
import { PriceHistoryBoard, PurchaseReportBoard } from "@/components/purchases/PurchaseReports";
import SettlementBoard from "@/components/yanmarSettlement/SettlementBoard";
import { PHOTO_BUCKET, RECEIPT_BUCKET, db, invalidatePurchases, kstToday, useAllPurchases, useVendorPayments, useVendorsInfo, won } from "@/components/purchases/purchaseData";
import { readPdfText } from "@/lib/pdfText";
import { isYanmarStatement, parseYanmarStatement, type YanmarStatement } from "@/lib/yanmarStatement";
import { isPdf, toDataUrl } from "@/lib/receiptFile";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import type { ReceiptRead } from "@/lib/expenses";
import {
  KIND_LABEL, PURCHASE_KINDS, allocatePayments, draftFromReceipt, dueSoon, isCredit, payBadge, purchaseTitle, signedTotal, summarize, vendorBalance, vendorLedger,
  type PurchaseKind, type PurchaseRow, type VendorInfo, type VendorPaymentRow,
} from "@/lib/purchases";
import { cn } from "@/lib/utils";

type Tab = "list" | "payable" | "payments" | "ledger" | "prices" | "report" | "settle";
const monthEnd = (m: string) => { const [y, mm] = m.split("-").map(Number); return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10); };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** 매입관리 사용법: 다른 직원이 처음 볼 때 화면 사진으로 (접어 두면 기억한다) */
function PurchaseGuide() {
  // 처음에는 접어 두고 한 줄만 (펼치면 그 선택을 기억한다)
  const [open, setOpen] = useState(() => { try { return localStorage.getItem("purchases.guide") === "open"; } catch { return false; } });
  const [zoom, setZoom] = useState<string | null>(null);
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem("purchases.guide", v ? "open" : "closed"); } catch { /* 기억 못 해도 된다 */ } };
  const steps = [
    { img: "/guide/purchases-1.jpg", title: "① 매입 등록", text: "「매입 등록」에서 부품·기계·작업기·기타를 고르고 거래처, 품목, 결제 방법, 사진을 넣어요. 얀마 거래명세서 PDF나 다른 명세서 사진은 「명세서 올리기」로 바로 읽어요." },
    { img: "/guide/purchases-2.jpg", title: "② 저절로 연결", text: "저장하면 부품은 부품관리 「입고 대기」로, 기계·작업기는 기계관리 재고로, 금액은 지출 관리로, 외상이면 거래처 미지급으로 들어가요." },
    { img: "/guide/purchases-3.jpg", title: "③ 미지급 · 출금", text: "「미지급」에서 거래처별 남은 돈과 결제일 지난 외상을 보고 「출금」을 누르면 오래된 외상부터 갚은 것으로 계산해요." },
    { img: "/guide/purchases-4.jpg", title: "④ 거래처 원장", text: "「거래처 원장」에서 기초·매입·출금·잔액을 날짜순으로 보고 엑셀이나 인쇄로 업체와 맞춰 봐요." },
  ];
  return (
    <section className="rounded-3xl border bg-card p-3 sm:p-4">
      <button type="button" className="w-full flex items-center gap-2 text-left" onClick={toggle} aria-expanded={open}>
        <BookOpen className="h-5 w-5 text-primary" />
        <span className="font-bold flex-1">매입관리 사용법</span>
        <span className="text-xs text-muted-foreground">{open ? "접기" : "펼치기"}</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 flex gap-3 overflow-x-auto snap-x pb-1 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:overflow-visible">
          {steps.map((s) => (
            <figure key={s.title} className="rounded-2xl border bg-muted/30 overflow-hidden shrink-0 w-[82%] snap-start sm:w-auto">
              <button type="button" className="block w-full bg-muted" onClick={() => setZoom(s.img)} aria-label={`${s.title} 화면 크게 보기`}>
                <img src={s.img} alt={`${s.title} 화면`} loading="lazy" className="w-full aspect-[4/3] object-cover object-top" />
              </button>
              <figcaption className="p-2.5">
                <p className="text-sm font-semibold">{s.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">{s.text}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <Dialog open={!!zoom} onOpenChange={(v) => !v && setZoom(null)}>
        <DialogContent className="max-w-4xl p-2">
          <DialogTitle className="sr-only">사용법 화면</DialogTitle>
          {zoom && <img src={zoom} alt="사용법 화면" className="w-full max-h-[84vh] object-contain rounded-2xl" />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * 매입관리: 매입 전표(부품·기계·작업기·기타), 거래처 미지급과 출금, 출금 내역, 거래처 원장.
 * 매입을 등록하면 부품 입고 대기·기계관리 재고·지출·미지급이 한 번에 맞춰진다 (create_purchase).
 */
export default function PurchasesPage() {
  const qc = useQueryClient();
  const { hasPermission } = useUserRole();
  const canManage = hasPermission("manage_purchases");
  // 얀마 월 정산서는 관리자·세무·마감 권한만 (RLS도 같다)
  const canSettle = hasPermission("view_accounting");
  const [params, setParams] = useSearchParams();
  const asked = (params.get("tab") as Tab) || "list";
  const tab: Tab = asked === "settle" && !canSettle ? "list" : asked;
  const setTab = (t: Tab) => { const n = new URLSearchParams(params); n.set("tab", t); setParams(n, { replace: true }); };
  const today = kstToday();
  const tabOptions: { value: Tab; label: string }[] = [
    { value: "list", label: "매입" }, { value: "payable", label: "미지급" }, { value: "payments", label: "출금 내역" }, { value: "ledger", label: "거래처 원장" },
    { value: "prices", label: "단가 이력" }, { value: "report", label: "현황" },
    ...(canSettle ? [{ value: "settle" as const, label: "얀마 정산" }] : []),
  ];

  const { data: purchases = [], isLoading } = useAllPurchases();
  const { data: payments = [] } = useVendorPayments();
  const { data: vendors = [] } = useVendorsInfo();
  const { data: cards = [] } = useCards();
  const alloc = useMemo(() => allocatePayments(vendors, purchases, payments), [vendors, purchases, payments]);

  const [formOpen, setFormOpen] = useState(false);
  const [initial, setInitial] = useState<PurchaseFormInitial | null>(null);
  // 업체관리에서 누른 매입은 ?purchase= 로 바로 연다
  const [detailId, setDetailId] = useState<string | null>(() => params.get("purchase"));
  const [payOpen, setPayOpen] = useState<{ vendorId: string | null } | null>(null);
  const [yanmar, setYanmar] = useState<{ file: File; statement: YanmarStatement } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const detail = purchases.find((p) => p.id === detailId) ?? null;

  const payable = useMemo(() => vendors.map((v) => ({ v, b: vendorBalance(v, purchases, payments) })), [vendors, purchases, payments]);
  const totalPayable = payable.reduce((s, x) => s + Math.max(0, x.b.balance), 0);

  const openNew = (init: PurchaseFormInitial | null = null) => { setInitial(init); setFormOpen(true); };

  // 명세서 올리기: 얀마 PDF는 글자층으로 바로, 그 밖에는 AI가 읽어 등록 칸을 채운다 (사람이 확인 후 저장)
  const readFile = async (file: File, more: File[] = []) => {
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("10MB 이하 파일만 올릴 수 있어요");
      if (isPdf(file)) {
        try {
          setBusy("PDF 읽는 중…");
          const pages = await readPdfText(file, 10);
          if (isYanmarStatement(pages)) {
            const statement = parseYanmarStatement(pages);
            if (statement.lines.length) { setYanmar({ file, statement }); return; }
          }
        } catch { /* 글자층 없는 PDF는 AI로 */ }
      }
      setBusy(`「${file.name}」 읽는 중… (AI가 품목·금액을 나눠요)`);
      const { dataUrl, blob, ext, type } = await toDataUrl(file);
      const { data: u } = await supabase.auth.getUser();
      const path = `${u.user?.id ?? "anon"}/purchase-${today}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const up = await supabase.storage.from(RECEIPT_BUCKET).upload(path, blob, { contentType: type });
      if (up.error) throw new Error(up.error.message);
      const { data, error } = await supabase.functions.invoke("read-receipt", { body: { file: dataUrl, filename: file.name } });
      if (error || data?.error) {
        let msg = data?.error ?? error?.message ?? "판독 실패";
        try { const ctx = await (error as { context?: { json?: () => Promise<{ error?: string }> } })?.context?.json?.(); if (ctx?.error) msg = ctx.error; } catch { /* 본문 없음 */ }
        await supabase.storage.from(RECEIPT_BUCKET).remove([path]);
        throw new Error(msg);
      }
      const d = draftFromReceipt(data as ReceiptRead, today);
      const card = cardByLast4(cards, d.cardLast4);
      // 사진으로 찍은 명세서는 매입 사진에도 붙여 다른 직원이 바로 본다
      openNew({
        kind: d.kind, vendorName: d.vendorName, businessNumber: d.businessNumber, date: d.date, items: d.items, vatMode: d.vatMode,
        payment: card ? "카드" : d.payment, cardId: card?.id ?? null, statementBalance: d.statementBalance, filePath: path, source: "statement",
        photos: [file, ...more].filter((f) => f.type.startsWith("image/")),
      });
    } catch (e) {
      toast.error(`명세서를 읽지 못했어요: ${(e as Error).message}`, { description: "「매입 등록」으로 직접 적어 주세요." });
    } finally {
      setBusy(null);
    }
  };

  // 홈 「사진으로 등록」 → 매입: 첫 파일을 읽고 나머지 사진은 매입 사진으로 붙인다
  useEffect(() => {
    if (!canManage) return;
    const files = takeHandoff("purchase");
    if (files?.length) void readFile(files[0], files.slice(1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="매입 관리"
        sub={<>미지급 {won(totalPayable)} · 매입 {purchases.length}건</>}
        actions={canManage ? (
          <>
            <Button variant="outline" className="h-11 rounded-full bg-card gap-1.5 hidden sm:inline-flex" onClick={() => setPayOpen({ vendorId: null })}><Wallet className="h-4 w-4" />출금</Button>
            <Button variant="outline" className="h-11 rounded-full bg-card gap-1.5" onClick={() => fileRef.current?.click()} disabled={!!busy}><FileUp className="h-4 w-4" />명세서<span className="hidden sm:inline"> 올리기</span></Button>
            <Button className="h-11 rounded-full px-5 gap-1.5" onClick={() => openNew()}><Plus className="h-4 w-4" />매입 등록</Button>
          </>
        ) : undefined}
      />
      <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
      {busy && <div className="rounded-xl border border-primary/40 bg-primary/10 text-primary px-4 py-3 text-sm flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{busy}</div>}

      <PurchaseGuide />

      {/* 휴대폰: 지금 보는 탭 이름 + 전체 메뉴 (옆으로 밀어야 보이는 탭이 없게) / 넓은 화면: 버튼 줄 */}
      <div className="sm:hidden">
        <Select value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <SelectTrigger className="h-11 rounded-xl font-semibold" aria-label="보기"><SelectValue /></SelectTrigger>
          <SelectContent>{tabOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="hidden sm:block overflow-x-auto -mx-1 px-1">
        <Segmented<Tab> label="보기" value={tab} onChange={setTab} options={tabOptions} />
      </div>

      {isLoading ? <Skeleton className="h-64 rounded-3xl" />
        : tab === "list" ? <PurchaseList rows={purchases} alloc={alloc} onOpen={setDetailId} />
        : tab === "payable" ? <PayableBoard payable={payable} purchases={purchases} alloc={alloc} canManage={canManage} onPayAny={() => setPayOpen({ vendorId: null })}
            onPay={(vendorId) => setPayOpen({ vendorId })} onLedger={(id) => { const n = new URLSearchParams(params); n.set("tab", "ledger"); n.set("vendor", id); setParams(n, { replace: true }); }} onOpen={setDetailId} />
        : tab === "prices" ? <PriceHistoryBoard purchases={purchases} onOpen={setDetailId} />
        : tab === "report" ? <PurchaseReportBoard purchases={purchases} />
        : tab === "settle" ? <SettlementBoard purchases={purchases} canApply={canManage} />
        : tab === "payments" ? <PaymentsList vendors={vendors} payments={payments} canManage={canManage} onChanged={() => invalidatePurchases(qc)} />
        : <LedgerBoard vendors={vendors} purchases={purchases} payments={payments} vendorId={params.get("vendor")}
            onVendor={(id) => { const n = new URLSearchParams(params); n.set("vendor", id); setParams(n, { replace: true }); }} onOpen={setDetailId} />}

      <PurchaseFormDialog open={formOpen} onOpenChange={setFormOpen} initial={initial} onSaved={(id) => setDetailId(id)} />
      {detail && <PurchaseDetailDialog purchase={detail} purchases={purchases} alloc={alloc} canEdit={canManage} onOpenChange={(v) => !v && setDetailId(null)} onOpenPurchase={setDetailId} />}
      <VendorPaymentDialog open={!!payOpen} onOpenChange={(v) => !v && setPayOpen(null)} vendors={vendors} purchases={purchases} payments={payments} vendorId={payOpen?.vendorId ?? null} />
      {yanmar && <YanmarStatementDialog file={yanmar.file} statement={yanmar.statement} onDone={(saved) => { setYanmar(null); if (saved) invalidatePurchases(qc); }} />}
    </div>
  );
}

// ───────── 매입 ─────────

function PurchaseList({ rows, alloc, onOpen }: { rows: PurchaseRow[]; alloc: ReturnType<typeof allocatePayments>; onOpen: (id: string) => void }) {
  const today = kstToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [allTime, setAllTime] = useState(false);
  const [kind, setKind] = useState<PurchaseKind | "all">("all");
  const [q, setQ] = useState("");
  const [onlyCredit, setOnlyCredit] = useState(false);
  const [noTax, setNoTax] = useState(false);
  const [limit, setLimit] = useState(100);

  const inPeriod = useMemo(() => rows.filter((r) => allTime || (r.purchase_date >= `${month}-01` && r.purchase_date <= monthEnd(month))), [rows, month, allTime]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return inPeriod.filter((r) => (kind === "all" || r.kind === kind)
      && (!onlyCredit || (!r.is_return && isCredit(r.payment_method) && (alloc.get(r.id)?.remaining ?? r.total_amount) > 0))
      && (!noTax || (!r.tax_invoice && !r.is_return))
      && (!t || [r.vendor_name, r.doc_number, r.memo, ...(r.purchase_items ?? []).flatMap((i) => [i.name, i.part_code])].some((v) => (v ?? "").toLowerCase().includes(t))));
  }, [inPeriod, kind, q, onlyCredit, noTax, alloc]);
  const s = summarize(inPeriod);
  const shownSum = shown.reduce((a, r) => a + signedTotal(r), 0);

  const exportXlsx = () => {
    const aoa = [["매입일", "거래처", "종류", "품목", "명세서 번호", "지점", "공급가액", "부가세", "합계", "결제", "남은 돈", "결제 예정일", "세금계산서", "메모"],
      ...shown.map((r) => [r.purchase_date, r.vendor_name, r.is_return ? `${KIND_LABEL[r.kind]} 반품` : KIND_LABEL[r.kind], purchaseTitle(r.purchase_items ?? [], r.kind), r.doc_number ?? "", r.branch ?? "",
        r.supply_amount ?? "", r.vat_amount ?? "", signedTotal(r), r.is_return ? (isCredit(r.payment_method) ? "미지급에서 뺌" : `${r.payment_method} 환불`) : r.payment_method,
        !r.is_return && isCredit(r.payment_method) ? alloc.get(r.id)?.remaining ?? r.total_amount : 0,
        r.due_date ?? "", r.tax_invoice ? "받음" : "", r.memo ?? ""])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [11, 16, 6, 28, 14, 6, 12, 10, 12, 8, 12, 11, 8, 24].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "매입");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["거래처", "건수", "합계"], ...s.byVendor.map((v) => [v.vendor, v.count, v.amount])]), "거래처별");
    XLSX.writeFile(wb, `매입_${allTime ? "전체" : month}.xlsx`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="month" value={month} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setAllTime(false); } }} className="w-40 h-11 rounded-xl bg-card" aria-label="월" disabled={allTime} />
        <label className="flex items-center gap-1.5 text-sm cursor-pointer"><Checkbox checked={allTime} onCheckedChange={(v) => setAllTime(!!v)} />전체 기간</label>
        <SearchField value={q} onChange={setQ} placeholder="거래처, 품목, 부품번호, 명세서 번호" className="min-w-[14rem] flex-1" />
        <Button variant="outline" className="h-11 rounded-full bg-card gap-1.5" onClick={exportXlsx} disabled={!shown.length}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {(["all", ...PURCHASE_KINDS] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)}
            className={cn("rounded-full border px-3 py-1 text-sm", kind === k ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted")}>
            {k === "all" ? "전체" : KIND_LABEL[k]} <span className="text-xs opacity-70">{k === "all" ? s.count : s.byKind.find((x) => x.kind === k)?.count ?? 0}</span>
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1.5 text-sm cursor-pointer"><Checkbox checked={onlyCredit} onCheckedChange={(v) => setOnlyCredit(!!v)} />안 갚은 외상만</label>
        <label className="flex items-center gap-1.5 text-sm cursor-pointer"><Checkbox checked={noTax} onCheckedChange={(v) => setNoTax(!!v)} />계산서 안 받은 것</label>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[
          [allTime ? "전체 매입" : `${month.replace("-", "년 ")}월 매입`, won(s.total), `${s.count}건 · 부가세 ${won(s.vat)}${s.returnCount ? ` · 반품 ${s.returnCount}건 뺌` : ""}`],
          ["외상·어음", won(s.credit), "나중에 출금할 매입"],
          ["세금계산서 안 받음", `${s.taxMissing}건`, "받으면 매입 상세에서 체크"],
          ["많이 산 거래처", s.byVendor[0]?.vendor ?? "-", s.byVendor[0] ? won(s.byVendor[0].amount) : ""],
        ].map(([l, v, sub]) => (
          <div key={l} className="rounded-2xl border bg-card px-3 py-2.5 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{l}</p>
            <p className="text-lg sm:text-xl font-extrabold tabular-nums truncate">{v}</p>
            <p className="text-[11px] text-muted-foreground truncate">{sub}</p>
          </div>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">이 조건에 맞는 매입이 없어요.</p>
      ) : (
        <div className="rounded-3xl border bg-card p-1.5 sm:p-2">
          {(q || kind !== "all" || onlyCredit || noTax) && <p className="px-2 py-1 text-xs text-muted-foreground">찾은 매입 {shown.length}건 · {won(shownSum)}</p>}
          {shown.slice(0, limit).map((r) => {
            const b = payBadge(r, alloc, today);
            return (
              <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="w-full text-left flex items-center gap-3 px-2.5 py-3 rounded-2xl hover:bg-foreground/[0.04] transition-colors">
                <span className="w-12 shrink-0 text-center">
                  <span className="block text-[11px] text-muted-foreground tabular-nums">{r.purchase_date.slice(5).replace("-", "/")}</span>
                  <span className={cn("block rounded-full text-[11px] font-semibold mt-0.5", r.is_return ? BADGE_TONE.return : "bg-muted")}>{r.is_return ? "반품" : KIND_LABEL[r.kind]}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold truncate">{r.vendor_name}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {purchaseTitle(r.purchase_items ?? [], r.kind)}{r.doc_number ? ` · ${r.doc_number}` : ""}{r.branch ? ` · ${r.branch}` : ""}
                    {r.photo_paths.length ? <span className="inline-flex items-center gap-0.5 ml-1"><ImageIcon className="h-3 w-3" />{r.photo_paths.length}</span> : null}
                    {!r.tax_invoice && !r.is_return && <span className="ml-1 text-amber-700 dark:text-amber-400">· 계산서 아직</span>}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className={cn("block font-bold tabular-nums", r.is_return && "text-violet-700 dark:text-violet-300")}>{r.is_return ? "−" : ""}{won(r.total_amount)}</span>
                  <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold mt-0.5", BADGE_TONE[b.tone])}>{b.label}</span>
                </span>
              </button>
            );
          })}
          <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + 100)} />
        </div>
      )}
    </div>
  );
}

// ───────── 미지급 ─────────

function PayableBoard({ payable, purchases, alloc, canManage, onPay, onPayAny, onLedger, onOpen }: {
  payable: { v: VendorInfo; b: ReturnType<typeof vendorBalance> }[]; purchases: PurchaseRow[]; alloc: ReturnType<typeof allocatePayments>;
  canManage: boolean; onPay: (vendorId: string) => void; onPayAny: () => void; onLedger: (vendorId: string) => void; onOpen: (id: string) => void;
}) {
  const today = kstToday();
  const [showAll, setShowAll] = useState(false);
  const due = dueSoon(purchases, alloc, today, 14);
  const overdue = due.filter((d) => d.overdue);
  const list = payable.filter((x) => showAll || x.b.balance !== 0).sort((a, b) => b.b.balance - a.b.balance);
  const total = payable.reduce((s, x) => s + Math.max(0, x.b.balance), 0);
  const unpaidOf = (vid: string) => purchases.filter((p) => p.vendor_id === vid && isCredit(p.payment_method) && (alloc.get(p.id)?.remaining ?? 0) > 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
        <div className="rounded-2xl bg-primary/10 px-4 py-3"><p className="text-xs text-muted-foreground">줄 돈 (미지급 합계)</p><p className="text-2xl font-extrabold tabular-nums text-primary">{won(total)}</p></div>
        <div className={cn("rounded-2xl px-4 py-3", overdue.length ? "bg-rose-500/10" : "bg-muted/60")}>
          <p className="text-xs text-muted-foreground">결제일 지난 외상</p>
          <p className={cn("text-2xl font-extrabold tabular-nums", overdue.length && "text-rose-600")}>{won(overdue.reduce((s, d) => s + d.remaining, 0))}</p>
          <p className="text-[11px] text-muted-foreground">{overdue.length}건</p>
        </div>
        <div className="rounded-2xl bg-muted/60 px-4 py-3 col-span-2 lg:col-span-1"><p className="text-xs text-muted-foreground">2주 안에 줄 돈</p><p className="text-2xl font-extrabold tabular-nums">{won(due.filter((d) => !d.overdue).reduce((s, d) => s + d.remaining, 0))}</p></div>
      </div>

      {due.length > 0 && (
        <section className="rounded-3xl border bg-card p-3 space-y-1.5">
          <h3 className="text-sm font-bold">결제 예정</h3>
          {due.map((d) => (
            <button key={d.id} type="button" onClick={() => onOpen(d.id)} className="w-full text-left flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-muted text-sm">
              <span className={cn("tabular-nums text-xs w-20 shrink-0 font-semibold", d.overdue ? "text-rose-600" : "text-muted-foreground")}>{d.due_date}{d.overdue ? " 지남" : ""}</span>
              <span className="font-medium truncate">{d.vendor_name}</span>
              <span className="text-xs text-muted-foreground truncate flex-1">{purchaseTitle(d.purchase_items ?? [], d.kind)}</span>
              <span className="tabular-nums font-semibold shrink-0">{won(d.remaining)}</span>
            </button>
          ))}
        </section>
      )}

      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold flex-1">거래처별</h3>
        {canManage && <Button size="sm" variant="outline" className="gap-1 sm:hidden" onClick={onPayAny}><Wallet className="h-4 w-4" />출금</Button>}
        <label className="flex items-center gap-1.5 text-sm cursor-pointer"><Checkbox checked={showAll} onCheckedChange={(v) => setShowAll(!!v)} />잔액 없는 거래처도</label>
      </div>
      {list.length === 0 ? <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">줄 돈이 없어요.</p> : (
        <div className="grid gap-2 md:grid-cols-2">
          {list.map(({ v, b }) => {
            const unpaid = unpaidOf(v.id);
            const oldest = unpaid.map((p) => p.purchase_date).sort()[0];
            const late = unpaid.some((p) => p.due_date && p.due_date < today);
            const stmt = purchases.filter((p) => p.vendor_id === v.id && p.statement_balance != null).sort((a, c) => c.purchase_date.localeCompare(a.purchase_date))[0];
            const diff = stmt ? Number(stmt.statement_balance) - b.balance : 0;
            return (
              <div key={v.id} className={cn("rounded-2xl border bg-card p-3 space-y-2", late && "border-rose-500/40")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <Link to={`/vendors/${v.id}`} className="font-semibold hover:underline">{v.name}</Link>
                    <p className="text-xs text-muted-foreground">외상 {unpaid.length}건{oldest ? ` · 가장 오래된 것 ${oldest}` : ""}{b.lastPaid ? ` · 최근 출금 ${b.lastPaid}` : ""}</p>
                  </div>
                  <p className={cn("text-xl font-extrabold tabular-nums", b.balance > 0 ? "text-primary" : "text-muted-foreground")}>{won(b.balance)}</p>
                </div>
                {stmt && (
                  <p className={cn("text-xs rounded-xl px-2.5 py-1.5", diff ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300")}>
                    업체 명세서 잔액 {won(Number(stmt.statement_balance))} ({stmt.purchase_date}){diff ? ` · 우리 계산과 ${won(Math.abs(diff))} 차이` : " · 우리 계산과 같아요"}
                  </p>
                )}
                <div className="flex gap-1.5">
                  {canManage && b.balance > 0 && <Button size="sm" className="gap-1" onClick={() => onPay(v.id)}><Wallet className="h-4 w-4" />출금</Button>}
                  <Button size="sm" variant="outline" className="gap-1" onClick={() => onLedger(v.id)}><ArrowRightLeft className="h-4 w-4" />원장</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ───────── 출금 내역 ─────────

function PaymentsList({ vendors, payments, canManage, onChanged }: { vendors: VendorInfo[]; payments: VendorPaymentRow[]; canManage: boolean; onChanged: () => void }) {
  const today = kstToday();
  const [from, setFrom] = useState(() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 2, 1); return d.toISOString().slice(0, 10); });
  const [to, setTo] = useState(today);
  const [q, setQ] = useState("");
  const name = (id: string) => vendors.find((v) => v.id === id)?.name ?? "거래처";
  const rows = payments.filter((p) => p.paid_date >= from && p.paid_date <= to && (!q.trim() || `${name(p.vendor_id)} ${p.notes ?? ""} ${p.bank_account ?? ""}`.includes(q.trim())));
  const sum = rows.reduce((s, p) => s + Number(p.amount), 0);
  const del = async (id: string, paths: string[]) => {
    if (!window.confirm("이 출금 기록을 지울까요? 거래처 미지급이 다시 늘어요.")) return;
    const { error } = await db.from("vendor_payments").delete().eq("id", id);
    if (error) { toast.error(error.message); return; }
    if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths);
    toast.success("지웠어요");
    onChanged();
  };
  const exportXlsx = () => {
    const ws = XLSX.utils.aoa_to_sheet([["출금일", "거래처", "금액", "방법", "보낸 통장", "메모"], ...rows.map((p) => [p.paid_date, name(p.vendor_id), Number(p.amount), p.method ?? "", p.bank_account ?? "", p.notes ?? ""])]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "출금"); XLSX.writeFile(wb, `출금_${from}_${to}.xlsx`);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" className="w-40 h-11 bg-card" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="부터" />
        <span className="text-muted-foreground">~</span>
        <Input type="date" className="w-40 h-11 bg-card" value={to} onChange={(e) => setTo(e.target.value)} aria-label="까지" />
        <SearchField value={q} onChange={setQ} placeholder="거래처, 통장, 메모" className="min-w-[12rem] flex-1" />
        <Button variant="outline" className="h-11 rounded-full bg-card gap-1.5" onClick={exportXlsx} disabled={!rows.length}><Download className="h-4 w-4" />엑셀</Button>
      </div>
      <p className="text-sm">출금 <b>{rows.length}건</b> · 합계 <b className="tabular-nums">{won(sum)}</b></p>
      {rows.length === 0 ? <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">이 기간 출금이 없어요.</p> : (
        <ul className="rounded-3xl border bg-card divide-y">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2.5 text-sm">
              <span className="tabular-nums text-xs text-muted-foreground w-20 shrink-0">{p.paid_date}</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{name(p.vendor_id)}</span>
                <span className="block text-xs text-muted-foreground truncate">{[p.method, p.bank_account, p.notes].filter(Boolean).join(" · ")}{p.photo_paths?.length ? " · 사진" : ""}</span>
              </span>
              <span className="tabular-nums font-bold shrink-0">{won(Number(p.amount))}</span>
              {canManage && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="출금 지우기" onClick={() => void del(p.id, p.photo_paths ?? [])}><Trash2 className="h-4 w-4" /></Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ───────── 거래처 원장 ─────────

function LedgerBoard({ vendors, purchases, payments, vendorId, onVendor, onOpen }: {
  vendors: VendorInfo[]; purchases: PurchaseRow[]; payments: VendorPaymentRow[];
  vendorId: string | null; onVendor: (id: string) => void; onOpen: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const vendor = vendors.find((v) => v.id === vendorId) ?? null;
  const lines = useMemo(() => (vendor ? vendorLedger(vendor, purchases, payments) : []), [vendor, purchases, payments]);
  const hits = vendors.filter((v) => !q.trim() || v.name.includes(q.trim()));
  const sumP = lines.reduce((s, l) => s + l.purchase, 0);
  const sumX = lines.reduce((s, l) => s + l.payment, 0);

  const exportXlsx = () => {
    if (!vendor) return;
    const ws = XLSX.utils.aoa_to_sheet([["일자", "구분", "적요", "매입", "출금", "잔액"], ...lines.map((l) => [l.date, l.kind, l.text, l.purchase || "", l.payment || "", l.balance])]);
    ws["!cols"] = [11, 6, 40, 12, 12, 12].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "원장"); XLSX.writeFile(wb, `거래처원장_${vendor.name}.xlsx`);
  };
  const print = () => {
    if (!vendor) return;
    const n = (x: number) => (x ? `${x < 0 ? "−" : ""}${Math.round(Math.abs(x)).toLocaleString("ko-KR")}` : "");
    printHtmlDocument(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>거래처 원장 - ${esc(vendor.name)}</title><style>
@page{size:A4;margin:12mm}body{font-family:"Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;font-size:11px;color:#111}
h1{font-size:20px;margin:0 0 2px}p{margin:0 0 10px;color:#555}table{width:100%;border-collapse:collapse}
th{background:#111827;color:#fff;padding:5px;font-weight:600}td{padding:5px;border-bottom:1px solid #e5e7eb}td.r{text-align:right;white-space:nowrap}
tfoot td{font-weight:700;border-top:2px solid #111}</style></head><body>
<h1>거래처 원장 · ${esc(vendor.name)}</h1><p>${kstToday()} 출력 · 기초 → 매입·반품 → 출금 순 누적 잔액 (매입관리)</p>
<table><thead><tr><th>일자</th><th>구분</th><th>적요</th><th>매입</th><th>출금</th><th>잔액</th></tr></thead><tbody>
${lines.map((l) => `<tr><td>${esc(l.date)}</td><td>${l.kind}</td><td>${esc(l.text)}</td><td class="r">${n(l.purchase)}</td><td class="r">${n(l.payment)}</td><td class="r">${Math.round(l.balance).toLocaleString("ko-KR")}</td></tr>`).join("")}
</tbody><tfoot><tr><td colspan="3">합계</td><td class="r">${n(sumP)}</td><td class="r">${n(sumX)}</td><td class="r">${Math.round(lines.at(-1)?.balance ?? 0).toLocaleString("ko-KR")}</td></tr></tfoot></table></body></html>`);
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[16rem_1fr]">
      <div className="rounded-3xl border bg-card p-2 space-y-1 lg:max-h-[70vh] lg:overflow-y-auto">
        <div className="relative p-1">
          <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8 h-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="거래처 찾기" />
        </div>
        <div className="flex lg:block gap-1 overflow-x-auto">
          {hits.map((v) => (
            <button key={v.id} type="button" onClick={() => onVendor(v.id)}
              className={cn("shrink-0 lg:w-full text-left rounded-xl px-3 py-2 text-sm", v.id === vendorId ? "bg-primary/15 text-primary font-semibold" : "hover:bg-muted")}>{v.name}</button>
          ))}
        </div>
      </div>
      <div className="space-y-2 min-w-0">
        {!vendor ? <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">거래처를 고르면 매입·출금·잔액이 날짜순으로 보여요.</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold flex-1">{vendor.name}</h3>
              <span className="text-sm">잔액 <b className="tabular-nums text-primary">{won(lines.at(-1)?.balance ?? 0)}</b></span>
              <Button size="sm" variant="outline" className="gap-1" onClick={exportXlsx}><Download className="h-4 w-4" />엑셀</Button>
              <Button size="sm" variant="outline" className="gap-1" onClick={print}><Printer className="h-4 w-4" />인쇄</Button>
            </div>
            <div className="rounded-3xl border bg-card overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left p-2.5 font-medium">일자</th><th className="text-left p-2.5 font-medium">적요</th>
                  <th className="text-right p-2.5 font-medium">매입</th><th className="text-right p-2.5 font-medium">출금</th><th className="text-right p-2.5 font-medium">잔액</th>
                </tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={`${l.ref ?? "o"}-${i}`} className={cn("border-b last:border-0", (l.kind === "매입" || l.kind === "반품") && l.ref && "cursor-pointer hover:bg-muted/40")}
                      onClick={() => (l.kind === "매입" || l.kind === "반품") && l.ref && onOpen(l.ref)}>
                      <td className="p-2.5 tabular-nums text-xs whitespace-nowrap">{l.date || "-"}</td>
                      <td className="p-2.5"><span className={cn("mr-1.5 rounded px-1.5 text-[11px] font-semibold", l.kind === "출금" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : l.kind === "매입" ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : l.kind === "반품" || l.kind === "환불" ? BADGE_TONE.return : "bg-muted")}>{l.kind}</span>{l.text}</td>
                      <td className="p-2.5 text-right tabular-nums whitespace-nowrap">{l.purchase ? (l.purchase < 0 ? `−${won(-l.purchase)}` : won(l.purchase)) : ""}</td>
                      <td className="p-2.5 text-right tabular-nums whitespace-nowrap">{l.payment ? (l.payment < 0 ? `−${won(-l.payment)}` : won(l.payment)) : ""}</td>
                      <td className="p-2.5 text-right tabular-nums whitespace-nowrap font-semibold">{won(l.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t-2 font-bold"><td className="p-2.5" colSpan={2}>합계</td><td className="p-2.5 text-right tabular-nums whitespace-nowrap">{won(sumP)}</td><td className="p-2.5 text-right tabular-nums whitespace-nowrap">{won(sumX)}</td><td className="p-2.5 text-right tabular-nums whitespace-nowrap text-primary">{won(lines.at(-1)?.balance ?? 0)}</td></tr></tfoot>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">기초 잔액은 <Link to={`/vendors/${vendor.id}`} className="text-primary underline">업체관리 → {vendor.name}</Link>에서 정해요. 현금·카드로 바로 낸 매입은 같은 날 출금으로 같이 적혀요.</p>
          </>
        )}
      </div>
    </div>
  );
}
