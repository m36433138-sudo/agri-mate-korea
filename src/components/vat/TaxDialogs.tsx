import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Chip, MoneyInput } from "@/components/bank/BankParts";
import { Note } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { isHint } from "@/lib/callRpc";
import { todayKst } from "@/lib/kstDate";
import { flagsToSave, ruleIsOn, rulesFor, type TaxCompany, type TaxItem, type TaxState } from "@/lib/taxCalendar";
import { md, useVatSave, won } from "./vatData";

const shell = `sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`;
const STATE_HINT: Record<TaxState, string> = { "할 일": "아직 안 했어요", "자료 보냄": "세무사에게 자료를 보냈어요", 신고됨: "세무사가 신고했어요. 낼 돈은 아직이에요", 냄: "낼 돈까지 다 냈어요(돌려받을 돈이면 신고만 해도 끝)", "해당 없음": "이번에는 안 해도 돼요" };

/** 기한 하나에 상태와 금액 적기. item 이 없으면 직접 넣는 기한 */
export function TaxTaskDialog({ item, companies, onClose, onSaved, force }: { item: TaxItem | null; companies: TaxCompany[]; onClose: () => void; onSaved?: () => void; /** 처음부터 고른 상태 */ force?: TaxState }) {
  const custom = !item || item.rule_key === "custom";
  const save = useVatSave<{ p: unknown }>("save_tax_task"), del = useVatSave<{ p_id: string }>("delete_tax_task");
  const [title, setTitle] = useState(item?.title ?? "");
  const [due, setDue] = useState(item?.due_on ?? "");
  const [company, setCompany] = useState<string | null>(item?.company_id ?? null);
  const [state, setState] = useState<TaxState>(force ?? item?.state ?? "할 일");
  const [back, setBack] = useState((item?.amount ?? 0) < 0);
  const [amount, setAmount] = useState(item?.amount ? Math.abs(item.amount).toLocaleString("ko-KR") : "");
  const [on, setOn] = useState(item?.done_on ?? todayKst());
  const [memo, setMemo] = useState(item?.memo ?? "");
  const pay = item ? item.pay : true, filed = state === "신고됨" || state === "냄", no = Number(amount.replace(/,/g, "")) || 0;
  const problems = [...(custom && !title.trim() ? ["무슨 일인지 적어 주세요"] : []), ...(custom && !due ? ["언제까지인지 골라 주세요"] : []), ...(filed && pay && !custom && !amount ? ["신고한 금액을 적어 주세요. 낼 돈이 없으면 0을 적어 주세요"] : []), ...(filed && !on ? ["날짜를 골라 주세요"] : [])];
  const submit = () => save.mutate({ p: {
    company_id: company, rule_key: item?.rule_key ?? "custom", ...(item ? { period_key: item.period_key } : {}), state, amount: amount ? (back ? -no : no) : null, done_on: filed ? on : null, memo: memo.trim() || null, updated_at: item?.updated_at ?? null,
    ...(custom ? { title: title.trim(), due_on: due } : {}),
  } }, {
    onSuccess: () => { toast.success("적었어요"); (onSaved ?? onClose)(); },
    onError: (e) => toast.error(isHint(e, "tax_changed") ? "그 사이 다른 사람이 고쳤어요. 닫고 다시 열어 주세요" : (e as Error).message),
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={item ? "신고·납부 적기" : "기한 직접 넣기"} onClose={onClose} onSave={submit} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 space-y-5 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          {custom ? (
            <>
              <DialogDescription className="text-xs">직접 넣는 기한이에요. 금액이나 사람 이름은 제목에 적지 말아 주세요.</DialogDescription>
              <div className="space-y-1.5"><Label>무슨 일이에요?</Label><Input className="h-11" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 세무사와 결산 이야기" /></div>
              <div className="space-y-1.5"><Label>언제까지</Label><Input type="date" className="h-11 w-44" value={due} onChange={(e) => setDue(e.target.value)} aria-label="기한" /></div>
              <div className="space-y-1.5"><Label>사업자</Label><div className="flex flex-wrap gap-1.5"><Chip on={!company} onClick={() => setCompany(null)}>공통</Chip>{companies.map((c) => <Chip key={c.id} on={company === c.id} onClick={() => setCompany(c.id)}>{c.name}</Chip>)}</div></div>
            </>
          ) : (
            <div className="rounded-2xl bg-muted/50 px-3 py-2.5">
              <p className="font-semibold">{item!.title}</p>
              <DialogDescription className="text-xs">{companies.find((c) => c.id === item!.company_id)?.name ?? "우리 회사 공통"} · {md(item!.due_on)}까지</DialogDescription>
              {item!.note && <p className="mt-1 text-xs text-muted-foreground">{item!.note}</p>}
              {item!.hint != null && <p className="mt-1 text-xs text-muted-foreground">참고: 급여에서 떼어 둔 세금 {won(item!.hint)}</p>}
              {item!.paid > 0 && <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">통장에서 나간 돈 {won(item!.paid)}과 이어졌어요</p>}
            </div>
          )}
          <div className="space-y-2">
            <Label>어디까지 했어요?</Label>
            <div className="flex flex-wrap gap-1.5">{(["할 일", "자료 보냄", "신고됨", "냄", "해당 없음"] as const).filter((s) => pay || s !== "냄").map((s) => <Chip key={s} on={state === s} onClick={() => setState(s)}>{!pay && s === "신고됨" ? "제출함" : s}</Chip>)}</div>
            <p className="text-xs text-muted-foreground">{!pay && state === "신고됨" ? "자료를 냈어요" : STATE_HINT[state]}</p>
          </div>
          {filed && pay && (
            <div className="space-y-2">
              <Label>세무사가 알려 준 금액</Label>
              <div className="flex gap-1.5"><Chip on={!back} onClick={() => setBack(false)}>낼 돈</Chip><Chip on={back} onClick={() => setBack(true)}>돌려받을 돈</Chip></div>
              <MoneyInput label="금액" className="h-12 text-lg font-bold" value={amount} onChange={setAmount} />
              {!back && no > 0 && <p className="text-xs text-muted-foreground">통장에서 이 금액이 나가면 통장 정리에서 이 세금과 이을 수 있어요.</p>}
            </div>
          )}
          {filed && <div className="space-y-1.5"><Label>{state === "냄" ? "낸 날" : "신고한 날"}</Label><Input type="date" className="h-11 w-44" value={on} max={todayKst()} onChange={(e) => setOn(e.target.value)} aria-label="한 날" /></div>}
          <div className="space-y-1.5"><Label>메모</Label><Textarea rows={2} maxLength={300} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="안 적어도 돼요" /></div>
          {item?.updated_by_name && <p className="text-xs text-muted-foreground">마지막으로 적은 사람: {item.updated_by_name}</p>}
          {custom && item?.id && <Button type="button" variant="outline" className="h-11 rounded-xl text-destructive" disabled={del.isPending} onClick={async () => { if (await confirmAction("이 기한을 지울까요?", "delete")) del.mutate({ p_id: item.id! }, { onSuccess: () => { toast.success("지웠어요"); onClose(); }, onError: (e) => toast.error((e as Error).message) }); }}>이 기한 지우기</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 사업자마다 어떤 신고가 해당되는지. 모르면 세무사에게 물어보고 고른다 */
export function TaxProfileDialog({ companies, can, onClose }: { companies: TaxCompany[]; can: boolean; onClose: () => void }) {
  const [id, setId] = useState(companies[0]?.id ?? "");
  const [edits, setEdits] = useState<Record<string, TaxCompany>>({});
  const save = useVatSave<{ p: unknown }>("save_tax_profile");
  const c = edits[id] ?? companies.find((x) => x.id === id);
  const put = (p: Partial<TaxCompany>) => c && can && setEdits({ ...edits, [id]: { ...c, ...p } });
  const submit = async () => {
    try {
      for (const e of Object.values(edits)) await save.mutateAsync({ p: { company_id: e.id, vat_prelim: e.vat_prelim, withholding: e.withholding, sincere: e.sincere, flags: flagsToSave(e.flags) } });
      toast.success("세무 달력을 맞췄어요"); onClose();
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="해당되는 일" onClose={onClose} onSave={() => void submit()} saving={save.isPending} saveDisabled={!can || !Object.keys(edits).length} blockedReasons={[can ? "바꾼 것이 없어요" : "볼 수만 있어요. 고치는 권한은 관리자에게 물어봐 주세요"]} />
        <div className={`flex-1 space-y-5 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs">사업자마다 달라요. 모르는 것은 「모름」으로 두고 세무사에게 물어보면 돼요.</DialogDescription>
          <div className="flex flex-wrap gap-1.5">{companies.map((x) => <Chip key={x.id} on={x.id === id} onClick={() => setId(x.id)}>{x.name}</Chip>)}</div>
          {c && (
            <>
              <div className="space-y-2"><Label>4월·10월 부가세는 어떻게 내요?</Label>
                <div className="flex flex-wrap gap-1.5">{(["예정신고", "예정고지", "모름"] as const).map((v) => <Chip key={v} on={c.vat_prelim === v} onClick={() => put({ vat_prelim: v })}>{v === "예정신고" ? "직접 신고" : v === "예정고지" ? "고지서로 냄" : v}</Chip>)}</div></div>
              <div className="space-y-2"><Label>월급에서 뗀 세금(원천세)은 언제 내요?</Label>
                <div className="flex flex-wrap gap-1.5">{(["매월", "반기", "모름"] as const).map((v) => <Chip key={v} on={c.withholding === v} onClick={() => put({ withholding: v })}>{v === "매월" ? "매달" : v === "반기" ? "반기마다" : v}</Chip>)}</div></div>
              <div className="space-y-2"><Label>성실신고 확인 대상이에요?</Label>
                <div className="flex flex-wrap gap-1.5">{([[true, "네"], [false, "아니요"], [null, "모름"]] as const).map(([v, l]) => <Chip key={l} on={c.sincere === v} onClick={() => put({ sincere: v })}>{l}</Chip>)}</div>
                <p className="text-xs text-muted-foreground">맞으면 법인세나 종합소득세 기한이 한 달 늦어져요.</p></div>
              <div className="space-y-1.5"><Label>달력에 보일 일</Label>
                <div className="divide-y rounded-2xl border">{rulesFor(c).map((r) => (
                  <label key={r.key} className="flex min-h-12 items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{r.label}</span><span className="block text-xs text-muted-foreground">{r.when}</span></span>
                    <Switch checked={ruleIsOn(c, r.key)} disabled={!can} onCheckedChange={(v) => put({ flags: { ...c.flags, [r.key]: v } })} aria-label={r.label} /></label>
                ))}</div></div>
              {c.by && <p className="text-xs text-muted-foreground">마지막으로 고친 사람: {c.by}</p>}
            </>
          )}
          <Note>법인과 개인사업자가 하는 신고가 달라서 목록도 달라요. 사업자 구분은 「사업자 관리」에서 고쳐요.</Note>
        </div>
      </DialogContent>
    </Dialog>
  );
}
