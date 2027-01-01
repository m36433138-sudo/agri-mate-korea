import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Note, Warn } from "@/components/accounting/AccParts";
import { useAccounts } from "@/components/books/booksData";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { BookBar, BookTable, bookExcel, bookSheet, printBook, useBookPick, useGlSave, useChart, type BookCol } from "@/components/ledger/frame";
import { FilterChips } from "@/components/page/PageParts";
import { ACC_GROUPS, classOfGroup, groupOfCode, type AccClass, type AccGroup, type Chart } from "@/lib/chart";
import { accountProblem, chartRows, CLASS_LABEL, findChartRows, lineName, type ChartRow } from "@/lib/statements";
import { isHint } from "@/lib/callRpc";
import { BOOK_HINTS } from "@/lib/ledgerBooks";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

type Only = "" | "auto" | "custom" | "unsure";
type Filter = AccClass | Only;
const CLASSES = Object.keys(CLASS_LABEL) as AccClass[];
/** 관계코드: 차감 계정(누계액·대손충당금)은 바로 앞 번호의 본 계정, 상품매출원가는 상품 */
const relationOf = (r: ChartRow, chart: Chart | undefined): string => {
  if (r.code === "451") return "146";
  const parent = chart?.byCode.get(String(Number(r.code) - 1));
  return /누계액$|^대손충당금$/.test(r.name) && parent && !/누계액$|^대손충당금$/.test(parent.name) ? parent.code : "";
};
const badge = "ml-1.5 inline-block whitespace-nowrap rounded px-1.5 py-px align-middle text-[11px] font-medium";

/**
 * 계정과목표: 번호·이름·묶음을 찾아보고, 전산이 저절로 쓰는 계정이 어느 번호로 가는지 본다. 우리 계정을 더하거나 끌 수 있다.
 * 번호와 이름은 흔히 쓰는 기본 번호라, 세무사의 표와 맞추기 전까지 「세무사 확인 전」으로 알린다
 */
export function ChartBoard() {
  const pick = useBookPick(), [params, setParams] = useSearchParams(), phone = useIsMobile();
  const { chart, custom, canWrite, error, customError, isLoading, refetch } = useChart(), map = useAccounts();
  const q = params.get("q") ?? "", filter = (params.get("f") ?? "") as Filter;
  const setParam = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const [editing, setEditing] = useState<ChartRow | "new" | null>(null), [at, setAt] = useState("");
  const all = useMemo(() => (chart && map.data ? chartRows(chart, map.data, custom) : undefined), [chart, map.data, custom]);
  const isClass = (CLASSES as string[]).includes(filter);
  const rows = useMemo(() => (all ? findChartRows(all, q, isClass ? (filter as AccClass) : "", isClass ? "" : (filter as Only)) : undefined), [all, q, filter, isClass]);
  const count = (f: Filter) => (all ? findChartRows(all, "", (CLASSES as string[]).includes(f) ? (f as AccClass) : "", (CLASSES as string[]).includes(f) ? "" : (f as Only)).length : undefined);
  const cols = useMemo((): BookCol<ChartRow>[] => [
    { key: "code", head: "Code", width: "4.5rem", align: "center", value: (r) => r.code, card: "sub", className: "tabular-nums" },
    { key: "name", head: "계정과목", grow: true, value: (r) => (chart ? lineName(r, chart) : r.name), cell: (r) => <span className={cn(!r.active && "text-muted-foreground line-through")}>{chart ? lineName(r, chart) : r.name}{r.custom && <span className={cn(badge, "bg-sky-500/15 text-sky-800 dark:text-sky-300")}>더한 계정</span>}{!r.active && <span className={cn(badge, "bg-muted text-muted-foreground no-underline")}>끔</span>}{!r.sure && <span className={cn(badge, "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>세무사 확인 전</span>}</span> },
    { key: "group", head: "구분", width: "8.5rem", value: (r) => `${r.group}${r.guess ? " (짐작)" : ""}`, card: "sub" },
    { key: "use", head: "사용", width: "3.5rem", align: "center", value: (r) => (r.active ? "여" : "부"), card: "hide" },
    { key: "rel", head: "관계", width: "4rem", align: "center", value: (r) => relationOf(r, chart), card: "hide", className: "tabular-nums text-muted-foreground" },
    { key: "auto", head: "전산이 저절로 적는 일", width: "16rem", value: (r) => r.auto.map((j) => j.label).join(", "), card: "hide", cell: (r) => <span className="text-muted-foreground" title={r.auto.map((j) => j.label).join(", ")}>{r.auto.map((j) => j.label).join(", ")}</span> },
  ], [chart]);
  const table = { cols, rows: rows ?? [] };
  const top = { title: "계정과목표", company: "", period: "" };
  return (
    <div className="space-y-3">
      <BookBar pick={pick} period="none" company={false} branch={false} search={{ value: q, onChange: (v) => setParam("q", v), placeholder: "번호, 이름, 하는 일" }}
        onExcel={rows ? () => bookExcel("계정과목표", [bookSheet("계정과목표", table, top)]) : undefined} onPrint={rows ? () => printBook({ ...table, title: "계정과목표", notes: ["번호와 이름은 흔히 쓰는 기본 번호예요. 세무사의 표와 맞추기 전에는 확인이 필요해요."] }) : undefined}
        actions={canWrite && <Button type="button" className="h-11 gap-1.5 rounded-xl md:h-9 md:rounded-lg md:text-[13px]" onClick={() => setEditing("new")}><Plus className="h-4 w-4" />계정 더하기</Button>} />
      <FilterChips<Filter> label="계정 묶음" value={filter} onChange={(v) => setParam("f", v)} wrap options={[
        { value: "", label: "모두", count: all?.length }, ...CLASSES.map((c) => ({ value: c as Filter, label: CLASS_LABEL[c], count: count(c) })),
        { value: "auto", label: "전산이 쓰는 계정", count: count("auto") }, { value: "custom", label: "더한 계정", count: count("custom") }, { value: "unsure", label: "세무사 확인 전", count: count("unsure") },
      ]} />
      <Note>번호와 이름은 회계 프로그램에서 흔히 쓰는 기본 번호예요. 세무사가 쓰는 번호표를 받으면 여기와 견줘 보고, 다른 것은 맞춰 주세요. 전산이 저절로 적는 계정의 번호는 <Link to="/accounting?tab=export" className="underline">세무·마감의 세무사 자료</Link>에서 관리자가 바꿔요.</Note>
      {customError && <Warn>우리가 더한 계정을 읽지 못했어요. 기본 계정만 보여요. ({customError.message})</Warn>}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
      <BookTable<ChartRow> label="계정과목표" {...table} rows={rows} rowKey={(r) => r.code} loading={isLoading} error={error} onRetry={refetch}
        empty={q ? "찾는 계정이 없어요. 번호나 이름을 다르게 적어 보거나 「계정 더하기」로 새로 만들어 주세요." : "이 묶음에는 계정이 없어요."}
        current={at || null} onOpen={(r) => { setAt(r.code); if (phone && canWrite && r.custom) setEditing(r); }}
        renderCard={(r) => (
          <span className="min-w-0 flex-1">
            <span className="block text-xs tabular-nums text-muted-foreground">{r.code} {CLASS_LABEL[r.cls]}, {r.group}{r.guess ? " (짐작)" : ""}</span>
            <span className={cn("block font-medium [overflow-wrap:anywhere]", !r.active && "text-muted-foreground line-through")}>{chart ? lineName(r, chart) : r.name}{r.custom && <span className={cn(badge, "bg-sky-500/15 text-sky-800 dark:text-sky-300")}>더한 계정</span>}{!r.active && <span className={cn(badge, "bg-muted text-muted-foreground")}>끔</span>}{!r.sure && <span className={cn(badge, "bg-amber-500/15 text-amber-800 dark:text-amber-300")}>세무사 확인 전</span>}</span>
            {r.auto.length > 0 && <span className="mt-0.5 block text-xs text-muted-foreground [word-break:keep-all]">전산: {r.auto.map((j) => j.label).join(", ")}</span>}
          </span>
        )} />
        </div>
        {!phone && (() => {
          const r = all?.find((x) => x.code === at);
          return (
            <aside aria-label="계정 상세" className="rounded-2xl border bg-card p-4 text-sm max-xl:hidden xl:sticky xl:top-20 xl:self-start">
              {!r ? <p className="text-muted-foreground">왼쪽에서 계정을 고르면 자세한 내용을 볼 수 있어요.</p> : (
                <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1.5">
                  <dt className="text-muted-foreground">Code</dt><dd className="tabular-nums">{r.code}</dd>
                  <dt className="text-muted-foreground">계정과목명</dt><dd className="font-semibold">{chart ? lineName(r, chart) : r.name}</dd>
                  <dt className="text-muted-foreground">성격</dt><dd>{CLASS_LABEL[r.cls]}</dd>
                  <dt className="text-muted-foreground">구분</dt><dd>{r.group}{r.guess ? " (번호로 짐작)" : ""}</dd>
                  <dt className="text-muted-foreground">관계코드</dt><dd>{relationOf(r, chart) ? `${relationOf(r, chart)} ${chart?.byCode.get(relationOf(r, chart))?.name ?? ""}` : "없음"}</dd>
                  <dt className="text-muted-foreground">사용여부</dt><dd>{r.active ? "여" : "부"}</dd>
                  <dt className="text-muted-foreground">종류</dt><dd>{r.custom ? "우리가 더한 계정" : "기본 계정 (고칠 수 없음)"}</dd>
                  <dt className="text-muted-foreground">전산이 적는 일</dt><dd className="[word-break:keep-all]">{r.auto.length ? r.auto.map((j) => j.label).join(", ") : "없음 (손으로 적는 전표에만)"}</dd>
                  {!r.sure && <><dt className="text-muted-foreground">확인</dt><dd className="text-amber-700 dark:text-amber-300">세무사 번호표와 맞추기 전</dd></>}
                </dl>
              )}
              {r && <div className="mt-3 flex flex-wrap gap-2"><Button asChild variant="outline" size="sm"><Link to={pick.link("account", { acc: r.code })}>원장 보기</Link></Button>{canWrite && r.custom && <Button size="sm" onClick={() => setEditing(r)}>고치기</Button>}</div>}
            </aside>
          );
        })()}
      </div>
      <p className="px-1 text-xs text-muted-foreground [word-break:keep-all]">기본 계정은 지우거나 바꾸지 못해요. 우리가 더한 계정은 줄을 고른 뒤 「고치기」로 이름과 묶음을 고치거나 끌 수 있어요. 이미 전표에 쓴 계정은 지우지 않고 꺼서 새로 고르지 못하게만 해요.</p>
      {editing && chart && <AccountDialog chart={chart} row={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const shell = `sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`;
/** 계정 더하기·고치기. 번호로 묶음을 알 수 있으면 그대로 두고, 모르는 번호일 때만 묶음을 묻는다 */
function AccountDialog({ chart, row, onClose }: { chart: Chart; row: ChartRow | null; onClose: () => void }) {
  const save = useGlSave<{ p: { code: string; name: string; grp: string | null; is_active: boolean; remove?: boolean } }>("gl_account_save");
  const [code, setCode] = useState(row?.code ?? ""), [name, setName] = useState(row?.name ?? ""), [grp, setGrp] = useState<AccGroup | "">(row && groupOfCode(row.code) !== row.group ? row.group : ""), [active, setActive] = useState(row?.active ?? true);
  const byCode = groupOfCode(code.trim()), group = grp || byCode, problem = accountProblem({ code, name, grp: grp || null }, chart, !!row);
  const submit = async () => {
    if (problem || save.isPending) return;
    try {
      await save.mutateAsync({ p: { code: code.trim(), name: name.trim(), grp: grp || null, is_active: active } });
      toast.success(row ? "계정을 고쳤어요." : `${code.trim()} ${name.trim()} 계정을 더했어요. 전표 입력에서 바로 고를 수 있어요.`);
      onClose();
    } catch (e) { toast.error((e as Error).message); }
  };
  const remove = async () => {
    if (!row || save.isPending || !window.confirm(`${row.code} ${row.name} 계정을 지울까요?`)) return;
    try { await save.mutateAsync({ p: { code: row.code, name: row.name, grp: grp || null, is_active: active, remove: true } }); toast.success("계정을 지웠어요."); onClose(); }
    catch (e) { toast.error(isHint(e, BOOK_HINTS.accountUsed) ? "이미 전표나 기초 잔액에 쓴 계정이라 지우지 못해요. 「쓰는 계정」을 꺼 두면 새로 고를 때 안 보여요." : (e as Error).message); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={row ? "계정 고치기" : "계정 더하기"} onClose={onClose} onSave={() => void submit()} saving={save.isPending} saveDisabled={!!problem} blockedReasons={problem ? [problem] : []} />
        <div className={`flex-1 space-y-5 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs [word-break:keep-all]">세무사가 쓰는데 우리 표에 없는 계정을 더해요. 번호는 세무사의 번호와 같게 적어 주세요. 한 번 만든 번호는 바꾸지 못해요.</DialogDescription>
          <div className="space-y-1.5"><Label htmlFor="acc-code">번호</Label><Input id="acc-code" className="h-11 w-40 tabular-nums" inputMode="numeric" maxLength={6} disabled={!!row} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="예: 104" />
            {code.length >= 3 && <p className="text-xs text-muted-foreground">{byCode ? `이 번호는 보통 「${byCode}」(${CLASS_LABEL[classOfGroup(byCode)]})에 들어요.` : "이 번호는 정해진 묶음이 없어요. 아래에서 골라 주세요."}</p>}</div>
          <div className="space-y-1.5"><Label htmlFor="acc-name">이름</Label><Input id="acc-name" className="h-11" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 제예금" /></div>
          <div className="space-y-1.5"><Label>묶음 {byCode && <span className="font-normal text-muted-foreground">(번호와 다를 때만 골라요)</span>}</Label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="묶음">
              {byCode && <GroupChip on={!grp} onClick={() => setGrp("")}>번호대로 ({byCode})</GroupChip>}
              {ACC_GROUPS.filter((g) => g !== byCode).map((g) => <GroupChip key={g} on={grp === g} onClick={() => setGrp(g)}>{g}</GroupChip>)}
            </div>
            {group && <p className="text-xs text-muted-foreground">{CLASS_LABEL[classOfGroup(group)]} 계정으로 재무제표의 「{group}」에 나와요.</p>}</div>
          {row && <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3"><span><span className="block text-sm font-medium">쓰는 계정</span><span className="block text-xs text-muted-foreground">끄면 새로 고를 때 안 보여요. 이미 적은 전표와 잔액은 그대로예요.</span></span><Switch checked={active} onCheckedChange={setActive} aria-label="쓰는 계정" /></label>}
          {row && <Button type="button" variant="ghost" className="h-11 rounded-xl text-rose-700 dark:text-rose-300" disabled={save.isPending} onClick={() => void remove()}>이 계정 지우기 (한 번도 안 쓴 계정만)</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
const GroupChip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cn("min-h-9 rounded-full border px-3 text-sm", on ? "border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground")}>{children}</button>
);
