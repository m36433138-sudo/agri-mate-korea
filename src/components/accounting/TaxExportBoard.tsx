import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { CheckCircle2, ChevronLeft, ChevronRight, Download, Loader2, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented, ShowMore } from "@/components/page/PageParts";
import { Note, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { kstToday } from "@/components/used/usedData";
import { useUserRole } from "@/hooks/useUserRole";
import {
  ACCOUNT_DEFAULTS, ACCOUNT_GROUPS, accountProblem, accountSheetRows, buildVouchers, exportRange, generalSheetRows, guideSheetRows,
  isUnsureAccount, journalSheetRows, normalizeExport, periodLabel, resolveAccounts, summarizeVouchers, totalsSheetRows, vatSheetRows, withoutMjBook,
  type AccountDef, type AccountMap, type AccountOverride, type ClosingStock, type ExportPeriod, type Voucher, type VoucherSource,
} from "@/lib/douzoneExport";
import {
  BANK_ACCOUNT_DEFAULTS, BANK_FLAG_HINT, bankAccountSheetRows, bankGuideRows, bankVouchers, isBankVoucher, joinVouchers, normalizeFlow, splitAdvanceReceipts, withBankAccounts,
} from "@/lib/bankVouchers";
import { callRpc } from "@/lib/callRpc";
import { ledgerTotals, type StockStatus } from "@/lib/stockLedger";
import { fetchInventoryLedger } from "./stockLedgerData";
import { cn } from "@/lib/utils";
import { useCloseState } from "./closeData";

const won = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}원`;
const MAP_KEY = ["accounting-account-map"] as const;
const PERIODS: ExportPeriod[] = ["h1", "h2", "year", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

type Filter = "all" | "check" | "sales" | "money" | "buy" | "spend" | "bank";
const FILTERS: { value: Filter; label: string; has: (v: Voucher) => boolean }[] = [
  { value: "all", label: "전체", has: () => true },
  { value: "check", label: "확인할 것", has: (v) => v.flags.length > 0 },
  { value: "sales", label: "매출", has: (v) => v.source === "매출" || v.source === "매출 취소" },
  { value: "money", label: "입금·할인·대물", has: (v) => (["입금", "할인", "대물", "환불"] as VoucherSource[]).includes(v.source) },
  { value: "buy", label: "매입·출금", has: (v) => (["매입", "매입 반품", "출금"] as VoucherSource[]).includes(v.source) },
  { value: "spend", label: "지출", has: (v) => v.source === "지출" },
  { value: "bank", label: "통장", has: isBankVoucher },
];

const SOURCE_TONE: Partial<Record<VoucherSource, string>> = {
  매출: "bg-sky-500/15 text-sky-700 dark:text-sky-300", "매출 취소": "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  입금: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", 매입: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "매입 반품": "bg-rose-500/15 text-rose-700 dark:text-rose-300", 지출: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

/**
 * 세무·마감 「세무사 자료」: 기간의 매출·입금·매입·출금·지출을 더존 전표로 바꿔 엑셀로 낸다.
 * 매입매출(부가세 신고용) / 일반전표 / 분개장(전체) / 계정별 합계 / 계정 대응 / 안내(결산 참고 포함).
 * 계정과목은 더존 기본 계정이 기본값이고 관리자가 세무사 계정에 맞춰 바꾼다.
 */
export function TaxExportBoard() {
  const today = kstToday();
  const { isAdmin } = useUserRole();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [period, setPeriod] = useState<ExportPeriod>(Number(today.slice(5, 7)));
  const [includeMj, setIncludeMj] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(50);
  const [editing, setEditing] = useState<AccountDef | null>(null);
  const [busy, setBusy] = useState(false);
  const [from, to] = exportRange(year, period);
  const close = useCloseState();

  const overrides = useQuery({
    queryKey: MAP_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("accounting_account_map").select("key, code, name");
      if (error) throw new Error(error.message);
      return (data ?? []) as AccountOverride[];
    },
  });
  const raw = useQuery({
    queryKey: ["accounting-export", from, to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("accounting_export", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return normalizeExport(data);
    },
  });

  // 통장·자금에서 정리한 월급·세금·대출·어음·이체·계약금 (못 읽어도 나머지 자료는 그대로 낸다)
  const flow = useQuery({ queryKey: ["accounting-export", "bank", from, to], retry: false, queryFn: async () => normalizeFlow(await callRpc("bank_flow_export", { p_from: from, p_to: to })) });

  const accounts = useMemo(() => withBankAccounts(resolveAccounts(overrides.data), overrides.data), [overrides.data]);
  const switchDate = raw.data?.switch_date ?? "";
  const hasMj = !!switchDate && from < switchDate;
  const data = useMemo(() => (raw.data ? (hasMj && !includeMj ? withoutMjBook(raw.data) : raw.data) : null), [raw.data, hasMj, includeMj]);
  const vouchers = useMemo(() => {
    if (!data) return [];
    const split = splitAdvanceReceipts(data);
    return joinVouchers(buildVouchers(split.data, accounts), bankVouchers(flow.data ?? null, split.used, accounts));
  }, [data, accounts, flow.data]);
  const sum = useMemo(() => summarizeVouchers(vouchers), [vouchers]);
  const f = FILTERS.find((x) => x.value === filter) ?? FILTERS[0];
  const shown = useMemo(() => vouchers.filter(f.has), [vouchers, f]);
  const closedThrough = close.data?.closed_through ?? null;
  const closed = !!closedThrough && closedThrough >= to;

  const exportXlsx = async () => {
    if (!data) return;
    setBusy(true);
    try {
      let stock: ClosingStock = null;
      const [st, led] = await Promise.all([
        supabase.rpc("inventory_moves_status"),
        fetchInventoryLedger(from, to).catch(() => null),
      ]);
      if (!st.error && led) {
        const t = ledgerTotals(led);
        stock = { started_on: (st.data as unknown as StockStatus)?.started_on ?? null, open_amt: t.open_amt, in_amt: t.in_amt, out_amt: t.out_amt, close_amt: t.close_amt, noCost: t.noCost };
      }
      const wb = XLSX.utils.book_new();
      const add = (rows: Record<string, string | number>[], name: string, widths?: number[]) => {
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 안내: "이 기간에 해당하는 전표가 없어요" }]);
        if (widths) ws["!cols"] = widths.map((wch) => ({ wch }));
        XLSX.utils.book_append_sheet(wb, ws, name);
      };
      add([...guideSheetRows({ from, to, switchDate, includeMj, closedThrough, summary: sum, stock, machines: data.stock_machines, madeAt: new Date().toLocaleString("ko-KR") }), ...bankGuideRows(flow.data ?? null, vouchers)], "안내", [24, 90]);
      add(vatSheetRows(vouchers), "매입매출", [11, 5, 6, 9, 16, 13, 36, 12, 10, 12, 26, 26, 12, 18]);
      add(generalSheetRows(vouchers), "일반전표", [4, 4, 5, 5, 8, 14, 9, 16, 40, 12, 12, 12, 13, 14]);
      add(journalSheetRows(vouchers), "분개장", [4, 4, 5, 5, 8, 14, 9, 16, 40, 12, 12, 9, 12, 13, 14]);
      add(totalsSheetRows(vouchers), "계정별 합계", [9, 16, 14, 14, 14]);
      add([...accountSheetRows(accounts), ...bankAccountSheetRows(accounts)], "계정 대응", [6, 36, 9, 14, 16, 6]);
      XLSX.writeFile(wb, `세무사자료_더존_${from}_${to}.xlsx`);
    } catch (e) {
      toast.error(`엑셀을 만들지 못했어요: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center h-11 rounded-xl border bg-card">
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="지난해" onClick={() => setYear((y) => y - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-1 font-bold tabular-nums">{year}년</span>
          <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="다음 해" onClick={() => setYear((y) => y + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <Button className="h-11 rounded-xl gap-1.5 ml-auto" onClick={exportXlsx} disabled={busy || raw.isLoading || flow.isLoading || !!raw.error}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}더존용 엑셀
        </Button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
        {PERIODS.map((p) => (
          <button key={String(p)} type="button" aria-pressed={period === p} onClick={() => { setPeriod(p); setLimit(50); }}
            className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", period === p ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
            {periodLabel(p)}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">{from} ~ {to}</p>
      {close.data && (closed
        ? <Note>이 기간은 {closedThrough}까지 마감돼 있어서 숫자가 바뀌지 않아요.</Note>
        : <Warn>아직 마감 전이라 나중에 숫자가 바뀔 수 있어요. 세무사에게 넘기기 전에 「월마감」에서 마감해 두면 좋아요.</Warn>)}
      {hasMj && (
        <div className="space-y-1.5">
          <Segmented<"in" | "out"> label="천년경영 기간" value={includeMj ? "in" : "out"} onChange={(v) => setIncludeMj(v === "in")}
            options={[{ value: "in", label: "천년경영 매출·입금 넣기" }, { value: "out", label: "빼기" }]} />
          <Note>{switchDate} 전 매출·입금은 천년경영(신천년) 원장에서 와요. 세무사가 천년경영 자료를 따로 받는다면 「빼기」로 겹치지 않게 해 주세요. 매입·지출은 CSGM 것만 있어요.</Note>
        </div>
      )}

      {raw.error ? <p className="text-sm text-destructive">자료를 불러오지 못했어요: {(raw.error as Error).message}</p>
        : raw.isLoading || !data ? <Skeleton className="h-64 rounded-3xl" /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Tile label="매출 (부가세 포함)" value={won(sum.sales)} sub={`부가세 ${won(sum.salesVat)}${sum.mjSales ? ` · 천년경영 ${won(sum.mjSales)}` : ""}`} />
            <Tile label="입금" value={won(sum.received)} sub={`할인 ${won(sum.discounts)} · 대물 ${won(sum.tradeIns)}`} />
            <Tile label="매입 (반품 뺌)" value={won(sum.purchases)} sub={`부가세 ${won(sum.purchaseVat)} · 출금 ${won(sum.vendorPaid)}`} />
            <Tile label="지출 (매입 전표 밖)" value={won(sum.expenses)} sub={`부가세 ${won(sum.expenseVat)}`} />
          </div>

          <Section title="확인">
            {sum.unbalanced === 0 && sum.debit === sum.credit
              ? <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />전표 {sum.vouchers.toLocaleString("ko-KR")}건, 차변 합과 대변 합이 맞아요 ({won(sum.debit)})</p>
              : <Warn>차변·대변이 안 맞는 전표가 {sum.unbalanced}건 있어요. 관리자에게 알려 주세요.</Warn>}
            <Note>매입매출 {sum.vatVouchers.toLocaleString("ko-KR")}건(부가세 신고용), 일반전표 {sum.generalVouchers.toLocaleString("ko-KR")}건(입금·할인·대물·환불·출금·부가세 없는 지출·통장에서 정리한 돈). 분개장 시트는 둘을 합친 확인용이에요.</Note>
            {sum.flags.map((x) => <Warn key={x.label}>{x.label} {x.n.toLocaleString("ko-KR")}건 — {FLAG_HINT[x.label] ?? BANK_FLAG_HINT[x.label] ?? "엑셀 「확인」 칸을 보고 세무사와 맞춰 주세요."}</Warn>)}
            {flow.error && <Warn>통장 자료를 못 불러와서 카드대금·월급·세금·대출·이체·계약금 전표가 빠져 있어요: {(flow.error as Error).message}</Warn>}
            {!!flow.data?.payroll_hidden && <Warn>월급 전표 {flow.data.payroll_hidden.toLocaleString("ko-KR")}건은 한 사람 금액이 드러나서 뺐어요. 세무사에게 보낼 엑셀은 급여를 보는 사람이 내려받아 주세요.</Warn>}
            {!!flow.data?.pending && <Warn>아직 정리하지 않은 통장 거래가 {flow.data.pending.toLocaleString("ko-KR")}건 있어요. 전표에 안 들어가니 통장·자금에서 먼저 정리해 주세요.</Warn>}
            {!!flow.data && flow.data.loans_by_hand + flow.data.bills_by_hand > 0 && <Warn>통장과 잇지 않고 손으로 적은 대출 기록 {flow.data.loans_by_hand}건, 어음 결제 {flow.data.bills_by_hand}건은 전표가 없어요. 통장·자금에서 그 돈을 정리하면 이어져요.</Warn>}
            <Note>세금계산서·카드·현금영수증을 실제로 끊었는지는 CSGM에 없어서 매출은 과세 11 / 영세 12 / 면세 13으로만 나눠요. 세무사가 증빙에 맞게 유형을 고쳐요.</Note>
          </Section>

          <Section title="전표 미리보기">
            <div className="flex gap-1.5 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
              {FILTERS.map((x) => (
                <button key={x.value} type="button" aria-pressed={filter === x.value} onClick={() => { setFilter(x.value); setLimit(50); }}
                  className={cn("shrink-0 h-9 px-3 rounded-full border text-sm", filter === x.value ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                  {x.label} {vouchers.filter(x.has).length.toLocaleString("ko-KR")}
                </button>
              ))}
            </div>
            {shown.length === 0 ? <p className="text-sm text-muted-foreground py-6 text-center">이 기간에 해당하는 전표가 없어요</p> : (
              <ul className="divide-y">
                {shown.slice(0, limit).map((v) => <VoucherRow key={`${v.date}-${v.no}`} v={v} />)}
              </ul>
            )}
            <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + 50)} />
          </Section>

          <AccountSection accounts={accounts} isAdmin={isAdmin} onEdit={setEditing} />
        </>
      )}
      <AccountEditDialog def={editing} accounts={accounts} onClose={() => setEditing(null)} />
    </div>
  );
}

const FLAG_HINT: Record<string, string> = {
  "고객 없음": "고객이 안 정해진 매출·입금이에요. 거래처명 없이 나가요.",
  "받은 방법 확인": "받은 방법이 「기타」이거나 없어서 「기타 입금」 계정으로 잡았어요.",
  "돌려준 방법 확인": "환불한 방법을 몰라 「기타」 계정으로 잡았어요.",
  "계산서 표시 안 됨": "매입관리에서 「계산서 받음」이 안 눌린 매입이에요. 받았다면 표시해 주세요.",
  "부가세 안 적힘": "매입 전표에 부가세 칸이 비어 있어요.",
  "결제 방법 확인": "매입 결제 방법이 「기타」라서 「기타 지급」 계정으로 잡았어요.",
  "낸 방법 확인": "낸 방법이 「기타」라서 「기타 지급」 계정으로 잡았어요.",
  "결제 방법 없음": "지출에 결제 방법이 안 적혀 있어요. 지출 관리에서 적어 주세요.",
};

function VoucherRow({ v }: { v: Voucher }) {
  return (
    <li className="py-2.5 space-y-1 min-w-0">
      <div className="flex items-center gap-1.5 min-w-0 text-sm">
        <span className="tabular-nums text-muted-foreground shrink-0">{Number(v.date.slice(5, 7))}.{Number(v.date.slice(8, 10))} #{v.no}</span>
        <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", SOURCE_TONE[v.source] ?? "bg-muted text-muted-foreground")}>{v.source}</span>
        {v.vat && <span className="shrink-0 text-[11px] text-muted-foreground">{v.vat.code} {v.vat.name}</span>}
        <span className="font-semibold truncate">{v.partner}</span>
        {v.book === "mj" && <span className="shrink-0 text-[11px] text-muted-foreground">천년경영</span>}
      </div>
      {v.memo && <p className="text-xs text-muted-foreground line-clamp-1">{v.memo}</p>}
      <div className="grid gap-0.5 sm:max-w-md">
        {v.lines.map((l, i) => (
          <div key={i} className="flex items-baseline gap-2 text-xs tabular-nums">
            <span className={cn("w-7 shrink-0 font-semibold", l.side === "차변" ? "text-sky-700 dark:text-sky-300" : "text-violet-700 dark:text-violet-300")}>{l.side === "차변" ? "차" : "대"}</span>
            <span className="shrink-0 text-muted-foreground">{l.code}</span>
            <span className="truncate">{l.account}</span>
            <span className="ml-auto shrink-0 font-medium">{won(l.amount)}</span>
          </div>
        ))}
      </div>
      {v.flags.length > 0 && <p className="text-[11px] text-amber-700 dark:text-amber-300">{v.flags.join(" · ")}</p>}
    </li>
  );
}

function AccountSection({ accounts, isAdmin, onEdit }: { accounts: AccountMap; isAdmin: boolean; onEdit: (d: AccountDef) => void }) {
  const defs = [...ACCOUNT_DEFAULTS, ...BANK_ACCOUNT_DEFAULTS];
  const changed = defs.filter((d) => accounts[d.key]?.custom).length;
  return (
    <Section title="계정과목" action={changed ? <span className="text-xs text-muted-foreground">바꾼 것 {changed}개</span> : undefined}>
      <Note>더존 기본 계정이에요. 세무사가 쓰는 코드와 다르면 {isAdmin ? "눌러서 바꿔 주세요" : "관리자에게 바꿔 달라고 해 주세요"}. 바꾼 코드는 엑셀 「계정 대응」 시트에도 나와요.</Note>
      <div className="space-y-3">
        {[...ACCOUNT_GROUPS, "통장"].map((g) => (
          <div key={g}>
            <p className="text-xs font-semibold text-muted-foreground mb-1">{g}</p>
            <ul className="divide-y rounded-2xl border">
              {(g === "통장" ? BANK_ACCOUNT_DEFAULTS : ACCOUNT_DEFAULTS.filter((d) => d.group === g)).map((d) => {
                const a = accounts[d.key];
                const body = (
                  <>
                    <span className="min-w-0 flex-1 text-sm truncate">{d.label}</span>
                    <span className="shrink-0 text-sm tabular-nums"><span className="text-muted-foreground">{a.code}</span> {a.name}</span>
                    {isUnsureAccount(d.key, a.custom) && <span className="shrink-0 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 text-[11px] font-semibold">세무사 확인 전</span>}
                    {a.custom && <span className="shrink-0 rounded-md bg-primary/10 text-primary px-1.5 text-[11px] font-semibold">바꿈</span>}
                    {isAdmin && <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  </>
                );
                return (
                  <li key={d.key}>
                    {isAdmin
                      ? <button type="button" onClick={() => onEdit(d)} className="w-full flex items-center gap-2 px-3 min-h-11 py-2 text-left hover:bg-muted/50">{body}</button>
                      : <div className="flex items-center gap-2 px-3 min-h-11 py-2">{body}</div>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

function AccountEditDialog({ def, accounts, onClose }: { def: AccountDef | null; accounts: AccountMap; onClose: () => void }) {
  const qc = useQueryClient();
  const cur = def ? accounts[def.key] : null;
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  useEffect(() => {
    if (!def) return;
    setCode(accounts[def.key]?.code ?? def.code);
    setName(accounts[def.key]?.name ?? def.name);
    // 창을 열 때 한 번만 채운다 (입력 중에 계정 목록이 다시 와도 덮지 않게)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def]);
  const problem = def ? accountProblem(code, name) : null;

  const save = useMutation({
    mutationFn: async (reset: boolean) => {
      if (!def) return;
      const { error } = reset
        ? await supabase.from("accounting_account_map").delete().eq("key", def.key)
        : await supabase.from("accounting_account_map").upsert({ key: def.key, code: code.trim(), name: name.trim() }, { onConflict: "key" });
      if (error) throw new Error(error.message);
    },
    onSuccess: (_d, reset) => {
      qc.invalidateQueries({ queryKey: MAP_KEY });
      toast.success(reset ? "더존 기본 계정으로 되돌렸어요" : "계정과목을 바꿨어요");
      onClose();
    },
    onError: (e) => toast.error(`저장하지 못했어요: ${(e as Error).message}`),
  });

  return (
    <Dialog open={!!def} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>계정과목 바꾸기</DialogTitle>
          <DialogDescription>{def?.label} · 더존 기본 {def?.code} {def?.name}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[6rem_1fr] gap-2">
          <div className="space-y-1">
            <Label htmlFor="acc-code">계정코드</Label>
            <Input id="acc-code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="acc-name">계정과목</Label>
            <Input id="acc-name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        {problem && <p className="text-xs text-destructive">{problem}</p>}
        <DialogFooter className="gap-2 sm:gap-2">
          {cur?.custom && <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(true)}>더존 기본으로</Button>}
          <Button disabled={!!problem || save.isPending} onClick={() => save.mutate(false)}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
