import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Note, Retry, Section, Tile, Warn } from "@/components/accounting/AccParts";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { FormDialogTopBar, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { FilterChips } from "@/components/page/PageParts";
import { ASSET_CATEGORIES, assetPayload, assetProblems, emptyAsset, formOf, formWaiting, preview, type AssetForm, type AssetList, type AssetMethod, type FixedAsset } from "@/lib/fixedAssets";
import { cn } from "@/lib/utils";
import { Pick, won } from "./BooksParts";
import { useAssetList, useGlSave } from "./booksData";

type Editing = { row: FixedAsset | null; form: AssetForm; newId: string };
type View = "" | "todo" | "gone";
const yc = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}`;

/** 장부 자산: 오래 쓰는 것의 값을 해마다 나눠 비용으로 넣는다. 몇 해로 어떻게 나눌지는 사람이 고르고 세무사가 확인한다 */
export function AssetBoard() {
  const { data, isLoading, error, refetch, isFetching } = useAssetList();
  const [view, setView] = useState<View>("");
  const [edit, setEdit] = useState<Editing | null>(null);
  if (error) return <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry>;
  if (isLoading || !data) return <Skeleton className="h-80 rounded-3xl" />;
  const live = data.rows.filter((r) => !r.disposed_on), todo = live.filter((r) => r.category !== "토지" && (r.method === "안 정함" || (r.method !== "안 함" && !r.confirmed))), gone = data.rows.filter((r) => r.disposed_on);
  const show = view === "todo" ? todo : view === "gone" ? gone : live, sum = (k: "cost" | "done" | "month" | "year") => live.reduce((n, r) => n + r[k], 0);
  const start = (row: FixedAsset | null, form: AssetForm) => setEdit({ row, form, newId: crypto.randomUUID() });
  const add = () => start(null, emptyAsset({ company_id: data.companies.length === 1 ? data.companies[0].id : "" }));
  return (
    <div className="space-y-4">
      <Note>트럭이나 지게차처럼 오래 쓰는 것은 산 값을 한꺼번에 비용으로 넣지 않고 여러 해로 나눠 넣어요. 이것을 감가상각이라고 해요. 몇 해로 나눌지는 세무사에게 물어보고 적어 주세요.</Note>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label="산 값" value={won(sum("cost"))} sub={`${live.length}개`} /><Tile label="지금 남은 값" value={won(sum("cost") - sum("done"))} sub={`지금까지 ${won(sum("done"))} 나눠 넣음`} />
        <Tile label="이번 달 비용" value={won(sum("month"))} sub="월 손익에 들어가요" /><Tile label="올해 비용" value={won(sum("year"))} sub="이번 달까지" />
      </div>
      {data.can && data.waiting.length > 0 && <Waiting list={data.waiting} onPick={(w) => start(null, { ...formWaiting(w), company_id: data.companies.length === 1 ? data.companies[0].id : "" })} />}
      <div className="flex flex-wrap items-center justify-between gap-2"><FilterChips label="보기" className="max-sm:order-2 max-sm:w-full" value={view} onChange={(v) => setView(v as View)} options={[{ value: "", label: "쓰고 있는 것", count: live.length }, { value: "todo", label: "정하고 확인할 것", count: todo.length }, { value: "gone", label: "팔거나 버린 것", count: gone.length }]} />
        {data.can && <Button className="h-11 shrink-0 gap-1.5 rounded-xl max-sm:order-1 max-sm:w-full" onClick={add}><Plus className="h-4 w-4" />넣기</Button>}</div>
      {!show.length ? <p className="rounded-3xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">{view === "todo" ? "모두 확인했어요." : view === "gone" ? "팔거나 버린 것이 없어요." : "아직 넣은 것이 없어요. 회사 차량이나 지게차부터 넣어 보세요."}</p> : (
        <ul className="divide-y rounded-3xl border bg-card">{show.map((r) => (
          <li key={r.id}><button type="button" onClick={() => start(r, formOf(r))} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{[r.category, yc(r.acquired_on), r.company ?? "사업자 모름", r.branch].filter(Boolean).join(" · ")}</span>
              <span className={cn("block text-xs", r.category !== "토지" && (r.method === "안 정함" || (r.method !== "안 함" && !r.confirmed)) ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{how(r)}</span>
            </span>
            <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums">{won(r.cost - r.done)}</span><span className="block text-[11px] text-muted-foreground tabular-nums">산 값 {won(r.cost)}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button></li>
        ))}</ul>
      )}
      <AssetDialog key={edit?.newId ?? "x"} edit={edit} data={data} onClose={() => setEdit(null)} />
    </div>
  );
}
const how = (r: FixedAsset) => r.disposed_on ? `${yc(r.disposed_on)}에 팔거나 버림${r.disposed_amount != null ? ` · ${won(r.disposed_amount)}` : ""}` : r.category === "토지" ? "땅은 값을 나누지 않아요" : r.method === "안 정함" ? "나누는 방법을 정해 주세요" : r.method === "안 함" ? "나누지 않아요" : `${r.life_years}년 ${r.method}${r.month ? ` · 이번 달 ${won(r.month)}` : r.done >= r.cost - 1000 ? " · 다 나눴어요" : ""}${r.confirmed ? "" : " · 세무사 확인 전"}`;

function Waiting({ list, onPick }: { list: AssetList["waiting"]; onPick: (w: AssetList["waiting"][number]) => void }) {
  const [all, setAll] = useState(false), show = all ? list : list.slice(0, 3);
  return (
    <Section title={`자산관리에 적어 둔 것 ${list.length}개`}>
      <Note>아직 장부에는 없어요. 값이 큰 것부터 눌러 넣어 주세요. 값이 작은 것은 살 때 지출로 끝냈으면 넣지 않아도 돼요.</Note>
      <ul className="divide-y">{show.map((w) => <li key={w.source_id}><button type="button" onClick={() => onPick(w)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left hover:text-primary"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{w.name}</span><span className="block text-xs text-muted-foreground">{w.category}{w.bought ? ` · ${yc(w.bought)}` : ""}</span></span><span className="shrink-0 text-sm tabular-nums">{w.price ? won(w.price) : "값 모름"}</span><Plus className="h-4 w-4 shrink-0 text-primary" /></button></li>)}</ul>
      {list.length > 3 && <Button variant="ghost" className="h-11 w-full" onClick={() => setAll((v) => !v)}>{all ? "접기" : `${list.length - 3}개 더 보기`}</Button>}
    </Section>
  );
}

const METHODS: { v: AssetMethod; t: string; s: string }[] = [
  { v: "정액", t: "해마다 똑같이 (정액법)", s: "산 값을 햇수로 똑같이 나눠요" }, { v: "정률", t: "처음에 많이 (정률법)", s: "남은 값에 세무사가 알려 준 비율을 곱해요" },
  { v: "안 정함", t: "아직 몰라요", s: "세무사에게 물어본 뒤 고르세요. 그동안은 비용으로 넣지 않아요" }, { v: "안 함", t: "나누지 않아요", s: "살 때 이미 비용으로 넣었을 때" },
];
function AssetDialog({ edit, data, onClose }: { edit: Editing | null; data: AssetList; onClose: () => void }) {
  const [f, setF] = useState<AssetForm>(edit?.form ?? emptyAsset());
  const save = useGlSave<{ p: Record<string, unknown> }, string>("save_fixed_asset", true), drop = useGlSave<{ p_id: string; p_undo: boolean }>("drop_fixed_asset", true);
  const [more, setMore] = useState(!!(edit?.form.opening_on || edit?.form.disposed_on));
  if (!edit) return null;
  const set = <K extends keyof AssetForm>(k: K, v: AssetForm[K]) => setF((o) => ({ ...o, [k]: v }));
  const bad = assetProblems(f), p = preview(f, data.today), land = f.category === "토지", dep = !land && (f.method === "정액" || f.method === "정률"), ro = !data.can, busy = save.isPending || drop.isPending;
  const closed = data.closed_through && f.acquired_on && f.acquired_on <= data.closed_through;
  const close = async () => { if (JSON.stringify(f) !== JSON.stringify(edit.form) && !ro && !(await confirmAction("적던 것을 버리고 닫을까요?", "discard"))) return; onClose(); };
  const submit = () => { if (busy) return; save.mutate({ p: assetPayload(f, edit.row ? { id: edit.row.id, rev: edit.row.updated_at } : { new_id: edit.newId }) }, { onSuccess: () => { toast.success("장부에 적었어요"); onClose(); }, onError: (e) => toast.error((e as Error).message) }); };
  const remove = () => { const id = edit.row!.id; drop.mutate({ p_id: id, p_undo: false }, { onError: (e) => toast.error((e as Error).message), onSuccess: () => { onClose(); toast.success("장부에서 뺐어요", { duration: 10_000, action: { label: "되살리기", onClick: () => drop.mutate({ p_id: id, p_undo: true }, { onSuccess: () => toast.success("되살렸어요"), onError: (e) => toast.error((e as Error).message) }) } }); } }); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className={cn(formDialogContentClass, "max-h-[92dvh] overflow-y-auto overflow-x-hidden sm:max-w-xl [&>button:last-child]:hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="sticky top-0 z-10 max-sm:-mt-0"><FormDialogTopBar title={edit.row ? "장부 자산" : "장부 자산 넣기"} onClose={close} onSave={submit} saving={busy} saveDisabled={ro || bad.length > 0} blockedReasons={ro ? ["고칠 권한이 없어요 (세무·마감 + 매입 등록)"] : bad} /></div>
        <DialogDescription className="sr-only">오래 쓰는 자산의 산 값과 나누는 방법</DialogDescription>
        <fieldset disabled={ro || busy} className="space-y-5 pb-4">
          <Step n={1} t="무엇을 샀나요">
            <Input aria-label="이름" value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} placeholder="예: 정비 트럭" className="h-11" />
            <div className="flex flex-wrap gap-1.5">{ASSET_CATEGORIES.map((c) => <Chip key={c} on={f.category === c} onClick={() => set("category", c)}>{c}</Chip>)}</div>
            <div className="grid grid-cols-2 gap-2">
              <Pick label="사업자" value={f.company_id} onChange={(v) => set("company_id", v)} options={[{ value: "", label: "사업자 고르기" }, ...data.companies.map((c) => ({ value: c.id, label: c.name }))]} />
              <Pick label="지점" value={f.branch} onChange={(v) => set("branch", v)} options={[{ value: "", label: "공통" }, { value: "장흥", label: "장흥" }, { value: "강진", label: "강진" }]} />
            </div>
          </Step>
          <Step n={2} t="언제 얼마에 샀나요">
            <div className="grid gap-2 sm:grid-cols-2"><Field label="산 날"><Input type="date" value={f.acquired_on} max={data.today} onChange={(e) => set("acquired_on", e.target.value)} className="h-11" /></Field>
              <Field label="산 값 (부가세를 돌려받았으면 뺀 값)"><MoneyInput label="산 값" value={f.cost} onChange={(v) => set("cost", v)} className="h-11" /></Field></div>
            {!edit.row && <Note>살 때 이미 지출로 적었으면 비용이 두 번 들어가요. 그럴 때는 지출 분류를 세무사와 먼저 맞춰 주세요.</Note>}
          </Step>
          {!land && <Step n={3} t="어떻게 나눌까요">
            <div className="grid gap-2 sm:grid-cols-2">{METHODS.map((m) => <button key={m.v} type="button" aria-pressed={f.method === m.v} onClick={() => set("method", m.v)} className={cn("rounded-2xl border px-3 py-2.5 text-left", f.method === m.v ? "border-primary bg-primary/10" : "hover:bg-muted/50")}><span className="block text-sm font-semibold">{m.t}</span><span className="block text-xs text-muted-foreground">{m.s}</span></button>)}</div>
            {dep && <div className="grid grid-cols-2 gap-2"><Field label="몇 해 동안"><Input inputMode="numeric" value={f.life_years} onChange={(e) => set("life_years", e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="예: 5" className="h-11" /></Field>
              {f.method === "정률" && <Field label="상각률 (%)"><Input inputMode="decimal" value={f.rate} onChange={(e) => set("rate", e.target.value.replace(/[^\d.]/g, "").slice(0, 6))} className="h-11" /></Field>}</div>}
            {dep && <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><Checkbox checked={f.confirmed} onCheckedChange={(v) => set("confirmed", v === true)} />세무사가 햇수와 방법을 확인했어요</label>}
            {p && <div className="rounded-2xl bg-muted/60 px-3 py-2.5 text-sm"><p>한 달에 <b className="tabular-nums">{won(p.first.amount)}</b>{f.method === "정률" ? "씩 시작해 해마다 줄고" : "씩"}, {yc(p.last.m)}까지 나눠 넣어요.</p><p className="text-xs text-muted-foreground tabular-nums">지금까지 {won(p.now)} · 남은 값 {won(p.left)} · 다 나눈 뒤 1,000원은 장부에 남겨요</p></div>}
          </Step>}
          {closed && dep && <Warn>마감한 달이 들어 있어요. 마감한 달은 그대로 두고, 그 달 몫은 다음 달에 「정정」 전표로 한꺼번에 들어가요.</Warn>}
          {!land && <Button type="button" variant="ghost" className="h-11 w-full" onClick={() => setMore((v) => !v)}>{more ? "접기" : "예전에 이미 나눈 돈 · 판 날 적기"}</Button>}
          {(more || land) && <div className="space-y-3 rounded-2xl border p-3">
            {!land && <div className="grid gap-2 sm:grid-cols-2"><Field label="지금까지 나눈 돈 (세무사 자료에서)"><MoneyInput label="이미 상각한 돈" value={f.opening_accumulated} onChange={(v) => set("opening_accumulated", v)} className="h-11" /></Field><Field label="언제까지 나눈 돈인가요"><Input type="date" value={f.opening_on} onChange={(e) => set("opening_on", e.target.value)} className="h-11" /></Field></div>}
            <div className="grid gap-2 sm:grid-cols-2"><Field label="팔거나 버린 날"><Input type="date" value={f.disposed_on} max={data.today} onChange={(e) => set("disposed_on", e.target.value)} className="h-11" /></Field>{f.disposed_on && <Field label="판 값"><MoneyInput label="판 값" value={f.disposed_amount} onChange={(v) => set("disposed_amount", v)} className="h-11" /></Field>}</div>
            {f.disposed_on && <Note>그달까지만 비용으로 넣어요. 팔아서 남거나 모자란 돈은 세무사가 정리해요.</Note>}
          </div>}
          <Field label="메모"><Textarea rows={2} maxLength={300} value={f.memo} onChange={(e) => set("memo", e.target.value)} /></Field>
          {edit.row && <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{edit.row.updated_by_name ?? ""} · {edit.row.updated_at.slice(0, 10)}</span>{data.can && <Button type="button" variant="ghost" size="sm" className="h-10 text-destructive hover:text-destructive" onClick={remove}>{drop.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}장부에서 빼기</Button>}</div>}
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
const Step = ({ n, t, children }: { n: number; t: string; children: React.ReactNode }) => <section className="space-y-2.5"><h3 className="flex items-center gap-2 font-bold"><span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-xs text-primary">{n}</span>{t}</h3>{children}</section>;
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <Label className="block space-y-1.5 text-xs font-normal text-muted-foreground [&_input]:text-foreground"><span>{label}</span>{children}</Label>;
