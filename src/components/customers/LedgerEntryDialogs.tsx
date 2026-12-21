import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Minus, Package, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { invalidateReceivables as refreshLedger, useLedgerSwitchDate, useMjWindowLines, useNearbyLedgerLines } from "@/components/receivables/receivableData";
import { useCustomerFamily } from "@/components/customers/familyData";
import { MjOverlapAlert } from "@/components/receivables/MjOverlapAlert";
import { similarLedgerLines } from "@/lib/customerLedger";
import { MINUS_QUICK, PLUS_QUICK, signedWon, slipLineAmount, slipLineQty, slipMoney, slipResultText, type SlipPreset } from "@/lib/ledgerSlip";
import { mjOverlaps } from "@/lib/mjOverlap";
import { Checkbox } from "@/components/ui/checkbox";
import { inventorySearchFilter } from "@/lib/partSearch";
import { CUSTOMER_PAYMENT_METHODS } from "@/types/workspace";
import { cn } from "@/lib/utils";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const digits = (v: string) => Number(v.replace(/[^\d]/g, "")) || 0;
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);


function MethodChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {CUSTOMER_PAYMENT_METHODS.map((m) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}
          className={cn("h-9 px-3 rounded-full border text-sm", value === m ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{m}</button>
      ))}
    </div>
  );
}

/** code가 있으면 창고 부품 — 저장할 때 그 창고 재고에서 뺀다 (빼기 줄이면 되돌린다). minus = 빼기(−) 줄 */
type SlipLine = { name: string; spec: string; qty: string; price: string; minus?: boolean; code?: string; stock?: number | null };
const emptyLine = (): SlipLine => ({ name: "", spec: "", qty: "1", price: "" });
type Branch = "장흥" | "강진";
const BRANCH_KEY = "ledger-slip.branch";
type InvHit = { id: string; part_code: string; part_name: string; quantity: number | null; sales_price: number | null; location_main: string | null };

/**
 * 거래 입력: 천년경영 매출 전표처럼 품목·규격·수량·단가를 줄마다 적는다.
 * 부품은 창고에서 찾아 넣으면 이름·단가가 채워지고 저장할 때 재고에서 빠진다 (부품 판매와 같다).
 * 그 자리에서 받은 돈은 입금으로, 나머지는 외상으로 거래 원장 잔액에 더해진다.
 * 빼기(−) 줄(반납·반품·에누리·겹친 거래 취소)은 잔액에서 빠지고, 합계가 음수면 그 자리에서 돌려준 돈을 적는다.
 */
export function LedgerSlipDialog({ open, onOpenChange, customer, preset }: {
  open: boolean; onOpenChange: (v: boolean) => void; customer: { id: string; name: string };
  /** 미리 채워 열기 (예: 겹침 검토의 「(−)로 지우기」) */
  preset?: SlipPreset | null;
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState(kstToday());
  const [lines, setLines] = useState<SlipLine[]>([emptyLine()]);
  const [memo, setMemo] = useState("");
  const [paid, setPaid] = useState("");
  const [refund, setRefund] = useState("");
  const [method, setMethod] = useState("현금");
  const [busy, setBusy] = useState(false);
  const [branch, setBranch] = useState<Branch>(() => { try { return localStorage.getItem(BRANCH_KEY) === "강진" ? "강진" : "장흥"; } catch { return "장흥"; } });
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const { data: switchDate } = useLedgerSwitchDate();
  const [dupOk, setDupOk] = useState(false);
  const [mjOk, setMjOk] = useState(false);
  const { data: nearby = [] } = useNearbyLedgerLines(customer.id, date, open);
  const { data: mjLines = [] } = useMjWindowLines(customer.id, open);
  // 미수 함께: 이 고객 거래는 가족 대표 장부에 이름표를 달고 적힌다
  const { data: fam } = useCustomerFamily(open ? customer.id : null);
  const head = fam?.head ?? null;
  useEffect(() => {
    if (!open) return;
    setDate(kstToday()); setPaid(""); setRefund(""); setMethod("현금"); setSearch(""); setDupOk(false); setMjOk(false);
    setLines(preset?.lines.length
      ? preset.lines.map((l) => ({ name: l.name, spec: l.spec ?? "", qty: String(l.qty ?? 1), price: String(l.price), minus: !!l.minus, code: l.code }))
      : [emptyLine()]);
    setMemo(preset?.memo ?? "");
    // 반납처럼 창고가 정해진 경우 (기억하는 창고는 안 바꾼다)
    if (preset?.branch) setBranch(preset.branch);
  }, [open, preset]);
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const pickBranch = (b: Branch) => { setBranch(b); try { localStorage.setItem(BRANCH_KEY, b); } catch { /* 기억 못 해도 된다 */ } };

  const { data: hits = [], isFetching } = useQuery({
    queryKey: ["ledger-slip-inventory", branch, debounced],
    enabled: open && debounced.length >= 2,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.from("inventory").select("id, part_code, part_name, quantity, sales_price, location_main")
        .eq("branch", branch).or(inventorySearchFilter(debounced)).order("part_code").limit(12);
      if (error) throw new Error(error.message);
      return (data ?? []) as InvHit[];
    },
  });
  const addPart = (h: InvHit) => {
    setLines((ls) => {
      const same = ls.findIndex((l) => l.code === h.part_code && !l.minus);
      if (same >= 0) return ls.map((l, k) => (k === same ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l));
      const line: SlipLine = { name: h.part_name || h.part_code, spec: "", qty: "1", price: String(h.sales_price ?? ""), code: h.part_code, stock: h.quantity };
      const empty = ls.findIndex((l) => !l.name.trim());
      return empty >= 0 ? ls.map((l, k) => (k === empty ? { ...line, minus: l.minus } : l)) : [...ls, line];
    });
    setSearch("");
  };
  const beforeSwitch = !!switchDate && date < switchDate;

  const filled = lines.filter((l) => l.name.trim());
  const m = slipMoney(filled, paid, refund);
  const amounts = [m.total, ...filled.map(slipLineAmount)];
  // 같은 거래를 기계 판매·수리로 이미 적었는지 (병행 기간에 두 번 잡히기 쉽다). 빼기 줄(음수)은 안 견준다
  const dupes = similarLedgerLines(nearby, amounts);
  const dupBlocked = dupes.length > 0 && !dupOk;
  // 천년경영(전환일 전)에 이미 적힌 거래를 또 넣는지
  const mjHits = mjOverlaps(mjLines, amounts, undefined, switchDate);
  const mjBlocked = mjHits.length > 0 && !mjOk;
  const set = (i: number, patch: Partial<SlipLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const quick = (name: string, minus = false) => {
    const i = lines.findIndex((l) => !l.name.trim());
    if (i >= 0) set(i, { name, minus }); else setLines((ls) => [...ls, { ...emptyLine(), name, minus }]);
  };
  const removeLine = (i: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [emptyLine()]));

  const save = async () => {
    if (!filled.length) return toast.error("품목을 한 줄 이상 적어 주세요");
    if (filled.some((l) => !(Number(l.qty) > 0))) return toast.error("수량을 확인해 주세요", { description: "빼는 줄도 수량은 1처럼 그대로 적고 앞의 「−」만 눌러요." });
    if (filled.some((l) => l.code && !Number.isInteger(Number(l.qty)))) return toast.error("부품 수량은 정수로 적어 주세요");
    if (beforeSwitch) return toast.error(`장부 전환일(${switchDate}) 전 거래는 천년경영 기간이라 넣을 수 없어요`);
    if (dupBlocked) return toast.error("원장에 같은 금액 거래가 이미 있어요", { description: "같은 거래면 넣지 마세요. 다른 거래가 맞으면 「다른 거래예요」에 표시하고 넣어 주세요." });
    if (mjBlocked) return toast.error("천년경영에 같은 금액 거래가 이미 있어요", { description: "같은 거래면 넣지 마세요. 다른 거래가 맞으면 「다른 거래예요」에 표시하고 넣어 주세요." });
    setBusy(true);
    try {
      const { error } = await db.rpc("post_ledger_slip", { p: {
        customer_id: customer.id, entry_date: date, memo, paid: m.paid, refund: m.refund, method, branch,
        lines: filled.map((l) => ({ name: l.name.trim(), spec: l.spec.trim(), qty: slipLineQty(l), unit_price: digits(l.price), part_code: l.code ?? null })),
      } });
      if (error) throw new Error(error.message);
      const out = filled.filter((l) => l.code && !l.minus).length;
      const back = filled.filter((l) => l.code && l.minus).length;
      toast.success(`${customer.name}님 거래 ${signedWon(m.total)}을 넣었어요`, {
        description: [slipResultText(m), out ? `부품 ${out}가지를 ${branch} 재고에서 뺐어요.` : "", back ? `부품 ${back}가지를 ${branch} 재고로 되돌렸어요.` : ""].filter(Boolean).join(" "),
      });
      qc.invalidateQueries({ queryKey: ["inventory"] });
      refreshLedger(qc);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const minusTotal = m.total < 0;
  const off = -m.total - m.refund;

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl lg:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle>거래 입력 · {customer.name}</DialogTitle>
          <DialogDescription>천년경영 매출 전표처럼 적어요. 받은 돈은 입금으로, 나머지는 외상으로 거래 원장 잔액에 더해져요. 빼기(−) 줄은 잔액에서 빠져요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 min-w-0">
          {head && (
            <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
              미수 함께: 이 거래는 <b>{head.name}</b>님 장부(대표)에 「{customer.name}」 이름표를 달고 적혀요.
            </p>
          )}
          <div className="space-y-1.5"><Label>거래일</Label><Input type="date" value={date} min={switchDate ?? undefined} onChange={(e) => setDate(e.target.value)} className="w-44" />
            {beforeSwitch && <p className="text-xs text-destructive">장부 전환일({switchDate}) 전 날짜예요. 그 전 거래는 천년경영에 넣어 주세요.</p>}
          </div>

          <div className="space-y-2 rounded-2xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Label className="flex items-center gap-1.5"><Package className="h-4 w-4" />부품 넣기</Label>
              <div className="ml-auto flex rounded-full border p-0.5" role="group" aria-label="창고">
                {(["장흥", "강진"] as Branch[]).map((b) => (
                  <button key={b} type="button" aria-pressed={branch === b} onClick={() => pickBranch(b)}
                    className={cn("h-7 px-3 rounded-full text-xs", branch === b ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground")}>{b}</button>
                ))}
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${branch} 재고에서 부품번호(뒷자리만도) 또는 부품명`} className="pl-9 pr-9 h-10" />
              {search && <button type="button" aria-label="검색어 지우기" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X className="h-4 w-4" /></button>}
            </div>
            {debounced.length >= 2 && (
              <div className="rounded-lg border max-h-56 overflow-y-auto divide-y">
                {hits.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground text-center">{isFetching ? "찾는 중..." : `${branch} 재고에 없어요. 아래 줄에 품목으로 직접 적어도 돼요 (재고는 안 빠져요).`}</p>
                ) : hits.map((h) => (
                  <button key={h.id} type="button" onClick={() => addPart(h)} className="w-full text-left px-3 py-2 hover:bg-muted/50 flex items-center gap-3">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm truncate"><span className="font-mono text-xs text-muted-foreground mr-1.5">{h.part_code}</span>{h.part_name}</span>
                      <span className="block text-xs text-muted-foreground truncate">위치 {h.location_main || "-"}</span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-sm font-semibold tabular-nums">{h.sales_price ? won(Number(h.sales_price)) : "가격 없음"}</span>
                      <span className={cn("block text-xs tabular-nums", Number(h.quantity ?? 0) > 0 ? "text-muted-foreground" : "text-destructive")}>재고 {h.quantity ?? 0}</span>
                    </span>
                    <Plus className="h-4 w-4 shrink-0 text-primary" />
                  </button>
                ))}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">찾아 넣은 부품은 저장할 때 {branch} 재고에서 빠지고(빼기 줄이면 재고로 돌아가고), 이 거래를 지우면 원래대로 돌아가요.</p>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {PLUS_QUICK.map((q) => <button key={q} type="button" onClick={() => quick(q)} className="h-8 px-3 rounded-full border text-xs text-muted-foreground hover:text-foreground">+ {q}</button>)}
              {MINUS_QUICK.map((q) => <button key={q} type="button" onClick={() => quick(q, true)} className="h-8 px-3 rounded-full border border-sky-500/40 text-xs text-sky-700 dark:text-sky-300 hover:bg-sky-500/10">− {q}</button>)}
            </div>
            <p className="text-[11px] text-muted-foreground">수리·부품 판매·기계 판매는 그 화면에서 저장하면 원장에 저절로 적혀요. 여기엔 그 밖의 거래만 넣어 주세요 (또 적으면 두 번 잡혀요).
              빼기(−) 줄은 잔액에서 빠져요: 손님이 돌려준 기계·부품(반납·반품), 깎아 준 돈(에누리), 천년경영에 이미 적힌 거래를 앱에서 또 적었을 때(겹친 거래 취소).</p>
            <div className="hidden sm:grid grid-cols-[2.25rem_1fr_6.5rem_4rem_7rem_6.5rem_2.25rem] gap-2 px-1 text-xs text-muted-foreground">
              <span>±</span><span>품목</span><span>규격</span><span>수량</span><span>단가</span><span className="text-right">금액</span><span />
            </div>
            {lines.map((l, i) => {
              const amt = slipLineAmount(l);
              return (
                <div key={i} className={cn("grid grid-cols-[2.25rem_1fr_auto] sm:grid-cols-[2.25rem_1fr_6.5rem_4rem_7rem_6.5rem_2.25rem] gap-2 rounded-xl border sm:border-0 p-2 sm:p-0",
                  l.minus && "border-sky-500/40 bg-sky-500/5 sm:bg-transparent")}>
                  <button type="button" onClick={() => set(i, { minus: !l.minus })} aria-pressed={!!l.minus} aria-label={l.minus ? "빼기 줄 (누르면 더하기로)" : "더하기 줄 (누르면 빼기로)"}
                    title={l.minus ? "빼기 줄: 잔액에서 빠져요" : "더하기 줄: 잔액에 더해져요"}
                    className={cn("h-9 w-9 rounded-lg border flex items-center justify-center", l.minus ? "border-sky-500 bg-sky-500 text-white" : "text-muted-foreground hover:bg-muted")}>
                    {l.minus ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </button>
                  <Input value={l.name} onChange={(e) => set(i, { name: e.target.value })} placeholder={l.minus ? "빼는 품목 (예: 중고 트랙터 반납)" : "품목 (예: 공임, 엔진오일)"} className="h-9" />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 sm:hidden" aria-label="줄 빼기" onClick={() => removeLine(i)}><Trash2 className="h-4 w-4" /></Button>
                  <div className="col-span-3 grid grid-cols-[1fr_3.5rem_1.5fr] gap-2 text-[11px] text-muted-foreground sm:hidden -mb-1"><span>규격</span><span>수량</span><span>단가</span></div>
                  <div className="col-span-3 grid grid-cols-[1fr_3.5rem_1.5fr] gap-2 sm:contents">
                    <Input value={l.spec} onChange={(e) => set(i, { spec: e.target.value })} placeholder="규격" className="h-9" />
                    <Input inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value.replace(/[^\d.]/g, "") })} placeholder="수량" className="h-9 tabular-nums" />
                    <Input inputMode="numeric" value={digits(l.price) ? digits(l.price).toLocaleString("ko-KR") : ""} onChange={(e) => set(i, { price: e.target.value })} placeholder="단가" className="h-9 tabular-nums" />
                  </div>
                  <p className={cn("col-span-3 sm:col-span-1 text-right text-sm font-semibold tabular-nums self-center", amt < 0 && "text-sky-700 dark:text-sky-300")}>{signedWon(amt)}</p>
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 hidden sm:inline-flex" aria-label="줄 빼기" onClick={() => removeLine(i)}><Trash2 className="h-4 w-4" /></Button>
                  {l.code && (
                    <p className="col-[1/-1] -mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                      <Package className="h-3 w-3" /><span className="font-mono">{l.code}</span>{l.stock != null && <>· {branch} 재고 {l.stock}개</>}
                      {l.minus
                        ? <span className="text-sky-700 dark:text-sky-300">· 반품이라 {branch} 재고로 {Number(l.qty) || 0}개 되돌려요</span>
                        : l.stock != null && Number(l.qty) > l.stock && <span className="text-destructive">· 재고보다 많아요</span>}
                      <button type="button" className="underline" onClick={() => set(i, { code: undefined, stock: undefined })}>재고와 연결 끊기</button>
                    </p>
                  )}
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="h-4 w-4" />줄 추가</Button>
          </div>

          <div className={cn("rounded-2xl p-3 space-y-3", minusTotal ? "bg-sky-500/10" : "bg-muted/50")}>
            <p className="flex items-baseline justify-between gap-2">
              <span className="text-sm text-muted-foreground">{minusTotal ? "빼는 금액" : "합계"} (부가세 포함)
                {m.plus > 0 && m.minus > 0 && <span className="block text-[11px]">더하기 {won(m.plus)} · 빼기 −{won(m.minus)}</span>}
              </span>
              <b className={cn("text-lg tabular-nums", minusTotal && "text-sky-700 dark:text-sky-300")}>{signedWon(m.total)}</b>
            </p>
            {!minusTotal ? (
              <>
                <div className="space-y-1.5">
                  <Label>그 자리에서 받은 돈</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input inputMode="numeric" value={digits(paid) ? digits(paid).toLocaleString("ko-KR") : ""} onChange={(e) => setPaid(e.target.value)} placeholder="0 (외상)" className="h-9 w-40 tabular-nums" />
                    <button type="button" onClick={() => setPaid(String(m.total))} className="h-8 px-3 rounded-full border text-xs">전액 받음</button>
                    <button type="button" onClick={() => setPaid("")} className="h-8 px-3 rounded-full border text-xs">외상</button>
                  </div>
                  {m.paid > 0 && <MethodChips value={method} onChange={setMethod} />}
                </div>
                <p className="text-sm">외상(미수금) <b className={cn("tabular-nums", m.total - m.paid > 0 && "text-rose-600 dark:text-rose-400")}>{won(m.total - m.paid)}</b></p>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label>그 자리에서 손님에게 돌려준 돈</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input inputMode="numeric" value={digits(refund) ? digits(refund).toLocaleString("ko-KR") : ""} onChange={(e) => setRefund(e.target.value)} placeholder="0 (안 돌려줌)" className="h-9 w-40 tabular-nums" />
                    <button type="button" onClick={() => setRefund(String(-m.total))} className="h-8 px-3 rounded-full border text-xs">전액 돌려줌</button>
                    <button type="button" onClick={() => setRefund("")} className="h-8 px-3 rounded-full border text-xs">안 돌려줌 (잔액에서 빼기)</button>
                  </div>
                  {m.refund > 0 && <MethodChips value={method} onChange={setMethod} />}
                </div>
                <p className="text-sm">{off > 0
                  ? <>잔액(미수금)에서 <b className="tabular-nums text-sky-700 dark:text-sky-300">{won(off)}</b> 빠져요</>
                  : <>돌려준 돈이 뺀 금액과 같아서 잔액은 그대로예요</>}
                </p>
                <p className="text-[11px] text-muted-foreground">잔액이 0보다 작아지면 손님에게 줄 돈(선수금)으로 남아 다음 거래에서 빠져요. 돌려준 돈은 원장에 「환불 지급」으로 적혀요.</p>
              </>
            )}
          </div>

          <div className="space-y-1.5"><Label>메모</Label><Textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={minusTotal ? "예: 8/10 판 중고 트랙터 반납받음" : "예: YT5113A 엔진오일 교환, 다음 달 10일에 주기로 함"} /></div>

          {dupes.length > 0 && (
            <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm">
              <p className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4" />이 고객 원장에 같은 금액이 이미 있어요</p>
              <ul className="space-y-0.5 text-xs">{dupes.map((d) => <li key={d}>· {d}</li>)}</ul>
              <p className="text-xs text-muted-foreground">같은 거래면 넣지 마세요. 두 번 잡혀서 미수금이 늘어나요.</p>
              <label className="flex items-center gap-2 text-sm cursor-pointer w-fit"><Checkbox checked={dupOk} onCheckedChange={(v) => setDupOk(!!v)} />다른 거래예요 (그래도 넣기)</label>
            </div>
          )}
          <MjOverlapAlert hits={mjHits} switchDate={switchDate} ok={mjOk} onOk={setMjOk}
            advice="같은 거래면 넣지 마세요 (천년경영 기록이 이미 원장에 있어요)." okLabel="다른 거래예요 (그래도 넣기)" />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={save} disabled={busy || !filled.length || dupBlocked || mjBlocked} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}거래 넣기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
