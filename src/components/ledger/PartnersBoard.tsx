import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Note, Warn } from "@/components/accounting/AccParts";
import { Segmented, SearchField } from "@/components/page/PageParts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { biznoText, partnerProblem, PARTNER_TABS, type PartnerTab } from "@/lib/closing";
import { PARTNER_KIND, type Partner } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { BookShell, BookTable, GuidePanel, GuideSection, Money, bookExcel, bookSheet, printBook, useBookPick, useChart, useRowSelect, type BookCol } from "./frame";
import { usePartnerCard, usePartnerList, usePartnerSave, usePartnerSync } from "./statements/closeData";

const NEW = -1;
type Form = { code: string; name: string; bizno: string; memo: string; active: boolean };
const formOf = (p: Partner | null): Form => ({ code: p ? String(p.code) : "", name: p?.name ?? "", bizno: biznoText(p?.bizno), memo: p?.memo ?? "", active: p?.is_active ?? true });

/**
 * 거래처 코드 (거래처등록): 고객·업체·통장·카드에 장부에서 쓰는 번호를 붙인다. 일반 101~97999, 금융 98000~99599, 카드 99600~99999.
 * 이름과 사업자번호는 고객·업체·통장 화면의 것을 그대로 쓰고, 여기서는 코드·사용 여부·메모와 「기타」 거래처만 고친다. 주민등록번호는 넣지 않는다
 */
export function PartnersBoard() {
  const pick = useBookPick(), wide = useWide(), { chart } = useChart(), [params, setParams] = useSearchParams();
  const tab = (PARTNER_TABS.find((t) => t.value === params.get("pk")) ?? PARTNER_TABS[0]).value as PartnerTab, range = PARTNER_TABS.find((t) => t.value === tab)!.range;
  const [q, setQ] = useState(""), [limit, setLimit] = useState(200), [at, setAt] = useState<number | null>(null);
  const setTab = (v: PartnerTab) => { setAt(null); setLimit(200); setParams((p) => { const n = new URLSearchParams(p); if (v === "general") n.delete("pk"); else n.set("pk", v); return n; }, { replace: true }); };
  const list = usePartnerList({ ...(q.trim() ? { q: q.trim() } : {}), range, limit }), sync = usePartnerSync();
  const rows = list.data?.rows, canWrite = !!list.data?.can_write, cur = at === NEW ? null : rows?.find((r) => r.code === at) ?? null;
  const cols: BookCol<Partner>[] = useMemo(() => [
    { key: "code", head: "Code", width: "5rem", align: "center", value: (r) => String(r.code).padStart(5, "0"), className: "tabular-nums" },
    { key: "name", head: "거래처명", grow: true, value: (r) => r.name },
    { key: "bizno", head: "사업자등록번호", width: "9rem", value: (r) => biznoText(r.bizno), card: "sub", className: "tabular-nums" },
    { key: "kind", head: "구분", width: "5rem", value: (r) => PARTNER_KIND[r.kind], card: "sub" },
    { key: "use", head: "사용", width: "4rem", align: "center", value: (r) => (r.is_active ? "사용" : "안 씀"), card: "sub", cell: (r) => <span className={cn(!r.is_active && "text-muted-foreground")}>{r.is_active ? "사용" : "안 씀"}</span> },
  ], []);
  const table = { cols, rows: rows ?? [] }, top = { title: `거래처 코드 (${PARTNER_TABS.find((t) => t.value === tab)!.label})`, company: "", period: "" };
  const run = async () => { try { const r = await sync.mutateAsync({}); toast.success(r.added ? `${r.added}곳에 코드를 붙였어요.` : "코드가 없는 거래처가 없어요."); } catch (e) { toast.error((e as Error).message); } };
  const detail = at !== null && (at === NEW || !!cur) && <Detail key={at} partner={cur} tab={tab} canWrite={canWrite} company={pick.company && pick.company !== "none" ? pick.company : ""} nameOf={(k) => { const a = chart?.accountOf(k); return a ? `${a.code} ${a.name}` : k; }} onDone={(code) => setAt(code)} onClose={() => setAt(null)} />;
  const sel = useRowSelect(rows, (r) => String(r.code)), save = usePartnerSave();
  const setUse = async (on: boolean) => {
    let n = 0;
    try { for (const r of sel.picked) { if (r.is_active !== on) { await save.mutateAsync({ p: { code: r.code, is_active: on } }); n += 1; } } toast.success(`${n}곳을 ${on ? "사용" : "안 씀"}으로 바꿨어요.`); sel.clear(); }
    catch (e) { toast.error(`${n}곳을 바꾼 뒤 멈췄어요. ${(e as Error).message}`); }
  };
  const guide = (
    <GuidePanel field={{ name: "거래처 코드", help: "장부에서 거래처를 번호로 찾게 해 줘요. 이름과 사업자등록번호는 고객, 업체, 통장, 카드 화면의 것이 그대로 따라오고, 여기서는 코드와 사용 여부, 메모만 고쳐요. 번호대는 일반 101~97999, 금융 98000~99599, 카드 99600~99999예요." }}>
      <GuideSection title={at === NEW ? "기타 거래처 더하기" : cur ? cur.name : "거래처 상세"}>
        <div className="px-3 pb-3">{detail || <p className="text-[13px] text-muted-foreground">표에서 거래처를 고르면 코드와 잔액을 볼 수 있어요.</p>}</div>
      </GuideSection>
    </GuidePanel>
  );
  return (
    <BookShell guide={guide}
      actions={canWrite ? [{ key: "sync", label: `코드 붙이기${list.data?.missing ? ` ${list.data.missing}` : ""}`, icon: RefreshCw, busy: sync.isPending, onClick: () => void run() }, ...(tab === "general" ? [{ key: "new", label: "기타 거래처", icon: Plus, tone: "primary" as const, onClick: () => setAt(NEW) }] : [])] : undefined}
      more={[{ key: "xls", label: "엑셀로 받기", disabled: !rows?.length, onClick: () => void bookExcel(`거래처코드_${tab}`, [bookSheet("거래처", table, top)]) }, { key: "print", label: "인쇄", disabled: !rows?.length, onClick: () => void printBook({ ...table, ...top }) }]}
      select={canWrite ? { count: sel.count, onClear: sel.clear, unit: "곳", actions: [{ key: "on", label: "사용으로", onClick: () => void setUse(true) }, { key: "off", label: "안 씀으로", onClick: () => void setUse(false) }] } : undefined}
      bar={
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2">
          <Segmented<PartnerTab> label="거래처 묶음" value={tab} onChange={setTab} options={PARTNER_TABS.map((t) => ({ value: t.value, label: t.label }))} className="max-md:h-11 md:h-9" />
          <SearchField value={q} onChange={(v) => { setQ(v); setLimit(200); }} placeholder="이름, 코드, 사업자번호" className="min-w-0 flex-1 md:max-w-xs" />
        </div>}
      notes={<>
        {list.data && !canWrite && <Warn>보기만 할 수 있어요. 코드를 붙이거나 고치려면 관리자이거나 「회계 전표 입력」 권한이 있어야 해요.</Warn>}
        {!!list.data?.missing && <Warn>아직 코드가 없는 고객, 업체, 통장, 카드가 {list.data.missing}곳 있어요. {canWrite ? "「코드 붙이기」를 누르면 비어 있는 번호를 차례로 붙여요. 이미 붙은 번호는 바뀌지 않아요." : "장부를 적는 사람이 「코드 붙이기」를 누르면 번호가 붙어요."}</Warn>}
        <Note>어디에도 없는 상대(세무서, 보험사 등)는 「기타 거래처」로 더해요. 주민등록번호는 넣지 않아요.</Note>
      </>}>
      <BookTable<Partner> label="거래처 코드" {...table} rows={rows} rowKey={(r) => String(r.code)} loading={list.isLoading} fetching={list.isFetching} error={list.error as Error | null} onRetry={() => void list.refetch()} current={at === null ? null : String(at)}
        select={canWrite ? sel.select : undefined} onOpen={(r) => setAt(r.code)} total={list.data?.n} onMore={() => setLimit((l) => l + 200)} empty={q ? "찾는 거래처가 없어요." : list.data?.missing ? "아직 코드를 붙이지 않았어요. 「코드 붙이기」를 눌러 주세요." : "이 묶음에는 거래처가 없어요."} />
      {!wide && at !== null && detail && <Dialog open onOpenChange={(o) => { if (!o) setAt(null); }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{cur ? cur.name : "기타 거래처 더하기"}</DialogTitle></DialogHeader>{detail}</DialogContent></Dialog>}
    </BookShell>
  );
}

/** 가이드 칸이 옆에 붙는 너비(1280px)인지 */
function useWide() {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches);
  useEffect(() => { const m = window.matchMedia("(min-width: 1280px)"), on = () => setWide(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return wide;
}

function Detail({ partner, tab, canWrite, company, nameOf, onDone, onClose }: { partner: Partner | null; tab: PartnerTab; canWrite: boolean; company: string; nameOf: (k: string) => string; onDone: (code: number) => void; onClose: () => void }) {
  const [f, setF] = useState<Form>(() => formOf(partner)), save = usePartnerSave(), card = usePartnerCard(partner?.code ?? null, company);
  useEffect(() => { setF(formOf(partner)); }, [partner]);
  const isNew = !partner, fixed = !!partner && partner.kind !== "etc", problem = partnerProblem(f, tab, { isNew, nameFixed: fixed });
  const dirty = JSON.stringify(f) !== JSON.stringify(formOf(partner));
  const run = async (remove = false) => {
    try {
      const code = f.code.trim() ? Number(f.code) : undefined;
      const r = await save.mutateAsync({ p: isNew ? { ...(code ? { new_code: code } : {}), name: f.name.trim(), bizno: f.bizno.replace(/[^0-9]/g, "") || null, memo: f.memo.trim() || null, is_active: f.active }
        : remove ? { code: partner.code, remove: true } : { code: partner.code, ...(code && code !== partner.code ? { new_code: code } : {}), ...(fixed ? {} : { name: f.name.trim(), bizno: f.bizno.replace(/[^0-9]/g, "") || null }), memo: f.memo.trim() || null, is_active: f.active } });
      toast.success(remove ? "지웠어요." : "저장했어요.");
      if (remove) onClose(); else if (r?.code) onDone(r.code);
    } catch (e) { toast.error((e as Error).message); }
  };
  const row = (label: string, el: React.ReactNode) => <label className="grid grid-cols-[6.5rem_1fr] items-center gap-2"><span className="text-muted-foreground">{label}</span>{el}</label>;
  return (
    <div className="space-y-2.5 text-sm">
            {row("Code", <Input aria-label="코드" inputMode="numeric" value={f.code} disabled={!canWrite} placeholder={isNew ? "비우면 저절로" : ""} maxLength={5} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^0-9]/g, "") })} className="h-9 tabular-nums" />)}
      {row("거래처명", <Input aria-label="거래처명" value={f.name} disabled={!canWrite || fixed} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-9" />)}
      {row("사업자등록번호", <Input aria-label="사업자등록번호" inputMode="numeric" value={f.bizno} disabled={!canWrite || fixed} maxLength={12} placeholder="000-00-00000" onChange={(e) => setF({ ...f, bizno: e.target.value })} className="h-9 tabular-nums" />)}
      {partner && row("구분", <span>{PARTNER_KIND[partner.kind]}{fixed && <span className="ml-1.5 text-xs text-muted-foreground">이름은 그 화면에서 고쳐요</span>}</span>)}
      {row("사용", <select aria-label="사용 여부" className="h-9 rounded-md border bg-background px-2" value={f.active ? "1" : "0"} disabled={!canWrite} onChange={(e) => setF({ ...f, active: e.target.value === "1" })}><option value="1">사용</option><option value="0">안 씀</option></select>)}
      {row("메모", <Input aria-label="메모" value={f.memo} disabled={!canWrite} maxLength={200} onChange={(e) => setF({ ...f, memo: e.target.value })} className="h-9" />)}
      {canWrite && dirty && problem && <p className="text-xs text-rose-600 dark:text-rose-400">{problem}</p>}
      {canWrite && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {partner?.kind === "etc" && <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={async () => { if (await confirmAction("이 기타 거래처를 지울까요? 전표에 쓴 거래처는 지워지지 않아요.", "delete")) void run(true); }}>지우기</Button>}
          <Button type="button" size="sm" disabled={save.isPending || !!problem || (!isNew && !dirty)} onClick={() => void run()}>{isNew ? "더하기" : "저장"}</Button>
        </div>
      )}
      {partner && (
        <section className="border-t pt-2.5">
          <h4 className="font-medium">계정별 잔액 <span className="text-xs font-normal text-muted-foreground">오늘까지, 이 이름으로 적힌 전표</span></h4>
          {card.isLoading ? <p className="mt-1 text-muted-foreground">읽는 중이에요.</p> : card.error ? <p className="mt-1 text-muted-foreground">잔액을 읽지 못했어요.</p> : !card.data?.balances.length ? <p className="mt-1 text-muted-foreground">이 거래처로 적힌 전표가 없어요.</p> : (
            <ul className="mt-1 space-y-0.5">{card.data.balances.map((b) => <li key={b.k} className="flex justify-between gap-2"><span className="min-w-0 truncate">{nameOf(b.k)}</span><Money v={b.bal} tone="minus" /></li>)}</ul>
          )}
          {!!card.data?.recent.length && <><h4 className="mt-2.5 font-medium">최근 전표</h4><ul className="mt-1 space-y-0.5 text-xs">{card.data.recent.slice(0, 5).map((v) => <li key={v.id} className="flex justify-between gap-2"><span className="min-w-0 truncate"><span className="tabular-nums text-muted-foreground">{v.d.slice(5)}</span> {v.memo ?? v.source}</span><Money v={v.total} /></li>)}</ul></>}
          {!!card.data?.hidden && <p className="mt-1 text-xs text-muted-foreground">급여 전표 {card.data.hidden}장은 빠졌어요.</p>}
        </section>
      )}
    </div>
  );
}
