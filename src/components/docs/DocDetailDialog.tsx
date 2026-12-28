import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Pencil, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ReasonDialog } from "@/components/flow/ReasonDialog";
import { callRpc } from "@/lib/callRpc";
import { kstYmd, docState, koTime, whoSees, ymd, type DocsHome } from "@/lib/documents";
import { Chip, DocDialog, FileView, Note, State } from "./DocParts";
import { DocFormDialog } from "./DocFormDialog";
import { dropFiles, invalidateDocs, useCompanyDoc, useDocCall } from "./docsData";

/** 서류 한 장: 파일 · 끝나는 날 · 바꾸기 · 끝난 서류로 · 기록 */
export function DocDetailDialog({ id, home, onClose, onOpen }: { id: string; home: DocsHome | null; onClose: () => void; onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const { data, error } = useCompanyDoc(id);
  const [mode, setMode] = useState<null | "edit" | "renew" | "close" | "delete">(null);
  const closing = useDocCall("close_company_document");
  const [busy, setBusy] = useState(false);
  if (error) return <DocDialog title="서류" onClose={onClose}><p className="py-8 text-center text-sm text-destructive">{(error as Error).message}</p></DocDialog>;
  if (!data) return <DocDialog title="서류" onClose={onClose}><Skeleton className="h-64 rounded-2xl" /></DocDialog>;
  const d = data.doc, today = home?.today ?? new Date().toISOString().slice(0, 10), st = docState(d, today), can = d.level === "manage" && !!home;
  if (mode === "edit" && home) return <DocFormDialog home={home} edit={d} files={data.files} onClose={() => setMode(null)} onSaved={() => setMode(null)} />;
  if (mode === "renew" && home) return <DocFormDialog home={home} replaces={d} onClose={() => setMode(null)} onSaved={(n) => { setMode(null); onOpen(n); }} />;
  const remove = async (reason: string) => {
    setBusy(true);
    try {
      const r = await callRpc<{ paths: string[] }>("delete_company_document", { p_id: id, p_reason: reason });
      const ok = await dropFiles(r.paths);
      onClose(); invalidateDocs(qc);
      toast.success("지웠어요", ok ? undefined : { description: "파일은 「개인정보 정리」의 주인 없는 파일에서 지워 주세요" });
    } catch (e) { toast.error("지우지 못했어요", { description: (e as Error).message }); } finally { setBusy(false); }
  };
  const info: [string, string | null | undefined][] = [["종류", d.kind_title], ["누구", d.employee_name], ["차", d.vehicle_name], ["상대", d.party], ["지점", d.branch], ["시작한 날", ymd(d.issued_on)], ["끝나는 날", d.valid_until ? ymd(d.valid_until) : d.no_expiry ? "없어요" : ""], ["메모", d.note], ["보는 사람", d.level === "self" ? null : whoSees({ who: d.pay ? "pay" : d.employee_id ? "staff" : "office" }, d.secret)], ["넣은 사람", d.created_by_name && `${d.created_by_name} · ${kstYmd(d.created_at)}`],
    ["보관", d.keep_until ? `${ymd(d.keep_until)}까지 · ${d.keep_basis}` : [d.keep_basis, d.keep_checked].filter(Boolean).join(" · ")]];
  return (
    <DocDialog title={d.title} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-1.5"><State label={st.label} tone={st.tone} />{d.secret && <Chip>관리자만</Chip>}{d.legal_hold && <Chip tone="red">지우지 않기</Chip>}</div>
      {d.closed_on && <Note>{ymd(d.closed_on)}에 끝난 서류예요{d.close_reason ? ` (${d.close_reason})` : ""}.{d.next_id && <> <button type="button" className="font-semibold underline underline-offset-4" onClick={() => onOpen(d.next_id!)}>새 서류 보기</button></>}</Note>}
      {!d.closed_on && can && (st.key === "late" || st.key === "soon") && <Button className="h-[52px] w-full gap-2 rounded-2xl text-base font-bold" onClick={() => setMode("renew")}><RefreshCw className="h-5 w-5" />새 서류로 바꾸기</Button>}
      <FileView files={data.files} />
      <dl className="divide-y rounded-2xl border px-3.5 text-sm">{info.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex gap-3 py-2.5"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 whitespace-pre-wrap [word-break:keep-all] [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
      {d.replaces && <Button variant="ghost" className="h-11" onClick={() => onOpen(d.replaces!)}>지난 서류 보기</Button>}
      {can && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => setMode("edit")}><Pencil className="h-4 w-4" />고치기</Button>
          {!d.closed_on && st.key !== "late" && st.key !== "soon" && <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => setMode("renew")}><RefreshCw className="h-4 w-4" />새 서류로 바꾸기</Button>}
          {!d.closed_on ? <Button variant="outline" className="h-11 gap-1.5 rounded-xl" onClick={() => setMode("close")}><Archive className="h-4 w-4" />끝난 서류로</Button>
            : !d.next_id && <Button variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={closing.isPending} onClick={() => closing.mutate({ p_id: id, p_on: null, p_reason: null, p_reopen: true }, { onSuccess: () => toast.success("다시 쓰는 서류로 바꿨어요") })}><RotateCcw className="h-4 w-4" />다시 쓰기</Button>}
          {(d.mine_fresh || (home?.admin && !d.keep_reason)) && !d.legal_hold && <Button variant="outline" className="h-11 gap-1.5 rounded-xl text-destructive" onClick={() => setMode("delete")}><Trash2 className="h-4 w-4" />{d.mine_fresh ? "잘못 올렸어요" : "지우기"}</Button>}
        </div>
      )}
      {can && d.keep_reason && !d.mine_fresh && <p className="text-xs text-muted-foreground [word-break:keep-all]">지금은 지울 수 없어요. {d.keep_reason}</p>}
      {data.log.length > 0 && (
        <details className="rounded-2xl border px-3.5 py-2"><summary className="min-h-10 cursor-pointer content-center text-sm font-semibold">기록 {data.log.length}개</summary>
          <ul className="space-y-1.5 pb-2 text-[13px]">{data.log.map((l, i) => <li key={i} className="[word-break:keep-all]"><b>{l.action}</b> {l.by} · {koTime(l.at)}{l.detail && <span className="block text-muted-foreground">{l.detail}</span>}</li>)}</ul></details>
      )}
      {mode === "close" && <ReasonDialog title="끝난 서류로 넘길까요?" hint="지우지 않고 「끝난 서류」에 남아요. 언제든 되돌릴 수 있어요." label="까닭 (예: 계약이 끝남)" button="끝난 서류로" busy={closing.isPending} onClose={() => setMode(null)} onSubmit={(r) => closing.mutate({ p_id: id, p_on: today, p_reason: r }, { onSuccess: () => { setMode(null); toast.success("끝난 서류로 넘겼어요"); } })} />}
      {mode === "delete" && <ReasonDialog title="이 서류를 지울까요?" hint="파일까지 지워지고 휴지통에도 남지 않아요. 되살릴 수 없어요." label="지우는 까닭" button="지우기" busy={busy} onClose={() => setMode(null)} onSubmit={(r) => void remove(r)} />}
    </DocDialog>
  );
}
