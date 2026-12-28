import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileCheck2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { FilingForm, LeftBadge } from "@/components/machines/FilingForm";
import { useClosingAction, useFilings } from "@/components/machines/saleClosingData";
import { FilterChips } from "@/components/page/PageParts";
import { useOpenParam } from "@/hooks/useOpenParam";
import { callRpc } from "@/lib/callRpc";
import { todayKst } from "@/lib/kstDate";
import { leftText, WHO_TEXT, type Filing, type FilingRule, type FilingWho } from "@/lib/saleClosing";
import { cn } from "@/lib/utils";

type Missing = { history_id: string; machine_id: string; model: string; on: string; name: string | null; kind: string };

/** 기계관리 위의 한 줄: 신고할 것이 남았을 때만 보인다. ?filing=1 로도 열린다 */
export function FilingStrip({ enabled, isAdmin }: { enabled: boolean; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const { data } = useFilings(enabled);
  useOpenParam("filing", enabled, () => setOpen(true));
  if (!enabled) return null;
  const left = data?.items.filter((f) => f.status === "할 일") ?? [];
  const late = left[0] && leftText(left[0].due_on, todayKst());
  return <>
    {left.length > 0 && (
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border bg-card px-4 py-2.5 text-left hover:bg-muted/40">
        <FileCheck2 className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1"><span className="block font-semibold">농기계 신고 {left.length}건 남음</span><span className={cn("block text-[13px] text-muted-foreground", late?.tone !== "ok" && "font-medium text-red-700 dark:text-red-300")}>가장 급한 것 {left[0].machine.model} · {late?.text}</span></span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    )}
    {open && <FilingsDialog isAdmin={isAdmin} onClose={() => setOpen(false)} />}
  </>;
}

export function FilingsDialog({ isAdmin, onClose }: { isAdmin: boolean; onClose: () => void }) {
  const { data, error, refetch } = useFilings();
  const [tab, setTab] = useState<"left" | "done" | "rules">("left"), [open, setOpen] = useState<string | null>(null);
  const left = data?.items.filter((f) => f.status === "할 일") ?? [], done = data?.items.filter((f) => f.status !== "할 일") ?? [];
  const unset = data?.rules.some((r) => r.who === "모름");
  const row = (f: Filing) => (
    <li key={f.id} className="rounded-2xl border">
      <button type="button" aria-expanded={open === f.id} onClick={() => setOpen(open === f.id ? null : f.id)} className="flex min-h-16 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left">
        <span className="min-w-0 flex-1 basis-40"><span className="block font-bold">{f.machine.model} <span className="font-medium text-muted-foreground">{f.kind}</span></span><span className="block text-[13px] text-muted-foreground">{[f.person?.name, f.machine.serial ?? "제조번호 모름"].filter(Boolean).join(" · ")}</span></span><LeftBadge f={f} />
      </button>
      {open === f.id && <div className="border-t p-4"><FilingForm key={f.status} f={f} onSaved={() => setOpen(null)} /></div>}
    </li>
  );
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn("flex max-h-[90vh] flex-col sm:max-w-xl [&>button:last-child]:hidden", formDialogContentClass)} onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="-mx-6 -mt-6 flex items-center gap-2 border-b px-6 pb-3 pt-4 max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pb-2 max-sm:pt-[max(0.5rem,var(--sat))]"><Button variant="outline" className="h-11 shrink-0" onClick={onClose}>닫기</Button><DialogTitle className="min-w-0 flex-1 truncate text-center text-base sm:text-lg">농기계 신고</DialogTitle><span className="w-[3.6rem] shrink-0" /></div>
        <div className={cn("min-h-0 flex-1 space-y-3 overflow-y-auto pb-4", formDialogBodyClass)}>
          <DialogDescription className="text-sm leading-relaxed [word-break:keep-all]">신고는 농업기계 신고 누리집에서 직접 해요. 여기서는 옮겨 적을 값을 보여 주고, 한 것을 적어 둬요.</DialogDescription>
          <FilterChips<"left" | "done" | "rules"> label="신고 보기" value={tab} onChange={setTab} options={[{ value: "left", label: "남은 것", count: left.length }, { value: "done", label: "끝낸 것", count: done.length }, { value: "rules", label: unset ? "누가 신고하나 · 안 정함" : "누가 신고하나" }]} />
          {error ? <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{(error as Error).message}<Button variant="link" onClick={() => void refetch()}>다시 불러오기</Button></div>
            : !data ? <Skeleton className="h-40 rounded-2xl" />
            : tab === "rules" ? <Rules rules={data.rules} isAdmin={isAdmin} />
            : <>
                <ul className="space-y-2">{(tab === "left" ? left : done).map(row)}</ul>
                {!(tab === "left" ? left : done).length && <p className="py-8 text-center text-sm text-muted-foreground">{tab === "left" ? "지금 신고할 것이 없어요. 트랙터·콤바인·이앙기를 팔거나 중고로 들이면 저절로 올라와요." : "앞선 60일에 끝낸 것이 없어요."}</p>}
                {tab === "left" && isAdmin && <OldSales />}
              </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Rules({ rules, isAdmin }: { rules: FilingRule[]; isAdmin: boolean }) {
  const set = useClosingAction("set_filing_rule");
  const opts: FilingWho[] = ["우리", "본사", "안 함", "모름"];
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-muted-foreground [word-break:keep-all]">얀마 본사에 물어보고 정해 주세요. 정하면 그 뒤에 파는 기계부터 그대로 돼요.{!isAdmin && " 바꾸는 것은 관리자만 해요."}</p>
      {rules.map((r) => (
        <section key={r.kind} className="space-y-2 rounded-2xl border p-4">
          <p className="font-bold">{r.kind} <span className="text-sm font-medium text-muted-foreground">{r.days}일 안</span></p>
          <p className="text-[13px] text-muted-foreground">{r.law}{r.updated_by_name ? ` · ${r.updated_by_name}님이 정함` : ""}</p>
          {isAdmin ? <div role="radiogroup" aria-label={`${r.kind} 누가 신고하나`} className="grid grid-cols-2 gap-2">{opts.map((w) => <Button key={w} role="radio" aria-checked={r.who === w} disabled={set.isPending} variant={r.who === w ? "default" : "outline"} className="h-auto min-h-11 whitespace-normal rounded-xl px-2 py-2 text-[13px] leading-snug" onClick={() => set.mutate({ p_kind: r.kind, p_who: w }, { onSuccess: () => toast.success("정했어요"), onError: (e) => toast.error((e as Error).message) })}>{WHO_TEXT[w]}</Button>)}</div>
            : <p className="text-sm font-medium">{WHO_TEXT[r.who]}</p>}
        </section>
      ))}
    </div>
  );
}

/** 지난 판매 가운데 신고 줄이 없는 것 (관리자가 찾을 때만 읽는다) */
function OldSales() {
  const [on, setOn] = useState(false);
  const { data, error, isFetching } = useQuery({ queryKey: ["machine-filings", "missing"], enabled: on, queryFn: () => callRpc<Missing[]>("machine_filing_missing", { p_days: 365 }) });
  const add = useClosingAction("add_machine_filing");
  if (!on) return <Button variant="outline" className="h-11 w-full gap-1.5 rounded-xl" onClick={() => setOn(true)}><Search className="h-4 w-4" />지난 1년 판매에서 빠진 것 찾기</Button>;
  if (error) return <p className="text-sm text-destructive">{(error as Error).message}</p>;
  if (!data) return <Skeleton className="h-24 rounded-2xl" />;
  return (
    <section className="space-y-2 border-t pt-3">
      <p className="font-bold">신고 기록이 없는 지난 거래 {data.length}건</p>
      <p className="text-[13px] text-muted-foreground [word-break:keep-all]">이 전산에 기록이 없을 뿐, 이미 신고했을 수 있어요. 확인할 것만 넣어 주세요.</p>
      <ul className="divide-y rounded-2xl border">{data.slice(0, 100).map((m) => (
        <li key={m.history_id} className="flex min-h-14 items-center gap-3 px-4 py-2"><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{m.model} · {m.kind}</span><span className="block text-[13px] text-muted-foreground">{m.on.replace(/-/g, ".")}{m.name ? ` · ${m.name}` : ""}</span></span>
          <Button variant="outline" className="h-10 shrink-0 rounded-xl" disabled={add.isPending || isFetching} onClick={() => add.mutate({ p_history: m.history_id }, { onSuccess: () => toast.success("남은 것에 넣었어요"), onError: (e) => toast.error((e as Error).message) })}>넣기</Button></li>
      ))}</ul>
      {data.length > 100 && <p className="text-[13px] text-muted-foreground">앞의 100건만 보여요.</p>}
    </section>
  );
}
