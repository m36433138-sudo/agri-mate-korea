import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff, Loader2, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { DIAGRAM_BUCKET } from "@/hooks/useDiagrams";
import { deletedAgo, filterTrash, storagePathsToRemove, trashDetail, type DiagramTrashRow } from "@/lib/diagramTrash";

const db = supabase as any;

type Row = DiagramTrashRow & { thumb: string | null };

/** 휴지통 목록 (지울 권한이 있는 사람만 RLS로 읽힌다) */
export function useDiagramTrash(enabled: boolean) {
  return useQuery<Row[]>({
    queryKey: ["diagram-trash"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db.from("diagram_trash")
        .select("id, diagram_id, title, model_name, kind, image_path, hotspots, inbound, estimate_items, deleted_by_name, deleted_at")
        .order("deleted_at", { ascending: false }).limit(500);
      if (error) throw error;
      const rows = (data ?? []) as DiagramTrashRow[];
      // 미리보기: 도면은 작은 그림(thumbs/), 사진은 원본, 앱에 들어 있는 사진은 그대로
      const signPaths = rows.filter((r) => r.image_path && !r.image_path.startsWith("/"))
        .map((r) => (r.kind === "photo" ? r.image_path! : `thumbs/${r.image_path}`));
      const signed = new Map<string, string>();
      if (signPaths.length) {
        const { data: s } = await supabase.storage.from(DIAGRAM_BUCKET).createSignedUrls(signPaths, 3600);
        s?.forEach((x, i) => { if (x.signedUrl) signed.set(signPaths[i], x.signedUrl); });
      }
      return rows.map((r) => ({
        ...r,
        thumb: !r.image_path ? null : r.image_path.startsWith("/") ? r.image_path
          : signed.get(r.kind === "photo" ? r.image_path : `thumbs/${r.image_path}`) ?? null,
      }));
    },
  });
}

/**
 * 부품 도면 휴지통: 지운 도면을 부품 상자·연결째 되살리거나, 관리자는 완전히 지운다(그때만 사진 파일도 지움).
 */
export default function DiagramTrashDialog({ open, onOpenChange, isAdmin }: { open: boolean; onOpenChange: (v: boolean) => void; isAdmin: boolean }) {
  const qc = useQueryClient();
  const { data: rows = [], isLoading } = useDiagramTrash(open);
  const [q, setQ] = useState("");
  const shown = useMemo(() => filterTrash(rows, q), [rows, q]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["diagram-trash"] });
    qc.invalidateQueries({ queryKey: ["diagrams"] });
  };

  const restore = useMutation({
    mutationFn: async (ids: string[]) => {
      let ok = 0;
      const fails: string[] = [];
      for (const id of ids) {
        const { error } = await db.rpc("restore_diagram", { p_trash: id });
        if (error) fails.push(error.message); else ok++;
      }
      return { ok, fails };
    },
    onSuccess: ({ ok, fails }) => {
      if (ok) toast.success(`도면 ${ok}장을 되살렸어요`);
      if (fails.length) toast.error(`${fails.length}장은 못 되살렸어요: ${fails[0]}`);
      refresh();
    },
  });

  const purge = useMutation({
    mutationFn: async (r: Row) => {
      const { data, error } = await db.rpc("purge_diagram", { p_trash: r.id });
      if (error) throw new Error(error.message);
      const paths = storagePathsToRemove(data as string | null);
      if (paths.length) await supabase.storage.from(DIAGRAM_BUCKET).remove(paths);
    },
    onSuccess: () => { toast.success("완전히 지웠어요"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const busy = restore.isPending || purge.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[88vh] flex flex-col p-4 gap-3" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Trash2 className="h-5 w-5 text-primary" />도면 휴지통</DialogTitle>
          <DialogDescription>
            지운 도면은 여기 남아요. 「되살리기」를 누르면 부품 상자와 다른 도면 연결, 견적 연결까지 그대로 돌아와요.
            {isAdmin ? " 「완전 삭제」는 되돌릴 수 없어요." : " 완전 삭제는 관리자만 할 수 있어요."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="도면 이름 · 기종 · 지운 사람" className="pl-9" />
          </div>
          {shown.length > 1 && (
            <Button variant="outline" className="gap-1.5 shrink-0" disabled={busy}
              onClick={async () => { if (await confirmAction(`보이는 도면 ${shown.length}장을 모두 되살릴까요?`)) restore.mutate(shown.map((r) => r.id)); }}>
              <RotateCcw className="h-4 w-4" />모두 되살리기
            </Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-2 min-h-[120px]">
          {isLoading ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2 p-6 justify-center"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground border rounded-xl p-8 text-center">{q.trim() ? "찾는 도면이 휴지통에 없어요." : "휴지통이 비어 있어요."}</p>
          ) : shown.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card p-2">
              <div className="h-16 w-16 shrink-0 rounded-lg overflow-hidden bg-muted flex items-center justify-center">
                {r.thumb ? <img src={r.thumb} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff className="h-5 w-5 text-muted-foreground" />}
              </div>
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-semibold text-sm truncate" title={r.title ?? ""}>{r.title || "(이름 없음)"}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {[r.model_name, r.kind === "photo" ? "기계 사진" : "부품 도면"].filter(Boolean).join(" · ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {deletedAgo(r.deleted_at)} {r.deleted_by_name ?? "누군가"} 지움 · {trashDetail(r)}
                </p>
              </div>
              <div className="flex gap-1 shrink-0 w-full justify-end sm:w-auto">
                <Button size="sm" className="gap-1" disabled={busy} onClick={() => restore.mutate([r.id])}>
                  <RotateCcw className="h-3.5 w-3.5" />되살리기
                </Button>
                {isAdmin && (
                  <Button size="sm" variant="ghost" className="gap-1 text-destructive hover:text-destructive" disabled={busy}
                    onClick={async () => { if (await confirmAction(`「${r.title}」을(를) 완전히 지울까요? 되돌릴 수 없어요.`, "delete")) purge.mutate(r); }}>
                    <Trash2 className="h-3.5 w-3.5" />완전 삭제
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
