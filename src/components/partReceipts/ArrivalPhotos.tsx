import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { db, PHOTO_BUCKET } from "./receiptData";
import { shrinkPhoto } from "@/lib/partHolds";
import { Camera, Loader2 } from "lucide-react";

/** 물건이 들어올 때 찍은 사진: 명세서(입고 대기)에 붙여 둔다 (part-photos/receipts/…) */
export function ArrivalPhotos({ receiptId, paths: initial }: { receiptId: string; paths: string[] }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [paths, setPaths] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data: urls } = useQuery({
    queryKey: ["arrival-photos", paths.join("|")],
    enabled: paths.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
      return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
    },
  });

  const add = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const added: string[] = [];
    try {
      for (const f of files.slice(0, 8)) {
        const path = `receipts/${receiptId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
        const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, await shrinkPhoto(f), { contentType: "image/jpeg" });
        if (up.error) throw new Error(up.error.message);
        added.push(path);
      }
      const next = [...paths, ...added];
      const { error } = await db.from("part_receipts").update({ photo_paths: next }).eq("id", receiptId);
      if (error) throw new Error(error.message);
      setPaths(next);
      qc.invalidateQueries({ queryKey: ["part-receipts"] });
      toast({ title: `입고 사진 ${added.length}장을 붙였어요` });
    } catch (e) {
      if (added.length) await supabase.storage.from(PHOTO_BUCKET).remove(added);
      toast({ title: "사진을 올리지 못했어요", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border p-3 space-y-2">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold flex-1">입고 사진 <span className="font-normal text-muted-foreground">· 물건이 들어온 모습을 찍어 두세요 ({paths.length}장)</span></p>
        <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} 사진 찍기
        </Button>
        <input ref={input} type="file" accept="image/*" capture="environment" multiple className="hidden"
          onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>
      {paths.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {paths.map((p) => (
            <button key={p} type="button" className="h-20 w-20 shrink-0 rounded-xl overflow-hidden border bg-muted" onClick={() => urls?.get(p) && setZoom(urls.get(p)!)}>
              {urls?.get(p) ? <img src={urls.get(p)} alt="입고 사진" className="h-full w-full object-cover" loading="lazy" /> : null}
            </button>
          ))}
        </div>
      )}
      <Dialog open={!!zoom} onOpenChange={(v) => !v && setZoom(null)}>
        <DialogContent className="max-w-3xl p-2">
          <DialogTitle className="sr-only">입고 사진</DialogTitle>
          {zoom && <img src={zoom} alt="입고 사진" className="w-full max-h-[80vh] object-contain rounded-2xl" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
