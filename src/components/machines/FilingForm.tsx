import { useState } from "react";
import { AlertTriangle, Copy, ExternalLink, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/copyText";
import { useClosingAction } from "@/components/machines/saleClosingData";
import { todayKst } from "@/lib/kstDate";
import { beforeNewFiling, filingDoneText, filingSheet, filingValues, leftText, NEW_FILING_FROM, type Filing } from "@/lib/saleClosing";
import { cn } from "@/lib/utils";

const LEFT_TONE = { late: "bg-red-500/15 text-red-700 dark:text-red-300", soon: "bg-amber-500/15 text-amber-800 dark:text-amber-200", ok: "bg-foreground/[0.06] text-muted-foreground" };
export function LeftBadge({ f }: { f: Filing }) {
  if (f.status !== "할 일") return <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">{f.status}</span>;
  const l = leftText(f.due_on, todayKst());
  return <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", LEFT_TONE[l.tone])}>{l.text}</span>;
}

/** 신고 한 건: 옮겨 적을 값 → 신고한 날·접수번호. 전산이 신고를 대신 하지 않는다 */
export function FilingForm({ f, onSaved }: { f: Filing; onSaved?: (left: Filing) => void }) {
  const [on, setOn] = useState(f.filed_on ?? todayKst()), [no, setNo] = useState(f.receipt_no ?? ""), [built, setBuilt] = useState(f.machine.built_on ?? "");
  const [other, setOther] = useState<"본사가 신고" | "대상 아님" | null>(null), [why, setWhy] = useState(f.returned ? "판매 취소(반납)" : "");
  const save = useClosingAction<Filing>("file_machine");
  const put = (status: Filing["status"], reason?: string) => save.mutate({ p: { id: f.id, status, filed_on: status === "신고함" ? on : null, receipt_no: no, reason, built_on: built || null } }, {
    onSuccess: (r) => { toast.success(status === "할 일" ? "할 일로 되돌렸어요" : "적었어요"); setOther(null); onSaved?.(r as Filing); }, onError: (e) => toast.error((e as Error).message) });
  const old = beforeNewFiling(f, built || null);
  if (f.status !== "할 일") return (
    <div className="space-y-2 text-sm">
      <p>{filingDoneText(f)}{f.done_by_name && <span className="text-muted-foreground"> · {f.done_by_name}</span>}</p>
      {f.gone && <Warn>판매 기록이 지워졌어요. 신고도 고쳐야 하는지 확인해 주세요.</Warn>}
      <Button variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={save.isPending} onClick={() => put("할 일")}><RotateCcw className="h-4 w-4" />할 일로 되돌리기</Button>
    </div>
  );
  return (
    <div className="space-y-4 text-[15px]">
      {f.who === "모름" && <Warn>우리가 신고하는지 본사가 하는지 아직 안 정했어요. 대표나 얀마 본사에 먼저 물어봐 주세요.</Warn>}
      {f.returned && <Warn>나중에 반납된 판매예요. 이미 신고했으면 고쳐야 할 수 있어요.</Warn>}
      <section className="space-y-2">
        <h3 className="font-bold">1. 신고 화면에 옮겨 적기</h3>
        <dl className="divide-y rounded-2xl border">
          {filingValues(f).map(([k, v]) => (
            <div key={k} className="flex gap-3 px-3.5 py-2 text-sm"><dt className="w-16 shrink-0 text-muted-foreground">{k}</dt>
              <dd className={cn("min-w-0 flex-1 select-text font-medium [overflow-wrap:anywhere]", !v && "font-normal text-amber-700 dark:text-amber-300")}>{v ?? "비어 있어요"}</dd></div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => void copyText(filingSheet(f), "신고할 값을 복사했어요")}><Copy className="h-4 w-4" />모두 복사</Button>
          {f.source_url && <a href={f.source_url} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1 px-2 text-sm font-medium text-primary">근거 보기<ExternalLink className="h-3.5 w-3.5" /></a>}
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{f.law}. {f.kind === "중고 매입" ? "농업인에게서 산" : f.kind === "중고 판매" ? "농업인에게 판" : "판"} 날부터 {f.days}일 안이에요.{f.kind !== "신품 판매" && ` ${NEW_FILING_FROM.replace(/-/g, ".")} 전에 만든 중고도 신고하는지는 아직 확인 전이에요.`}</p>
        {f.kind === "신품 판매" && (
          <label className="block text-sm font-medium">만든 날 (명판에 있어요. 몰라도 돼요)
            <Input type="date" value={built} max={todayKst()} onChange={(e) => setBuilt(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
        )}
        {old && <Warn>{NEW_FILING_FROM.replace(/-/g, ".")} 전에 만든 기계는 새 기계 판매 신고 대상이 아니에요. 아래 「대상 아님」을 골라 주세요.</Warn>}
      </section>
      <section className="space-y-2">
        <h3 className="font-bold">2. 신고한 뒤 적기</h3>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm font-medium">신고한 날<Input type="date" value={on} min={f.event_on} max={todayKst()} onChange={(e) => setOn(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
          <label className="text-sm font-medium">접수번호<Input value={no} maxLength={60} placeholder="없으면 비워요" onChange={(e) => setNo(e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
        </div>
        <Button className="h-12 w-full rounded-2xl text-base font-bold" disabled={save.isPending || !on} onClick={() => put("신고함")}>{save.isPending && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}신고했어요</Button>
      </section>
      <section className="space-y-2 border-t pt-3">
        <p className="text-sm text-muted-foreground">우리가 신고하지 않는 기계면</p>
        <div className="flex flex-wrap gap-2">
          {(["본사가 신고", "대상 아님"] as const).map((s) => <Button key={s} variant={other === s ? "default" : "outline"} className="h-11 rounded-xl" aria-pressed={other === s} onClick={() => { setOther(other === s ? null : s); if (s === "대상 아님" && old && !why) setWhy(`${NEW_FILING_FROM.replace(/-/g, ".")} 전에 만든 기계`); }}>{s === "본사가 신고" ? "본사가 신고해요" : "대상 아님"}</Button>)}
        </div>
        {other && <div className="flex gap-2">
          <Input value={why} maxLength={200} aria-label="이유" placeholder={other === "대상 아님" ? "왜 대상이 아닌지" : "누구에게 확인했는지 (안 적어도 돼요)"} onChange={(e) => setWhy(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl" />
          <Button className="h-11 shrink-0 rounded-xl" disabled={save.isPending || (other === "대상 아님" && why.trim().length < 2)} onClick={() => put(other, why)}>적기</Button>
        </div>}
      </section>
    </div>
  );
}
export function Warn({ children }: { children: React.ReactNode }) {
  return <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 [word-break:keep-all]">{children}</span></p>;
}
