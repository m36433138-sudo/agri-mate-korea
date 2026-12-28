/** 급여를 볼 사람 (주인만). 관리자라고 저절로 보이지 않는다 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { callRpc } from "@/lib/callRpc";
import { atText } from "@/lib/payroll";
import { Card, Chip, Field, Note, selectClass } from "./PayParts";
import { PAY_KEY, useCall, type ViewerList } from "./payrollData";

type Level = "view" | "edit" | "owner";
const LEVELS: { v: Level; t: string; d: string }[] = [
  { v: "view", t: "보기만", d: "모든 사람의 급여를 볼 수 있어요. 고치지는 못해요." }, { v: "edit", t: "보고 고치기", d: "계산·확정·명세서 보내기까지 해요." }, { v: "owner", t: "주인", d: "급여를 볼 사람까지 정해요." },
];
const nameOf = (l: Level) => LEVELS.find((x) => x.v === l)!.t;

export function Viewers() {
  const qc = useQueryClient(), key = [...PAY_KEY, "viewers"];
  const { data: s, error } = useQuery({ queryKey: key, queryFn: () => callRpc<ViewerList>("payroll_viewer_list") });
  const call = useCall<ViewerList>("set_payroll_viewer"), [who, setWho] = useState(""), [level, setLevel] = useState<Level>("edit"), [ask, setAsk] = useState<{ id: string; name: string; level: Level | null; now: Level | null } | null>(null);
  if (error) return <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card>;
  if (!s) return <Skeleton className="h-72 rounded-3xl" />;
  const go = () => ask && call.mutate({ p_user: ask.id, p_level: ask.level }, { onSuccess: (r) => { qc.setQueryData(key, r); toast.success(ask.level ? `${ask.name}님: ${nameOf(ask.level)}` : `${ask.name}님을 뺐어요`); setAsk(null); setWho(""); } });
  return (
    <div className="space-y-4">
      <Card><h2 className="text-lg font-bold">급여를 볼 수 있는 사람 {s.viewers.length}명</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground [word-break:keep-all]">관리자라도 여기 없으면 급여가 보이지 않아요. 직원은 누구나 자기 명세서만 봐요.</p>
        <ul className="mt-3 divide-y rounded-2xl border">{s.viewers.map((v) => (
          <li key={v.user_id} className="flex min-h-16 items-center gap-2 px-3.5 py-2"><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{v.name}{v.me && <Chip tone="blue">나</Chip>}{!v.staff && <Chip tone="red">퇴사 · 못 봄</Chip>}</span><span className="block text-[13px] text-muted-foreground">{v.added_by ? `${v.added_by} · ` : ""}{atText(v.added_at)}</span></span>
            <select aria-label={`${v.name} 볼 수 있는 정도`} value={v.level} disabled={call.isPending} onChange={(e) => setAsk({ id: v.user_id, name: v.name, level: e.target.value as Level, now: v.level })} className="h-11 rounded-xl border border-input bg-background px-2 text-sm">{LEVELS.map((l) => <option key={l.v} value={l.v}>{l.t}</option>)}</select>
            <Button variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground" aria-label={`${v.name} 빼기`} disabled={call.isPending} onClick={() => setAsk({ id: v.user_id, name: v.name, level: null, now: v.level })}><Trash2 className="h-4 w-4" /></Button></li>))}</ul>
      </Card>
      <Card><h3 className="text-[17px] font-bold">사람 더하기</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="누구"><select value={who} onChange={(e) => setWho(e.target.value)} className={selectClass}><option value="">골라 주세요</option>{s.staff.map((x) => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}</select></Field>
          <Field label="어디까지" hint={LEVELS.find((l) => l.v === level)!.d}><select value={level} onChange={(e) => setLevel(e.target.value as Level)} className={selectClass}>{LEVELS.map((l) => <option key={l.v} value={l.v}>{l.t}</option>)}</select></Field></div>
        <Button className="mt-4 h-12 w-full gap-2 rounded-2xl text-base font-bold sm:w-auto sm:px-6" disabled={!who || call.isPending} onClick={() => setAsk({ id: who, name: s.staff.find((x) => x.user_id === who)!.name, level, now: null })}><UserPlus className="h-5 w-5" />더하기</Button>
      </Card>
      <Card><h3 className="text-[17px] font-bold">기록</h3><p className="mt-1 text-sm text-muted-foreground">누가 무엇을 했는지 최근 100건이에요. 금액은 적지 않아요.</p>
        <ul className="mt-3 max-h-96 divide-y overflow-y-auto rounded-2xl border">{s.log.map((g, i) => <li key={i} className="px-3.5 py-2.5 text-sm"><span className="font-semibold">{g.action}</span>{g.employee && ` · ${g.employee}`} <span className="text-muted-foreground">{g.who} · {atText(g.at)}</span>{g.note && <span className="block text-muted-foreground">{g.note}</span>}</li>)}{!s.log.length && <li className="px-3.5 py-3 text-sm text-muted-foreground">아직 기록이 없어요.</li>}</ul></Card>
      <AlertDialog open={!!ask} onOpenChange={(v) => !v && setAsk(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{ask?.level ? `${ask.name}님을 「${nameOf(ask.level)}」로 할까요?` : `${ask?.name}님을 뺄까요?`}</AlertDialogTitle><AlertDialogDescription>{ask?.level ? `${LEVELS.find((l) => l.v === ask.level)!.d} 직원 모두의 월급이 보이게 되니 꼭 필요한 사람만 넣어 주세요.` : "지금부터 급여 화면이 보이지 않아요. 자기 명세서는 그대로 볼 수 있어요."}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>그만두기</AlertDialogCancel><AlertDialogAction disabled={call.isPending} onClick={go}>{ask?.level ? "네, 할게요" : "빼기"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <Note>돈이 걸린 일이라 두 사람이 나눠 보면 좋아요. 한 사람이 계산하고, 다른 사람이 확정해요.</Note>
    </div>
  );
}
