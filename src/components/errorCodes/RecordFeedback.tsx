import { confirmAction } from "@/components/ui/confirmAction";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { MessageSquare, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";

const db = supabase as any;

export type EcComment = { id: string; record_id: string; user_id: string; author_name: string | null; body: string; created_at: string };
export type EcFeedback = { up: number; down: number; mine: boolean | null; comments: EcComment[] };
const EMPTY: EcFeedback = { up: 0, down: 0, mine: null, comments: [] };

/** 보이는 에러코드 기록들의 「도움 됐어요/안 됐어요」와 댓글을 한 번에 읽는다 */
export function useRecordFeedback(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["ec-feedback", sorted.join(",")],
    enabled: sorted.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      const me = auth.user?.id ?? null;
      const out = new Map<string, EcFeedback>();
      const get = (id: string) => { if (!out.has(id)) out.set(id, { up: 0, down: 0, mine: null, comments: [] }); return out.get(id)!; };
      for (let i = 0; i < sorted.length; i += 200) {
        const chunk = sorted.slice(i, i + 200);
        const [v, c] = await Promise.all([
          db.from("error_code_votes").select("record_id, user_id, helpful").in("record_id", chunk),
          db.from("error_code_comments").select("*").in("record_id", chunk).order("created_at"),
        ]);
        if (v.error) throw new Error(v.error.message);
        if (c.error) throw new Error(c.error.message);
        (v.data ?? []).forEach((x: { record_id: string; user_id: string; helpful: boolean }) => {
          const f = get(x.record_id);
          if (x.helpful) f.up++; else f.down++;
          if (x.user_id === me) f.mine = x.helpful;
        });
        (c.data ?? []).forEach((x: EcComment) => get(x.record_id).comments.push(x));
      }
      return { me, map: out };
    },
  });
}

/** 기록 아래: 도움 됐어요 / 안 됐어요, 댓글 */
export function RecordFeedback({ recordId, data }: { recordId: string; data?: { me: string | null; map: Map<string, EcFeedback> } }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fb = data?.map.get(recordId) ?? EMPTY;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["ec-feedback"] });
  const fail = (e: Error) => toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" });

  const vote = useMutation({
    mutationFn: async (helpful: boolean) => {
      if (!data?.me) throw new Error("로그인이 필요해요");
      const r = fb.mine === helpful
        ? await db.from("error_code_votes").delete().eq("record_id", recordId).eq("user_id", data.me)
        : await db.from("error_code_votes").upsert({ record_id: recordId, user_id: data.me, helpful }, { onConflict: "record_id,user_id" });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: refresh, onError: fail,
  });
  const add = useMutation({
    mutationFn: async () => {
      const body = text.trim();
      if (!body) return;
      const { error } = await db.from("error_code_comments").insert({ record_id: recordId, body });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { setText(""); refresh(); }, onError: fail,
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("error_code_comments").delete().eq("id", id); if (error) throw new Error(error.message); },
    onSuccess: refresh, onError: fail,
  });

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => vote.mutate(true)} disabled={vote.isPending}
          className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold", fb.mine === true ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40" : "text-muted-foreground hover:bg-muted")}>
          <ThumbsUp className="h-3.5 w-3.5" /> 도움 됐어요 {fb.up > 0 && fb.up}
        </button>
        <button type="button" onClick={() => vote.mutate(false)} disabled={vote.isPending}
          className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold", fb.mine === false ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40" : "text-muted-foreground hover:bg-muted")}>
          <ThumbsDown className="h-3.5 w-3.5" /> 안 됐어요 {fb.down > 0 && fb.down}
        </button>
        <button type="button" onClick={() => setOpen((v) => !v)}
          className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold", open ? "bg-primary/10 text-primary border-primary/40" : "text-muted-foreground hover:bg-muted")}>
          <MessageSquare className="h-3.5 w-3.5" /> 댓글 {fb.comments.length > 0 && fb.comments.length}
        </button>
      </div>
      {open && (
        <div className="rounded-xl bg-muted/40 p-2.5 space-y-2">
          {fb.comments.length === 0 && <p className="text-xs text-muted-foreground">아직 댓글이 없어요. 해 보니 어땠는지 남겨 주세요.</p>}
          {fb.comments.map((c) => (
            <div key={c.id} className="text-sm">
              <span className="font-semibold">{c.author_name ?? "직원"}</span>
              <span className="ml-1.5 text-[11px] text-muted-foreground">{new Date(c.created_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
              {c.user_id === data?.me && (
                <button type="button" className="ml-1 align-middle text-muted-foreground hover:text-destructive" aria-label="댓글 지우기"
                  onClick={async () => { if (await confirmAction("이 댓글을 지울까요?", "delete")) del.mutate(c.id); }}><Trash2 className="inline h-3 w-3" /></button>
              )}
              <p className="whitespace-pre-wrap break-words">{c.body}</p>
            </div>
          ))}
          <div className="flex gap-1.5">
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 커넥터 청소만으로는 다시 떴어요. 센서 교체로 해결" className="h-9 text-sm"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) add.mutate(); }} maxLength={2000} />
            <Button size="sm" className="h-9" disabled={!text.trim() || add.isPending} onClick={() => add.mutate()}>등록</Button>
          </div>
        </div>
      )}
    </div>
  );
}
