import { callRpc } from "@/lib/callRpc";
import { saveErrorText, saveErrorTitle, useEditKey } from "@/lib/saveKey";
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EXPENSE_CATEGORIES, categoryChoices, expenseSheet, receiptToRows, spreadVat, totalsByCategory, type Expense, type ReceiptRead } from "@/lib/expenses";
import { Camera, CreditCard, Download, FileText, Loader2, Plus, Receipt, Trash2, Upload, Image as ImageIcon } from "lucide-react";
import { PageHeader, SearchField, SectionTabs, Segmented } from "@/components/page/PageParts";
import { readPdfText } from "@/lib/pdfText";
import { isYanmarStatement, parseYanmarStatement, type YanmarStatement } from "@/lib/yanmarStatement";
import YanmarStatementDialog from "@/components/partReceipts/YanmarStatementDialog";
import { codeFromDescription, generalPartCode, matchVendor, type Branch } from "@/lib/partReceipts";
import ReceiptCheckNote from "@/components/expenses/ReceiptCheckNote";
import { totalGap, type ReceiptCheck } from "@/lib/receiptCheck";
import { applyVatMode, guessVatMode, vatTotals, type VatMode } from "@/lib/purchases";
import VatModeChips from "@/components/purchases/VatModeChips";
import { loadVendors } from "@/components/partReceipts/receiptData";
import { ToastAction } from "@/components/ui/toast";
import { useNavigate } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { CardsPanel, PayInfoDialog, cardByLast4, cardLabel, useCards } from "@/components/expenses/Cards";
import { StaffPicker } from "@/components/StaffPicker";
import { ProofDialog, type ProofTarget } from "@/components/expenses/ProofDialog";
import { ManualExpenseDialog } from "@/components/expenses/ManualExpenseDialog";
import { countsInPurchase, deductText, proofNote, proofView } from "@/lib/expenseProof";
import { useVendorBalances } from "@/components/vendors/VendorPayables";
import { useMe } from "@/hooks/useMyAttendance";
import { isPdf, toDataUrl } from "@/lib/receiptFile";
import { cn } from "@/lib/utils";
import { toastDeleted } from "@/components/trash/undoDelete";

const db = supabase as any;
const BUCKET = "receipts";
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const todayStr = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

type Draft = ReturnType<typeof receiptToRows>[number];

export default function ExpensesPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useUserRole();
  const canManage = isAdmin || hasPermission("manage_expenses");
  const [month, setMonth] = useState(() => todayStr().slice(0, 7));
  const [category, setCategory] = useState("전체");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [review, setReview] = useState<{
    rows: Draft[]; fileName: string; total: number | null; vendor: string | null;
    docType: ReceiptRead["doc_type"]; statementBalance: number | null; cardId: string; usedBy: string; payStatus: "외상" | "결제완료"; vatMode: VatMode; check: ReceiptCheck | null; vat: number | null; guests: string;
  } | null>(null);
  const [view, setView] = useState<"list" | "cards">("list");
  const [cardFilter, setCardFilter] = useState("all");
  const [payRow, setPayRow] = useState<Expense | null>(null);
  const [proofRows, setProofRows] = useState<ProofTarget[] | null>(null);
  const { data: cards = [] } = useCards();
  const { data: vendorBalances } = useVendorBalances();
  const { data: me } = useMe();
  const [manualOpen, setManualOpen] = useState(false);
  const [yanmar, setYanmar] = useState<{ file: File; statement: YanmarStatement } | null>(null);
  // 일반 거래처 명세서의 「부품 매입」 줄을 부품 입고 대기로 보낼지 · 어느 지점으로
  const [toReceiving, setToReceiving] = useState(true);
  const [savingReview, setSavingReview] = useState(false);
  const editKey = useEditKey();
  const [receiveBranch, setReceiveBranch] = useState<Branch>("장흥");
  const navigate = useNavigate();
  const { data: vendorList = [] } = useQuery({ queryKey: ["vendors-for-expenses"], queryFn: loadVendors, staleTime: 60_000 });
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const queue = useRef<File[]>([]);

  const { data: rows = [], isLoading } = useQuery<Expense[]>({
    queryKey: ["expenses", month],
    queryFn: async () => {
      const [y, m] = month.split("-").map(Number);
      const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const { data, error } = await db.from("expenses").select("*")
        .gte("expense_date", `${month}-01`).lt("expense_date", end)
        .order("expense_date", { ascending: false }).order("created_at", { ascending: false }).limit(5000);
      if (error) throw error;
      return data as Expense[];
    },
  });

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((r) => (category === "전체" || r.category === category) && (cardFilter === "all" || (cardFilter === "none" ? !r.card_id : r.card_id === cardFilter))
      && (!t || `${r.vendor ?? ""} ${r.description} ${r.notes ?? ""}`.toLowerCase().includes(t)));
  }, [rows, category, q, cardFilter]);
  const totals = useMemo(() => totalsByCategory(rows), [rows]);
  const sum = filtered.reduce((s, r) => s + Number(r.amount || 0), 0);
  const monthSum = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  const update = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<Expense> & { id: string }) => {
      const { error } = await db.from("expenses").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expenses"] }),
    onError: (e: any) => toast({ title: "변경 실패", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async (r: Expense) => {
      const { error } = await db.from("expenses").delete().eq("id", r.id);
      if (error) throw error;
    },
    onSuccess: (_, r) => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      toastDeleted("지출을 지웠어요", "expenses", r.id, () => qc.invalidateQueries({ queryKey: ["expenses"] }));
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const readNext = async () => {
    const file = queue.current.shift();
    if (!file) { setBusy(null); return; }
    setBusy(`「${file.name}」 읽는 중… (AI가 항목을 나누고 검산해요. 20초쯤 걸려요)${queue.current.length ? ` · 남은 ${queue.current.length}장` : ""}`);
    let notYanmarPdf = false;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("10MB 이하 파일만 올릴 수 있습니다.");
      // 얀마 거래명세서 PDF는 글자층을 바로 읽는다 (AI 없이, 부품번호·수량·금액이 정확)
      if (isPdf(file)) {
        try {
          const pages = await readPdfText(file, 10);
          if (isYanmarStatement(pages)) {
            const statement = parseYanmarStatement(pages);
            if (statement.lines.length > 0) {
              setBusy(null);
              setYanmar({ file, statement });
              return;
            }
          }
        } catch (e) { console.warn("[expenses] PDF 글자층 읽기 실패, AI로 읽기", e); /* 글자층이 없는 스캔 PDF 등은 AI로 읽는다 */ }
        notYanmarPdf = true;
      }
      const { dataUrl, blob, ext, type } = await toDataUrl(file);
      const { data: u } = await supabase.auth.getUser();
      const path = `${u.user?.id ?? "anon"}/${todayStr()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: type });
      if (up.error) throw up.error;
      const { data, error } = await supabase.functions.invoke("read-receipt", { body: { file: dataUrl, filename: file.name } });
      if (error || data?.error) {
        let msg = data?.error ?? error?.message ?? "판독 실패";
        try { const ctx = await (error as any)?.context?.json?.(); if (ctx?.error) msg = ctx.error; } catch { /* 본문 없음 */ }
        await supabase.storage.from(BUCKET).remove([path]);
        throw new Error(msg);
      }
      const read = data as ReceiptRead;
      const drafts = receiptToRows(read, todayStr(), { receipt_path: path, receipt_group: crypto.randomUUID() });
      if (drafts.length === 0) throw new Error("금액이 있는 항목을 찾지 못했습니다. 직접 입력해 주세요.");
      setBusy(null);
      const card = cardByLast4(cards, read.card_last4);
      setReview({
        rows: drafts, fileName: file.name, total: read.total, vendor: read.vendor, docType: read.doc_type ?? null,
        statementBalance: typeof read.statement_balance === "number" ? read.statement_balance : null,
        cardId: card?.id ?? "none", usedBy: card?.holder ?? (read.doc_type === "카드명세서" ? "" : me?.name ?? ""),
        // 카드·현금으로 바로 낸 것은 미지급에 넣지 않는다
        payStatus: card || /카드|현금/.test(read.payment_method ?? "") ? "결제완료" : "외상",
        vatMode: read.doc_type === "카드명세서" ? "포함" : guessVatMode(read),
        check: read.check ?? null, vat: read.vat ?? null, guests: "",
      });
    } catch (e: any) {
      const hint = notYanmarPdf ? " (얀마 거래명세서 형식이 아니어서 AI로 읽으려 했습니다. 얀마 사이트에서 받은 원본 PDF는 AI 없이 바로 읽힙니다.)" : "";
      toast({ title: "영수증을 읽지 못했습니다", description: `${e.message}${hint}`, variant: "destructive" });
      readNext();
    }
  };

  const pick = (list: FileList | null) => {
    if (!list?.length) return;
    queue.current.push(...Array.from(list));
    if (!busy && !review && !yanmar) readNext();
  };

  const reviewSum = review ? applyVatMode(review.rows, review.vatMode).reduce((s, r) => s + Number(r.amount || 0), 0) : 0;
  const reviewGap = review ? totalGap(reviewSum, review.total) : null;
  const saveReview = async () => {
    if (!review || savingReview) return;
    if (reviewGap && !window.confirm(`합계가 종이에 찍힌 ${won(review.total)}과 ${won(Math.abs(reviewGap))} 달라요.\n\n이대로 저장할까요?`)) return;
    const card = cards.find((c) => c.id === review.cardId);
    // 단가가 부가세 별도면 낸 금액(10% 더한 값)으로 저장한다
    const kept = applyVatMode(review.rows.filter((r) => r.description.trim() && Number(r.amount)), review.vatMode);
    const valid = (review.vatMode === "포함" && review.docType !== "카드명세서" ? spreadVat(kept, review.total, review.vat) : kept)
      .map((r) => ({ ...r, ...(review.docType === "세금계산서" ? { proof_type: "세금계산서" } : {}), ...(r.category === "접대" ? { guests: review.guests.trim() || null } : {}), card_id: card?.id ?? null, used_by: review.usedBy.trim() || card?.holder || null, payment_method: card ? "카드" : r.payment_method }));
    const partRows = valid.filter((r) => r.category === "부품 매입");
    // 부품 매입 줄은 매입 전표로도: 거래처(없으면 등록) · 부품 입고 대기 · 미지급. 지출은 같은 줄을 그대로 쓴다 (expense_group)
    let purchase: Record<string, unknown> | null = null;
    if (toReceiving && partRows.length > 0) {
      const first = partRows[0];
      const total = partRows.reduce((s, r) => s + Number(r.amount), 0);
      const supply = review.vatMode === "별도" ? total - partRows.reduce((s, r) => s + Number(r.vat ?? 0), 0) : vatTotals(total, review.vatMode).supply;
      purchase = {
        kind: "parts", source: "statement", vendor_name: first.vendor || "거래처", business_number: first.business_number,
        purchase_date: first.expense_date, branch: receiveBranch,
        supply_amount: supply, vat_amount: total - supply, total_amount: total, vat_mode: review.vatMode,
        payment_method: card ? "카드" : review.payStatus === "외상" ? "외상" : "기타", card_id: card?.id ?? null,
        statement_balance: review.statementBalance, file_path: first.receipt_path, expense_group: first.receipt_group,
        items: partRows.map((r) => {
          const qty = Math.max(1, Math.round(Number(r.quantity) || 1));
          return {
            item_kind: "부품", part_code: codeFromDescription(r.description) ?? generalPartCode(first.vendor, r.description),
            name: r.description.trim(), quantity: qty, unit_price: Math.round(Number(r.unit_price) || Number(r.amount) / qty), amount: Math.round(Number(r.amount)),
          };
        }),
      };
    }
    // 지출과 매입 전표를 한 거래로 (0156): 매입이 거절되면 지출도 안 남아, 고쳐서 다시 누르면 된다
    const body = { rows: valid, purchase };
    setSavingReview(true);
    try { await callRpc("save_receipt_expenses", { p: { client_key: editKey(body), ...body } }); editKey.done(); }
    catch (e) { toast({ title: saveErrorTitle(e), description: saveErrorText(e), variant: "destructive" }); return; }
    finally { setSavingReview(false); }
    let receivingNote = "";
    if (purchase) {
      receivingNote = ` · ${receiveBranch} 부품 입고 대기 ${partRows.length}줄`;
      qc.invalidateQueries({ queryKey: ["vendors-for-expenses"] });
      qc.invalidateQueries({ queryKey: ["vendor-balances"] });
    }
    toast({
      title: `지출 ${valid.length}건을 표에 추가했습니다.`,
      description: won(valid.reduce((s, r) => s + Number(r.amount), 0)) + receivingNote,
      action: receivingNote ? <ToastAction altText="부품 입고로 가기" onClick={() => navigate("/parts?tab=receiving")}>입고하러 가기</ToastAction> : undefined,
    });
    if (valid[0]?.expense_date) setMonth(valid[0].expense_date.slice(0, 7));
    qc.invalidateQueries({ queryKey: ["expenses"] });
    setReview(null);
    readNext();
  };
  const cancelReview = async () => {
    const path = review?.rows[0]?.receipt_path;
    if (path) await supabase.storage.from(BUCKET).remove([path]);
    setReview(null);
    readNext();
  };

  const openReceipt = async (path: string) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
    if (error || !data) { toast({ title: "원본을 열 수 없습니다.", variant: "destructive" }); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };

  const exportXlsx = () => {
    const ws = XLSX.utils.aoa_to_sheet(expenseSheet(filtered));
    ws["!cols"] = [10, 18, 14, 10, 30, 6, 10, 12, 10, 10, 10, 16, 16, 6, 16].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "지출");
    const sumWs = XLSX.utils.aoa_to_sheet([["분류", "금액"], ...totalsByCategory(filtered).map((t) => [t.category, t.amount])]);
    XLSX.utils.book_append_sheet(wb, sumWs, "분류별 합계");
    XLSX.writeFile(wb, `지출_${month}${category !== "전체" ? `_${category}` : ""}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="지출 관리"
        sub={<>{month.replace("-", "년 ")}월 지출 {won(monthSum)} · {rows.length}건</>}
        actions={
          <>
            <Button variant="outline" className="h-11 rounded-xl bg-card gap-1.5 hidden sm:inline-flex" onClick={exportXlsx} disabled={filtered.length === 0}>
              <Download className="h-4 w-4" /> 엑셀
            </Button>
            {canManage && (
              <>
                <Button variant="outline" className="h-11 rounded-xl bg-card gap-1.5" onClick={() => setManualOpen(true)}><Plus className="h-4 w-4" /> 직접 입력</Button>
                <Button variant="outline" className="h-11 rounded-xl bg-card gap-1.5 sm:hidden" onClick={() => cameraRef.current?.click()} disabled={!!busy}><Camera className="h-4 w-4" /> 촬영</Button>
                <Button className="h-11 rounded-xl px-5 gap-1.5" onClick={() => fileRef.current?.click()} disabled={!!busy}><Upload className="h-4 w-4" /> 영수증 올리기</Button>
              </>
            )}
          </>
        }
      />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />

      {busy && (
        <div className="rounded-xl border border-primary/40 bg-primary/10 text-primary px-4 py-3 text-sm flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" /> {busy}
        </div>
      )}

      <SectionTabs<"list" | "cards"> label="지출 관리 화면" value={view} onChange={setView} options={[{ value: "list", label: "지출 목록" }, { value: "cards", label: "회사 카드" }]} />

      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="min-w-0 px-2 text-[13px] sm:w-40 sm:px-3 sm:text-sm h-11 rounded-xl bg-card" aria-label="월" />
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className={cn("min-w-0 gap-1 px-3 text-[13px] sm:w-40 sm:text-sm h-11 rounded-xl bg-card [&>span]:truncate", category !== "전체" && "border-primary text-primary")} aria-label="분류"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="전체">전체 분류</SelectItem>
            {EXPENSE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={cardFilter} onValueChange={setCardFilter}>
          <SelectTrigger className={cn("min-w-0 gap-1 px-3 text-[13px] sm:w-44 sm:text-sm h-11 rounded-xl bg-card [&>span]:truncate", cardFilter !== "all" && "border-primary text-primary")} aria-label="카드"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">모든 결제</SelectItem>
            <SelectItem value="none">카드 안 고른 것</SelectItem>
            {cards.map((c) => <SelectItem key={c.id} value={c.id}>{cardLabel(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        <SearchField value={q} onChange={setQ} placeholder="거래처, 내용으로 찾기" className="col-span-full sm:min-w-[12rem]" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">{month.replace("-", "년 ")}월 지출</p>
          <p className="text-[26px] sm:text-[30px] leading-tight font-extrabold tracking-tight tabular-nums mt-1">{won(monthSum)}</p>
          <p className="text-xs text-muted-foreground">{rows.length}건{category !== "전체" || q ? ` · 보이는 것 ${won(sum)}` : ""}</p>
        </CardContent></Card>
        <Card className="sm:col-span-2"><CardContent className="p-4 space-y-1.5">
          <p className="text-xs text-muted-foreground">분류별</p>
          {totals.length === 0 ? <p className="text-sm text-muted-foreground">아직 없음</p> : totals.slice(0, 6).map((t) => (
            <button key={t.category} type="button" onClick={() => setCategory(category === t.category ? "전체" : t.category)} className="w-full flex items-center gap-2 text-sm text-left">
              <span className={`w-24 shrink-0 truncate ${category === t.category ? "text-primary font-semibold" : ""}`}>{t.category}</span>
              <span className="flex-1 h-2 rounded-full bg-muted overflow-hidden"><span className="block h-full bg-primary" style={{ width: `${monthSum ? (t.amount / monthSum) * 100 : 0}%` }} /></span>
              <span className="w-28 text-right tabular-nums">{won(t.amount)}</span>
            </button>
          ))}
        </CardContent></Card>
      </div>

      {view === "cards" ? (
        <CardsPanel rows={rows} month={month} canManage={canManage} onPick={(id) => { setCardFilter(id); setView("list"); }} />
      ) : isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : filtered.length === 0 ? (
        <Card className="border-dashed border-2"><CardContent className="py-14 text-center text-sm text-muted-foreground">
          <Receipt className="h-8 w-8 mx-auto mb-3 opacity-30" />
          이 달 지출이 없습니다. 영수증 사진이나 청구서 PDF를 올리면 AI가 항목별로 나눠 분류해 표에 넣습니다.
        </CardContent></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b bg-muted/30 text-xs text-muted-foreground">
                <th className="text-left p-3 font-medium">날짜</th>
                <th className="text-left p-3 font-medium">거래처</th>
                <th className="text-left p-3 font-medium">내용</th>
                <th className="text-left p-3 font-medium">분류</th>
                <th className="text-right p-3 font-medium">금액</th>
                <th className="p-3 w-20"></th>
              </tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-muted/25">
                    <td className="p-3 whitespace-nowrap tabular-nums">{r.expense_date.slice(5).replace("-", ".")}</td>
                    <td className="p-3 max-w-[11rem]" title={r.vendor ?? ""}>
                      <span className="block truncate">{r.vendor ?? "-"}</span>
                      {/* 휴대폰은 금액 칸이 화면 밖이라 여기에도 보여 준다 */}
                      <span className="block font-semibold tabular-nums md:hidden">{won(Number(r.amount))}</span>
                      {(r.card_id || r.used_by) && <span className="block text-[11px] text-muted-foreground truncate">💳 {[cardLabel(cards.find((c) => c.id === r.card_id)), r.used_by].filter(Boolean).join(" · ")}</span>}
                    </td>
                    <td className="p-3 min-w-[10rem]">{r.description}{r.quantity ? <span className="text-xs text-muted-foreground"> ×{r.quantity}</span> : null}
                      <div className="md:hidden"><ProofLine row={r} onOpen={canManage ? () => setProofRows([r]) : undefined} /></div></td>
                    <td className="p-3">
                      {canManage ? (
                        <Select value={r.category} onValueChange={(v) => update.mutate({ id: r.id, category: v })}>
                          <SelectTrigger className="h-8 w-32 text-xs" aria-label="분류 바꾸기"><SelectValue /></SelectTrigger>
                          <SelectContent>{categoryChoices(r.category).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                        </Select>
                      ) : r.category}
                      <div className="hidden md:block"><ProofLine row={r} onOpen={canManage ? () => setProofRows([r]) : undefined} /></div>
                    </td>
                    <td className="p-3 text-right tabular-nums font-medium whitespace-nowrap">{won(Number(r.amount))}</td>
                    <td className="p-3">
                      <div className="flex gap-1 justify-end">
                        {r.receipt_path && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openReceipt(r.receipt_path!)} aria-label="원본 보기" title="원본 보기">
                            {r.receipt_path.endsWith(".pdf") ? <FileText className="h-4 w-4 text-muted-foreground" /> : <ImageIcon className="h-4 w-4 text-muted-foreground" />}
                          </Button>
                        )}
                        {canManage && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="결제 정보 (카드·사용자)" title="결제 정보 (카드·사용자)" onClick={() => setPayRow(r)}>
                            <CreditCard className={`h-4 w-4 ${r.card_id ? "text-primary" : "text-muted-foreground"}`} />
                          </Button>
                        )}
                        {canManage && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="삭제" onClick={() => { if (confirm("이 지출을 삭제할까요?")) remove.mutate(r); }}>
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="bg-muted/20 font-semibold"><td className="p-3" colSpan={4}>합계 {filtered.length}건</td><td className="p-3 text-right tabular-nums">{won(sum)}</td><td /></tr></tfoot>
            </table>
          </div>
        </Card>
      )}

      {/* AI 판독 결과 확인 → 저장 */}
      <Dialog open={!!review} onOpenChange={(v) => { if (!v) cancelReview(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>읽은 내용 확인 · {review?.fileName}</DialogTitle></DialogHeader>
          {review && (
            <div className="space-y-3">
              <ReceiptCheckNote check={review.check} />
              <div className="grid grid-cols-2 gap-2">
                <Input value={review.rows[0]?.vendor ?? ""} placeholder="거래처" aria-label="거래처"
                  onChange={(e) => setReview({ ...review, rows: review.rows.map((r) => ({ ...r, vendor: e.target.value || null })) })} />
                <Input type="date" value={review.rows[0]?.expense_date ?? ""} aria-label="날짜"
                  onChange={(e) => setReview({ ...review, rows: review.rows.map((r) => ({ ...r, expense_date: e.target.value })) })} />
              </div>
              <div className="space-y-2">
                {review.rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_7rem_2rem] items-center gap-1.5 sm:grid-cols-[1fr_8rem_7rem_2rem]">
                    <Input value={r.description} aria-label="내용" className="col-span-3 sm:col-span-1" onChange={(e) => setReview({ ...review, rows: review.rows.map((x, j) => j === i ? { ...x, description: e.target.value } : x) })} />
                    <Select value={r.category} onValueChange={(v) => setReview({ ...review, rows: review.rows.map((x, j) => j === i ? { ...x, category: v } : x) })}>
                      <SelectTrigger className="text-xs" aria-label="분류"><SelectValue /></SelectTrigger>
                      <SelectContent>{categoryChoices(r.category).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input type="number" inputMode="numeric" value={r.amount} aria-label="금액" className="text-right tabular-nums"
                      onChange={(e) => setReview({ ...review, rows: review.rows.map((x, j) => j === i ? { ...x, amount: Number(e.target.value) } : x) })} />
                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="이 줄 빼기" onClick={() => setReview({ ...review, rows: review.rows.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
              {review.rows.some((r) => r.category === "접대") && <Input value={review.guests} maxLength={200} aria-label="누구와" placeholder="접대: 누구와 썼나요? (예: 거래처가 담당자 외 2명)" onChange={(e) => setReview({ ...review, guests: e.target.value })} />}
              {review.rows.some((r) => r.category === "부품 매입") && (() => {
                const v = matchVendor(vendorList, review.rows[0]?.vendor ?? null, review.rows[0]?.business_number ?? null);
                const n = review.rows.filter((r) => r.category === "부품 매입").length;
                return (
                  <div className="rounded-2xl border bg-muted/40 p-3 space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                      <Checkbox checked={toReceiving} onCheckedChange={(c) => setToReceiving(!!c)} />
                      「부품 매입」 {n}줄을 부품 입고 대기로 보내기 (창고 확인 후 재고 등록)
                    </label>
                    {toReceiving && (
                      <div className="flex items-center gap-3 flex-wrap pl-6">
                        <Segmented<Branch> label="입고 지점" value={receiveBranch} onChange={setReceiveBranch}
                          options={[{ value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]} />
                        <span className="text-xs text-muted-foreground">
                          거래처: {v ? <b className="text-foreground">{v.name} (등록된 거래처)</b> : <b className="text-primary">{review.rows[0]?.vendor || "이름 없음"} · 새로 등록돼요</b>}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="rounded-2xl border p-3 space-y-2">
                <p className="text-sm font-semibold flex items-center gap-1.5"><CreditCard className="h-4 w-4 text-primary" /> 결제 {review.docType === "카드명세서" && <span className="text-xs font-normal text-muted-foreground">· 카드명세서: 줄마다 이용일·가맹점이 들어가요</span>}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Select value={review.cardId} onValueChange={(v) => { const c = cards.find((x) => x.id === v); setReview({ ...review, cardId: v, usedBy: review.usedBy || c?.holder || "", payStatus: v !== "none" ? "결제완료" : review.payStatus }); }}>
                    <SelectTrigger aria-label="카드"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">카드 아님</SelectItem>
                      {cards.filter((c) => c.is_active).map((c) => <SelectItem key={c.id} value={c.id}>{cardLabel(c)}{c.holder ? ` · ${c.holder}` : ""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <StaffPicker value={review.usedBy} onChange={(v) => setReview({ ...review, usedBy: v })} placeholder="쓴 사람" />
                </div>
              </div>
              {(() => {
                const v = matchVendor(vendorList, review.rows[0]?.vendor ?? null, review.rows[0]?.business_number ?? null);
                const bal = v ? vendorBalances?.get(v.id) : undefined;
                const partSum = applyVatMode(review.rows, review.vatMode).filter((r) => r.category === "부품 매입").reduce((s2, r) => s2 + Number(r.amount || 0), 0);
                if (!v && review.statementBalance == null) return null;
                return (
                  <div className="rounded-2xl border bg-muted/30 p-3 space-y-1.5 text-sm">
                    <p className="font-semibold">거래처 미지급 {v ? `· ${v.name}` : ""}</p>
                    {bal && <p>지금까지 남은 미지급 <b>{won(bal.balance)}</b>{review.payStatus === "외상" && partSum > 0 && <> → 이번 외상 포함 <b className="text-primary">{won(bal.balance + partSum)}</b></>}</p>}
                    {review.statementBalance != null && <p>명세서에 찍힌 잔액 <b>{won(review.statementBalance)}</b>{bal && review.payStatus === "외상" && review.statementBalance !== bal.balance + partSum && <span className="text-amber-700 dark:text-amber-300"> · 우리 계산과 {won(Math.abs(review.statementBalance - (bal.balance + partSum)))} 차이 (거래처 화면에서 입금·기초 잔액 확인)</span>}</p>}
                    <div className="flex gap-1.5 pt-1">
                      {(["외상", "결제완료"] as const).map((st) => (
                        <Button key={st} type="button" size="sm" variant={review.payStatus === st ? "default" : "outline"} onClick={() => setReview({ ...review, payStatus: st })}>{st === "외상" ? "외상 (나중에 입금)" : "바로 결제함"}</Button>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {review.docType !== "카드명세서" && (
                <VatModeChips value={review.vatMode} onChange={(m) => setReview({ ...review, vatMode: m })} label="위에 적힌 금액에 부가세가 어떻게 들어 있어요?" />
              )}
              <p className="text-sm text-right">
                {review.vatMode === "별도" ? "부가세 더한 합계" : "항목 합계"} <b className="tabular-nums">{won(reviewSum)}</b>
                {review.total != null && (
                  <span className={reviewGap ? "text-amber-800 dark:text-amber-300" : reviewGap === 0 ? "text-emerald-800 dark:text-emerald-300" : "text-muted-foreground"}>
                    {" "}· 찍힌 합계 {won(review.total)}{reviewGap ? ` (${won(Math.abs(reviewGap))} ${reviewGap > 0 ? "많아요" : "모자라요"})` : reviewGap === 0 ? " · 같아요" : ""}
                  </span>
                )}
              </p>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={cancelReview}>버리기</Button>
            <Button onClick={saveReview} disabled={!review?.rows.length || savingReview}>{savingReview ? "저장 중…" : "표에 추가"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {yanmar && (
        <YanmarStatementDialog
          file={yanmar.file}
          statement={yanmar.statement}
          onDone={(saved) => {
            setYanmar(null);
            if (saved) { setMonth(saved.month); qc.invalidateQueries({ queryKey: ["expenses"] }); qc.invalidateQueries({ queryKey: ["part-receipts"] }); }
            readNext();
          }}
        />
      )}

      <ProofDialog rows={proofRows} onClose={() => setProofRows(null)} />
      <PayInfoDialog row={payRow} onClose={() => setPayRow(null)} />
      <ManualExpenseDialog open={manualOpen} onOpenChange={setManualOpen} onSaved={(d) => { setMonth(d.slice(0, 7)); qc.invalidateQueries({ queryKey: ["expenses"] }); }} />
    </div>
  );
}

/** 분류 아래 한 줄: 증빙과 공제. 눌러서 고친다 (매입 전표 줄은 매입에서 세므로 안 보인다) */
function ProofLine({ row, onOpen }: { row: Expense; onOpen?: () => void }) {
  if (countsInPurchase(row.category)) return null;
  const note = proofNote(row), v = proofView(row);
  const text = note?.text ?? [v.proof, deductText(row)].filter(Boolean).join(" · ");
  if (!onOpen && !text) return null;
  const cls = cn("mt-1 block text-left text-[11px] leading-snug", note?.tone === "warn" ? "font-semibold text-destructive" : note?.tone === "ask" ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground");
  return onOpen ? <button type="button" className={cn(cls, "min-h-7 underline-offset-2 hover:underline")} onClick={onOpen} title="증빙과 부가세 고치기">{text || "증빙 고르기"}</button> : <span className={cls}>{text}</span>;
}
