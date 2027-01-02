import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import { useToast } from "@/hooks/use-toast";
import { useUserRole } from "@/hooks/useUserRole";
import { cn } from "@/lib/utils";
import { db } from "@/components/partReceipts/receiptData";
import { UPDATE_KINDS, markUpdatesSeen, useAppUpdates, type AppUpdate } from "@/lib/appUpdates";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";

const KIND_STYLE: Record<AppUpdate["kind"], string> = {
  추가: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  개선: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  수정: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  삭제: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
};
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 전산 업데이트 소식: 무엇이 추가·개선·수정·삭제됐는지 모두가 본다 (작성은 관리자) */
export default function AppUpdates() {
  const { isAdmin } = useUserRole();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data = [], isLoading } = useAppUpdates();
  const [kind, setKind] = useState<"전체" | AppUpdate["kind"]>("전체");
  const [edit, setEdit] = useState<Partial<AppUpdate> | null>(null);
  useEffect(() => { markUpdatesSeen(); }, [data.length]);

  const byDate = useMemo(() => {
    const m = new Map<string, AppUpdate[]>();
    for (const u of data.filter((x) => kind === "전체" || x.kind === kind)) m.set(u.published_on, [...(m.get(u.published_on) ?? []), u]);
    return [...m.entries()];
  }, [data, kind]);

  const remove = async (u: AppUpdate) => {
    if (!(await confirmAction(`「${u.title}」 소식을 지울까요?`, "delete"))) return;
    const { error } = await db.from("app_updates").delete().eq("id", u.id);
    if (error) toast({ title: "지우지 못했어요", description: error.message, variant: "destructive" });
    qc.invalidateQueries({ queryKey: ["app-updates"] });
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title="업데이트 소식" sub="전산에 무엇이 새로 생기고, 바뀌고, 없어졌는지"
        actions={isAdmin ? <Button className="h-11 rounded-xl gap-1.5" onClick={() => setEdit({ kind: "추가", published_on: kst() })}><Plus className="h-4 w-4" /> 소식 쓰기</Button> : undefined} />
      <Segmented<"전체" | AppUpdate["kind"]> label="종류" value={kind} onChange={setKind} options={(["전체", ...UPDATE_KINDS] as const).map((k) => ({ value: k, label: k }))} />
      {isLoading ? <Skeleton className="h-40 rounded-3xl" /> : byDate.length === 0 ? (
        <p className="text-sm text-muted-foreground rounded-3xl border border-dashed p-6 text-center">아직 소식이 없어요.</p>
      ) : (
        <ol className="space-y-5">
          {byDate.map(([date, list]) => (
            <li key={date} className="space-y-2">
              <p className="text-sm font-bold text-muted-foreground">{date}</p>
              <ul className="space-y-2">
                {list.map((u) => (
                  <li key={u.id} className="rounded-3xl border border-border/70 bg-card card-shadow p-4 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", KIND_STYLE[u.kind])}>{u.kind}</span>
                      {u.area && <span className="text-xs text-muted-foreground">{u.area}</span>}
                      {isAdmin && (
                        <span className="ml-auto flex gap-1">
                          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEdit(u)} aria-label="고치기"><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(u)} aria-label="지우기"><Trash2 className="h-3.5 w-3.5" /></Button>
                        </span>
                      )}
                    </div>
                    <p className="font-bold">{u.title}</p>
                    {u.body && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{u.body}</p>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {edit && <EditUpdate value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EditUpdate({ value, onClose }: { value: Partial<AppUpdate>; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const row = { kind: f.kind, area: f.area?.trim() || null, title: f.title?.trim(), body: f.body?.trim() || null, published_on: f.published_on || kst() };
    const { error } = f.id ? await db.from("app_updates").update(row).eq("id", f.id) : await db.from("app_updates").insert(row);
    setBusy(false);
    if (error) { toast({ title: "저장하지 못했어요", description: error.message, variant: "destructive" }); return; }
    qc.invalidateQueries({ queryKey: ["app-updates"] });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Megaphone className="h-5 w-5 text-primary" /> {f.id ? "소식 고치기" : "소식 쓰기"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {UPDATE_KINDS.map((k) => (
              <button key={k} type="button" onClick={() => setF({ ...f, kind: k })} className={cn("rounded-full border px-3 py-1.5 text-sm", f.kind === k ? "bg-primary text-primary-foreground border-primary" : "bg-card")}>{k}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5"><Label>메뉴(영역)</Label><Input value={f.area ?? ""} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="예: 부품관리" /></div>
            <div className="space-y-1.5"><Label>날짜</Label><Input type="date" value={f.published_on ?? ""} onChange={(e) => setF({ ...f, published_on: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>제목</Label><Input value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="예: 품번 변경 확인" /></div>
          <div className="space-y-1.5"><Label>내용</Label><Textarea rows={5} value={f.body ?? ""} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="무엇이 바뀌었고 어떻게 쓰는지" /></div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>취소</Button>
          <Button onClick={save} disabled={busy || !f.title?.trim() || !f.kind}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
