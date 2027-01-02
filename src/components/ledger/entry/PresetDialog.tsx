import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Note, Warn } from "@/components/accounting/AccParts";
import { formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { SearchField } from "@/components/page/PageParts";
import type { Chart } from "@/lib/chart";
import { cn } from "@/lib/utils";
import { AUTO_SCREENS, findPresets, PRESET_GROUPS, SIDE_NAME, type Preset, type Template } from "@/lib/voucherEntry";

/** 「무엇을 적나요?」: 일어난 일을 고르면 전표의 줄이 채워진다. 자주 쓰는 틀(이 기기)도 여기서 고른다 */
export function PresetDialog({ open, onClose, chart, templates, onPreset, onTemplate, onDropTemplate }: {
  open: boolean; onClose: () => void; chart: Chart; templates: Template[]; onPreset: (p: Preset) => void; onTemplate: (t: Template) => void; onDropTemplate: (name: string) => void;
}) {
  const [q, setQ] = useState(""), [picked, setPicked] = useState<string | null>(null);
  const found = useMemo(() => findPresets(q), [q]);
  const mine = templates.filter((t) => !q.trim() || t.name.includes(q.trim()));
  const name = (code: string) => chart.byCode.get(code)?.name ?? "";
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "flex max-h-[90dvh] flex-col gap-3 overflow-hidden sm:max-w-2xl")}>
        <div className="flex items-center gap-2 max-sm:pt-[max(0.5rem,var(--sat))]">
          <div className="min-w-0 flex-1"><DialogTitle className="text-lg">무엇을 적나요?</DialogTitle><DialogDescription>일어난 일을 고르면 계정이 채워져요. 금액만 적으면 돼요.</DialogDescription></div>
          <Button variant="outline" className="h-11 shrink-0 gap-1 px-3" onClick={onClose}><X className="h-5 w-5" />닫기</Button>
        </div>
        <SearchField value={q} onChange={(v) => { setQ(v); setPicked(null); }} placeholder="예: 이자, 차 팔았어요, 가지급금" className="flex-none" />
        <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-2 max-sm:-mx-4 max-sm:px-4">
          {mine.length > 0 && <section className="space-y-1.5"><h3 className="text-sm font-bold">자주 쓰는 틀 <span className="font-normal text-muted-foreground">이 기기에 둔 것</span></h3>
            <ul className="divide-y rounded-2xl border bg-card">{mine.map((t) => (
              <li key={t.name} className="flex items-center gap-1 pr-1">
                <button type="button" className="flex min-h-12 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left hover:bg-muted/40" onClick={() => onTemplate(t)}>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{t.lines.map((l) => `${SIDE_NAME[l.s][0]} ${name(l.code) || "계정 고르기"}`).join(", ")}</span></span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button>
                <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" aria-label={`${t.name} 틀 지우기`} onClick={async () => { if (await confirmAction(`「${t.name}」 틀을 지울까요?`, "delete")) onDropTemplate(t.name); }}><X className="h-4 w-4" /></Button>
              </li>))}</ul></section>}
          {PRESET_GROUPS.map((g) => { const list = found.filter((p) => p.group === g); return !list.length ? null : (
            <section key={g} className="space-y-1.5"><h3 className="text-sm font-bold">{g}</h3>
              <ul className="divide-y rounded-2xl border bg-card">{list.map((p) => (
                <li key={p.id}>
                  <button type="button" aria-expanded={picked === p.id} className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/40" onClick={() => setPicked(picked === p.id ? null : p.id)}>
                    <span className="min-w-0 flex-1 font-medium">{p.title}{p.ask && <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-normal text-amber-700 dark:text-amber-300">세무사 확인</span>}</span>
                    <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", picked === p.id && "rotate-90")} /></button>
                  {picked === p.id && <div className="space-y-2 px-3 pb-3">
                    <p className="text-sm text-muted-foreground">{p.say}</p>
                    <ul className="rounded-xl bg-muted/50 px-3 py-1 text-sm">{p.lines.map((l, i) => (
                      <li key={i} className="flex gap-2 py-1"><span className={cn("w-9 shrink-0 text-xs font-bold leading-5", l.s === "D" ? "text-sky-700 dark:text-sky-300" : "text-rose-700 dark:text-rose-300")}>{SIDE_NAME[l.s]}</span>
                        <span className="min-w-0"><span className="tabular-nums">{l.code ? `${l.code} ${name(l.code)}` : "계정을 골라요"}</span><span className="block text-xs text-muted-foreground">{l.hint}</span></span></li>))}</ul>
                    {p.instead && <Warn>{p.instead}</Warn>}
                    {p.ask && <Note>{p.ask}</Note>}
                    <Button className="h-11 w-full rounded-xl" autoFocus onClick={() => onPreset(p)}>이 줄로 채우기</Button>
                  </div>}
                </li>))}</ul></section>); })}
          {!found.length && !mine.length && <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">맞는 것이 없어요. 다른 말로 찾아 보거나, 닫고 줄을 직접 적어 주세요.</p>}
          <section className="space-y-1.5"><h3 className="text-sm font-bold">여기에 적지 않는 거래</h3>
            <p className="text-xs text-muted-foreground">아래 거래는 그 화면에서 저장하면 전표가 저절로 만들어져요. 여기에 또 적으면 두 번 잡혀요.</p>
            <ul className="divide-y rounded-2xl border bg-card">{AUTO_SCREENS.map((a) => (
              <li key={a.to}><Link to={a.to} className="flex min-h-12 items-center gap-2 px-3 py-2 hover:bg-muted/40"><span className="min-w-0 flex-1 text-sm">{a.what}<span className="block text-xs text-muted-foreground">{a.where}에서 적어요</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></Link></li>))}</ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
