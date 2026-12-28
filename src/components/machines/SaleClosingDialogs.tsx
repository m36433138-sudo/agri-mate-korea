/** 기계 판매 마무리의 창 넷: 알릴 흠 · 인수증 · 농기계 신고 · 면세유 카드. 순서 화면과 기계 화면이 같이 쓴다 */
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Printer } from "lucide-react";
import { toast } from "sonner";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { FilingForm, LeftBadge, Warn } from "@/components/machines/FilingForm";
import { useClosingAction, useSaleClosing } from "@/components/machines/saleClosingData";
import { CompanyPicker, rememberCompany, type PrintCompany } from "@/components/print/CompanyPicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { todayKst } from "@/lib/kstDate";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { flawDraft, handoverHtml, handoverProblems, itemsDraft, RELATIONS, type Handover, type SaleClosing } from "@/lib/saleClosing";
import { cn } from "@/lib/utils";

export type SaleStepProps = { historyId: string; onClose: () => void; onSaved: () => void };

function Frame({ title, sub, children, onClose, save }: { title: string; sub?: string; children: ReactNode; onClose: () => void; save?: { label: string; run: () => void; busy: boolean; problems: string[] } }) {
  return (
    <Dialog open onOpenChange={(v) => !v && !save?.busy && onClose()}>
      <DialogContent className={cn("flex max-h-[90vh] flex-col sm:max-w-lg [&>button:last-child]:hidden", formDialogContentClass)} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        {save ? <FormDialogTopBar title={title} onClose={onClose} onSave={save.run} saving={save.busy} saveLabel={save.label} saveDisabled={save.problems.length > 0} blockedReasons={save.problems} />
          : <div className="-mx-6 -mt-6 flex items-center gap-2 border-b px-6 pb-3 pt-4 max-sm:-mx-4 max-sm:mt-0 max-sm:px-3 max-sm:pb-2 max-sm:pt-[max(0.5rem,var(--sat))]"><Button variant="outline" className="h-11 shrink-0" onClick={onClose}>닫기</Button><DialogTitle className="min-w-0 flex-1 truncate text-center text-base sm:text-lg">{title}</DialogTitle><span className="w-[3.6rem] shrink-0" /></div>}
        <div className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto pb-4", formDialogBodyClass)}>
          <DialogDescription className={cn("text-sm", !sub && "sr-only")}>{sub ?? title}</DialogDescription>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
const subOf = (s?: SaleClosing) => (s ? [s.machine.model, s.machine.serial, s.buyer?.name].filter(Boolean).join(" · ") : undefined);
const Loading = ({ error }: { error: unknown }) => (error ? <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{(error as Error).message}</p> : <Skeleton className="h-48 rounded-2xl" />);

/** 1. 넘기기 전에 생긴 고장·흠집을 알렸는지 */
export function FlawsDialog({ historyId, onClose, onSaved }: SaleStepProps) {
  const { data: s, error } = useSaleClosing(historyId);
  const save = useClosingAction("save_sale_closing");
  const [text, setText] = useState<string | null>(null), [none, setNone] = useState(false);
  useEffect(() => { if (s && text === null) { setText(s.closing?.flaws ?? (s.closing?.flaws_none ? "" : flawDraft(s.hints))); setNone(!!s.closing?.flaws_none); } }, [s, text]);
  const back = (s?.hints.returns.length ?? 0) > 0;
  const problems = !s ? ["불러오는 중이에요"] : none ? (back ? ["돌아온 적이 있는 기계라 이유를 적어야 해요"] : []) : !text?.trim() ? ["손님께 알린 것을 적거나 「알릴 것이 없어요」를 골라 주세요"] : [];
  return (
    <Frame title="알릴 고장·흠집" sub={subOf(s)} onClose={onClose} save={{ label: "저장", busy: save.isPending, problems, run: () => save.mutate({ p: { history_id: historyId, part: "flaws", text: none ? "" : text, none } }, { onSuccess: () => { toast.success("손님께 알린 것을 적었어요"); onSaved(); }, onError: (e) => toast.error((e as Error).message) }) }}>
      {!s ? <Loading error={error} /> : <>
        <p className="text-[15px] leading-relaxed [word-break:keep-all]">넘기기 전에 생긴 고장이나 흠집, 고친 내용을 산 분에게 알려야 해요. 우리 기록에서 찾은 것을 채워 뒀으니 고쳐서 저장하세요.</p>
        {back && <Warn>전에 팔렸다가 돌아온 기계예요. 돌아온 이유를 빼지 마세요.</Warn>}
        {!none && <label className="block text-sm font-semibold">손님께 알린 것<Textarea value={text ?? ""} maxLength={1000} rows={7} onChange={(e) => setText(e.target.value)} placeholder="예: 왼쪽 덮개에 긁힌 자국, 벨트 새것으로 교환" className="mt-1.5 rounded-xl text-[15px]" /></label>}
        <Button variant={none ? "default" : "outline"} aria-pressed={none} className="h-12 w-full rounded-xl" onClick={() => setNone((v) => !v)}>알릴 것이 없어요</Button>
        <p className="text-[13px] text-muted-foreground">농업기계화 촉진법 9조의8. 여기 적은 글은 인수증에도 찍혀요.</p>
      </>}
    </Frame>
  );
}

const CO_KEY = "handover.companyId";
/** 2. 인수증을 뽑고 누가 받았는지 적기 */
export function HandoverDialog({ historyId, onClose, onSaved }: SaleStepProps) {
  const { data: s, error } = useSaleClosing(historyId);
  const save = useClosingAction("save_sale_closing");
  const [v, setV] = useState<Handover | null>(null);
  const [coId, setCoId] = useState<string | null>(null), [co, setCo] = useState<PrintCompany | null>(null), [pick, setPick] = useState(false);
  useEffect(() => { if (s && !v) { const c = s.closing; setV({ delivered_on: c?.delivered_on ?? todayKst(), receiver_name: c?.receiver_name ?? s.buyer?.name ?? "", receiver_rel: c?.receiver_rel ?? (s.buyer ? "본인" : ""), place: c?.place ?? "", items: c?.items ?? itemsDraft(s), paper_place: c?.paper_place ?? "" }); } }, [s, v]);
  const set = (k: keyof Handover, x: string) => setV((o) => (o ? { ...o, [k]: x } : o));
  const problems = v ? handoverProblems(v, todayKst()) : ["불러오는 중이에요"];
  const print = () => { if (!s || !v) return; rememberCompany(CO_KEY, coId); printHtmlDocument(handoverHtml(s, v, co)); };
  return (
    <Frame title="넘겨주기·인수증" sub={subOf(s)} onClose={onClose} save={{ label: "저장", busy: save.isPending, problems, run: () => save.mutate({ p: { history_id: historyId, part: "handover", ...v } }, { onSuccess: () => { toast.success("넘겨준 것을 적었어요"); onSaved(); }, onError: (e) => toast.error((e as Error).message) }) }}>
      {!s || !v ? <Loading error={error} /> : <>
        <section className="space-y-3">
          <h3 className="font-bold">1. 인수증 뽑기</h3>
          <label className="block text-sm font-medium">같이 넘기는 것<Input value={v.items} maxLength={300} onChange={(e) => set("items", e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
          <label className="block text-sm font-medium">넘겨주는 곳<Input value={v.place} maxLength={100} placeholder="예: 손님 댁, 장흥 매장" onChange={(e) => set("place", e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
          {!s.closing?.flaws_at && <Warn>「알릴 고장·흠집」을 아직 안 적어서 인수증의 그 칸이 비어요.</Warn>}
          <button type="button" onClick={() => setPick((x) => !x)} aria-expanded={pick} className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-muted-foreground"><span className="min-w-0 flex-1 truncate">우리 회사: <b className="text-foreground">{co?.company_name ?? "고르는 중"}</b></span>바꾸기<ChevronDown className={cn("h-4 w-4", pick && "rotate-180")} /></button>
          <div className={cn(!pick && "hidden")}><CompanyPicker open value={coId} rememberKey={CO_KEY} onChange={(id, c) => { setCoId(id); setCo(c); }} /></div>
          <Button variant="outline" className="h-12 w-full gap-2 rounded-xl font-bold" onClick={print}><Printer className="h-4 w-4" />인수증 인쇄</Button>
          <p className="text-[13px] text-muted-foreground">문구를 전문가가 보기 전이라 「초안」이라고 찍혀요.</p>
        </section>
        <section className="space-y-3 border-t pt-4">
          <h3 className="font-bold">2. 서명받은 뒤 적기</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-medium">넘겨준 날<Input type="date" value={v.delivered_on} max={todayKst()} onChange={(e) => set("delivered_on", e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
            <label className="text-sm font-medium">받은 분<Input value={v.receiver_name} maxLength={40} onChange={(e) => set("receiver_name", e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
          </div>
          <div role="radiogroup" aria-label="받은 분이 누구인지" className="flex flex-wrap gap-2">{RELATIONS.map((r) => <Button key={r} role="radio" aria-checked={v.receiver_rel === r} variant={v.receiver_rel === r ? "default" : "outline"} className="h-11 rounded-full px-4" onClick={() => set("receiver_rel", r)}>{r}</Button>)}</div>
          <label className="block text-sm font-medium">서명받은 종이를 둔 곳<Input value={v.paper_place} maxLength={100} placeholder="예: 사무실 2번 서랍" onChange={(e) => set("paper_place", e.target.value)} className="mt-1 h-11 rounded-xl" /></label>
        </section>
      </>}
    </Frame>
  );
}

/** 4. 이 판매에 딸린 신고 */
export function FilingStepDialog({ historyId, onClose, onSaved }: SaleStepProps) {
  const { data: s, error } = useSaleClosing(historyId);
  const [open, setOpen] = useState<string | null>(null);
  const now = open ?? s?.filings.find((f) => f.status === "할 일")?.id;
  const saved = (id: string) => { setOpen(null); if (s && !s.filings.some((f) => f.id !== id && f.status === "할 일")) onSaved(); };
  return (
    <Frame title="농기계 신고" sub={subOf(s)} onClose={onClose}>
      {!s ? <Loading error={error} /> : !s.filings.length ? <p className="py-6 text-center text-sm text-muted-foreground">신고할 것이 없는 판매예요.</p> : s.filings.map((f) => (
        <section key={f.id} className="rounded-2xl border">
          <button type="button" aria-expanded={now === f.id} onClick={() => setOpen(now === f.id ? "" : f.id)} className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left"><span className="min-w-0 flex-1 font-bold">{f.kind} · {f.machine.model}</span><LeftBadge f={f} /></button>
          {now === f.id && <div className="border-t p-4"><FilingForm key={f.status} f={f} onSaved={(r) => r.status !== "할 일" && saved(f.id)} /></div>}
        </section>
      ))}
    </Frame>
  );
}

/** 5. 전 주인의 면세유 카드 */
export function FuelDialog({ historyId, onClose, onSaved }: SaleStepProps) {
  const { data: s, error } = useSaleClosing(historyId);
  const save = useClosingAction<SaleClosing>("save_sale_closing");
  const put = (machine_id: string, status: string) => save.mutate({ p: { history_id: historyId, part: "fuel", machine_id, status } }, { onSuccess: (r) => { toast.success("적었어요"); if (!(r as SaleClosing).fuel.some((x) => x.status === "pending")) onSaved(); }, onError: (e) => toast.error((e as Error).message) });
  return (
    <Frame title="면세유 카드" sub={subOf(s)} onClose={onClose}>
      {!s ? <Loading error={error} /> : <>
        <p className="text-[15px] leading-relaxed [word-break:keep-all]">중고 기계는 전 주인이 지역농협에서 자기 면세유 카드의 이 기계를 빼야 다음 분이 올릴 수 있어요. 언제까지인지, 무엇이 필요한지는 농협에 확인해 주세요.</p>
        {!s.fuel.length && <p className="py-4 text-center text-sm text-muted-foreground">정리할 중고 기계가 없어요.</p>}
        {s.fuel.map((f) => (
          <section key={f.machine_id} className="space-y-3 rounded-2xl border p-4">
            <div><p className="font-bold">{f.model}</p><p className="text-sm text-muted-foreground">{f.sold ? "이번에 판 중고" : "보상으로 받은 중고"} · 전 주인 {f.owner ?? "모름"}</p></div>
            <div role="radiogroup" aria-label={`${f.model} 면세유 카드`} className="grid grid-cols-3 gap-2">
              {([["pending", "정리 전"], ["done", "뺐어요"], ["na", "해당 없음"]] as const).map(([k, l]) => <Button key={k} role="radio" aria-checked={f.status === k} disabled={save.isPending} variant={f.status === k ? "default" : "outline"} className="h-12 rounded-xl px-1" onClick={() => put(f.machine_id, k)}>{l}</Button>)}
            </div>
          </section>
        ))}
        <p className="text-[13px] text-muted-foreground">산 분이 새로 산 기계를 자기 카드에 올리는 일은 산 분이 농협에서 직접 해요. 알려만 주세요.</p>
      </>}
    </Frame>
  );
}
