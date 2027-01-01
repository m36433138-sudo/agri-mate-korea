import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Chart } from "@/lib/chart";
import { findDups, GUBUN, GUBUNS, type DupBy, type Gubun, type SCol, type SheetVoucher } from "@/lib/entrySheet";
import { MANUAL_STATUS, type PartnerCard } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { ENTRY_KEYS, templateOf, type EntryForm, type Template } from "@/lib/voucherEntry";
import { Kbd } from "../frame/shortcuts";
import { gubunTone } from "./SheetCells";
import { num } from "./VoucherParts";

/** 한 달 표에서만 다른 키. 나머지는 ENTRY_KEYS 와 같다 */
const SHEET_KEYS: { keys: string; does: string }[] = [
  { keys: "Enter, Tab", does: "다음 칸. 금액 칸에서 차변과 대변이 맞으면 저장하고 다음 전표의 일 칸으로" },
  { keys: "구분 칸에서 1~6", does: "1 출금, 2 입금, 3 차변, 4 대변, 5 결차, 6 결대. 누르면 바로 계정 칸으로 가요" },
  { keys: "일 칸에서 Enter", does: "비워 두면 윗 전표의 날을 물려받아요" },
  { keys: "F2", does: "계정이나 거래처 칸에서 목록 열기" },
  { keys: "금액 칸에서 +", does: "000 을 붙여요" },
  { keys: "Alt+1, 2, 3", does: "아래에 뜬 거래처의 지난 분개로 채우기" },
  { keys: "Esc", does: "고치던 전표를 저장된 대로 되돌리기" },
];
export function KeysDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rest = ENTRY_KEYS.filter((k) => !/^(Enter|금액 뒤|구분 칸)/.test(k.keys));
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="text-left"><DialogTitle>단축키</DialogTitle><DialogDescription>마우스 없이 전표를 이어서 적을 수 있어요.</DialogDescription></DialogHeader>
        <ul className="divide-y text-sm">{[...SHEET_KEYS, ...rest].map((k) => <li key={k.keys} className="flex items-start gap-3 py-2"><span className="w-40 shrink-0"><Kbd>{k.keys}</Kbd></span><span className="min-w-0">{k.does}</span></li>)}</ul>
      </DialogContent>
    </Dialog>
  );
}

/** 중복전표 찾기: 일자·계정·거래처·금액 가운데 고른 것이 모두 같은 줄을 묶어 보인다. 지우지는 않는다 */
export function DupDialog({ open, onClose, list, chart, onGo }: { open: boolean; onClose: () => void; list: SheetVoucher[]; chart: Chart; onGo: (key: string) => void }) {
  const [by, setBy] = useState<DupBy>({ day: true, code: true, partner: false, amount: true });
  const groups = useMemo(() => (open ? findDups(list, by, chart) : []), [open, list, by, chart]);
  const box = (k: keyof DupBy, label: string) => <label className="flex min-h-9 items-center gap-1.5 text-sm"><Checkbox checked={by[k]} onCheckedChange={(v) => setBy((b) => ({ ...b, [k]: v === true }))} />{label}</label>;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="text-left"><DialogTitle>중복전표 찾기</DialogTitle><DialogDescription>이 달에 손으로 적은 전표 가운데, 고른 항목이 모두 같은 줄을 찾아요. 두 번 적은 것인지는 눌러서 직접 봐 주세요.</DialogDescription></DialogHeader>
        <div className="flex flex-wrap gap-x-5">{box("day", "일자")}{box("code", "계정")}{box("partner", "거래처")}{box("amount", "금액")}</div>
        {!by.day && !by.code && !by.partner && !by.amount ? <p className="text-sm text-muted-foreground">견줄 항목을 하나 이상 골라 주세요.</p>
          : !groups.length ? <p className="text-sm text-muted-foreground">같은 줄이 없어요.</p>
          : <ul className="space-y-2">{groups.map((g) => (
            <li key={g.label} className="rounded-xl border p-2.5 text-sm"><p className="font-medium">{g.label}</p>
              <ul className="mt-1 space-y-0.5">{g.items.map((it, i) => <li key={i}><button type="button" className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted" onClick={() => onGo(it.key)}>
                <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{it.day}일 {it.no ?? "새"}번</span><span className={cn("w-12 shrink-0 font-semibold", gubunTone(it.row.g))}>{GUBUN[it.row.g].name}</span>
                <span className="min-w-0 flex-1 truncate">{it.row.code} {chart.byCode.get(it.row.code)?.name} {it.row.partner && `· ${it.row.partner}`} {it.row.memo && `· ${it.row.memo}`}</span><span className="tabular-nums">{num(it.row.amount)}</span></button></li>)}</ul></li>))}</ul>}
      </DialogContent>
    </Dialog>
  );
}

/** 전표 복사·이동: 날짜 하나를 받는다 */
export function DateDialog({ open, act, n, first, busy, onClose, onDone }: { open: boolean; act: "move" | "copy"; n: number; first: string; busy: boolean; onClose: () => void; onDone: (d: string) => void }) {
  const [d, setD] = useState(first);
  useEffect(() => { if (open) setD(first); }, [open, first]);
  const word = act === "move" ? "이동" : "복사";
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="text-left"><DialogTitle>전표 {word}</DialogTitle><DialogDescription>{act === "move" ? `고른 ${n}장의 날짜를 바꿔요. 승인된 전표와 마감한 날짜의 전표는 건너뛰어요.` : `고른 ${n}장을 이 날짜에 「쓰는 중」으로 베껴요.`}</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (d && !busy) onDone(d); }}>
          <label className="block space-y-1 text-sm">{word}할 날짜<Input autoFocus type="date" value={d} max="2999-12-31" onChange={(e) => setD(e.target.value)} className="h-11 rounded-xl tabular-nums" /></label>
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" onClick={onClose}>취소</Button><Button type="submit" className="h-11 flex-1 rounded-xl" disabled={!d || busy}>{busy ? "하는 중..." : word}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 지금 적은 전표를 자주 쓰는 틀로 (이 기기에만) */
export function TemplateDialog({ open, form, problem, onClose, onSave }: { open: boolean; form: EntryForm; problem: (name: string) => string | null; onClose: () => void; onSave: (t: Template) => void }) {
  const [name, setName] = useState(""), [amounts, setAmounts] = useState(false);
  useEffect(() => { if (open) { setName(form.memo.slice(0, 30)); setAmounts(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = problem(name);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-left"><DialogTitle>자주 쓰는 틀로 두기</DialogTitle><DialogDescription>달마다 되풀이하는 전표를 이 기기에 두고 꺼내 써요. 다른 기기에서는 보이지 않아요. 출금과 입금 줄은 틀에 들어가지 않아요.</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!bad) onSave(templateOf(name, form, amounts)); }}>
          <label className="block space-y-1 text-sm">틀 이름<Input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="예: 월말 전기요금" className="h-11 rounded-xl" /></label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><Checkbox checked={amounts} onCheckedChange={(v) => setAmounts(v === true)} />금액도 같이 두기 (달마다 같은 금액일 때)</label>
          {bad && name.trim() && <p className="text-xs text-rose-700 dark:text-rose-300">{bad}</p>}
          <div className="flex gap-2"><Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" onClick={onClose}>취소</Button><Button type="submit" className="h-11 flex-1 rounded-xl" disabled={!!bad}>두기</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COL_HELP: Record<SCol, { title: string; say: string[] }> = {
  day: { title: "일", say: ["거래한 날을 숫자로 적어요.", "비워 두고 Enter 를 치면 윗 전표의 날을 물려받아요."] },
  g: { title: "구분", say: ["숫자를 누르면 바로 다음 칸으로 가요."] },
  code: { title: "계정과목", say: ["번호나 이름 두 글자를 치면 목록이 떠요.", "F2 로 목록을 열고 ↑↓ 로 골라 Enter."] },
  partner: { title: "거래처", say: ["이름을 치면 고객과 업체가 떠요. ↓ 로 골라 Enter.", "목록에 없는 곳은 친 글 그대로 Enter 를 쳐도 돼요.", "외상 계정은 거래처를 적어야 거래처원장에 나와요."] },
  memo: { title: "적요", say: ["무슨 돈인지 짧게 적어요. 비워도 돼요."] },
  amount: { title: "금액", say: ["「+」를 누르면 000 이 붙어요 (1200+ 는 1,200,000).", "대체 전표의 빈 금액 칸에서 Enter 나 F8 은 차액을 채워요.", "차변과 대변이 맞으면 저장하고 다음 전표로 가요."] },
};
/** 오른쪽 가이드 칸 (1280px 부터): 지금 칸에 무엇을 넣는지, 구분 번호, 거래처의 잔액과 최근 거래, 지금 전표의 상태 */
export function SheetGuide({ col, g, chart, card, partner, voucher, lastDay }: { col: SCol | null; g: Gubun | null; chart: Chart | undefined; card: PartnerCard | null; partner: string; voucher: SheetVoucher | null; lastDay: number }) {
  const help = col ? COL_HELP[col] : null;
  return (
    <aside aria-label="가이드" className="sticky top-2 hidden w-60 shrink-0 space-y-3 rounded-xl border bg-card p-3 text-[13px] xl:block">
      <section><h3 className="mb-1 text-xs font-semibold text-muted-foreground">{help ? `지금 칸: ${help.title}` : "가이드"}</h3>
        {help ? <ul className="space-y-1">{help.say.map((s) => <li key={s}>{s}</li>)}{col === "day" && <li className="text-muted-foreground">이 달은 1일부터 {lastDay}일까지예요.</li>}</ul> : <p className="text-muted-foreground">칸에 서면 그 칸에 넣는 것을 알려 드려요.</p>}</section>
      <section><h3 className="mb-1 text-xs font-semibold text-muted-foreground">구분</h3>
        <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5">{GUBUNS.map((n) => <li key={n} className={cn("rounded px-1", g === n && "bg-primary/10 font-semibold")} title={GUBUN[n].say}><span className="tabular-nums">{n}</span> <span className={gubunTone(n)}>{GUBUN[n].name}</span></li>)}</ul>
        <p className="mt-1 text-xs text-muted-foreground">출금과 입금은 현금 줄이 저절로 생겨요. 결차와 결대는 결산 전표예요.</p></section>
      {partner.length >= 2 && <section><h3 className="mb-1 text-xs font-semibold text-muted-foreground">거래처: {partner}</h3>
        {!card ? <p className="text-muted-foreground">장부에 적힌 것이 없거나 아직 읽는 중이에요.</p> : <>
          {card.bizno && <p>사업자번호 <span className="tabular-nums">{card.bizno}</span></p>}
          {card.balances.length > 0 && chart && <ul className="mt-1 space-y-0.5">{card.balances.slice(0, 5).map((b) => <li key={b.k} className="flex justify-between gap-2"><span className="truncate">{chart.accountOf(b.k).name} 잔액</span><span className="tabular-nums">{b.bal < 0 ? "−" : ""}{num(Math.abs(b.bal))}</span></li>)}</ul>}
          {card.recent.length > 0 && <><p className="mt-2 text-xs text-muted-foreground">최근 거래</p><ul className="space-y-0.5">{card.recent.slice(0, 5).map((r) => <li key={r.id} className="flex justify-between gap-2"><span className="truncate"><span className="tabular-nums text-muted-foreground">{Number(r.d.slice(5, 7))}.{r.d.slice(8, 10)}</span> {r.memo || r.source}</span><span className="tabular-nums">{num(r.total)}</span></li>)}</ul></>}
          {!card.balances.length && !card.recent.length && <p className="text-muted-foreground">이 이름으로 적힌 전표가 아직 없어요.</p>}
        </>}</section>}
      {voucher && voucher.status !== "new" && <section><h3 className="mb-1 text-xs font-semibold text-muted-foreground">지금 전표</h3>
        <p>{MANUAL_STATUS[voucher.status]}{voucher.created_by_name ? ` · ${voucher.created_by_name}` : ""}{voucher.branch ? ` · ${voucher.branch}` : ""}</p>
        {voucher.status === "rejected" && <p className="text-rose-700 dark:text-rose-300">돌려보낸 까닭: {voucher.reason || "적지 않음"}</p>}
        {voucher.status === "draft" && <p className="text-muted-foreground">승인을 올려야 장부에 들어가요 (Ctrl+Enter).</p>}
        {voucher.status === "waiting" && <p className="text-muted-foreground">관리자가 승인하면 장부에 들어가요.</p>}</section>}
    </aside>
  );
}
