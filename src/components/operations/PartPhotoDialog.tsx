import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, CheckCircle2, ImagePlus, Loader2, Minus, Plus, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/functionError";
import { toJpegDataUrl } from "@/lib/photoPartFinder";
import { fetchPartPrices } from "@/lib/diagramInventory";
import { addLabelRead, chosenParts, type LabelRead, type PhotoPart } from "@/lib/photoParts";
import { cn } from "@/lib/utils";

export type PhotoPartLine = { part_code: string; part_name: string; quantity: number; unit_price: number };
type Shot = { id: string; url: string; status: "reading" | "ok" | "error"; found: number; error?: string };

const MAX_SHOTS = 8;
const won = (n: number) => `${n.toLocaleString()}원`;

/**
 * 사진으로 부품 넣기: 부품·포장지 라벨 사진을 여러 장 올리면 사진마다 부품번호를 읽어(read-part-label)
 * 재고·도면에서 찾은 번호를 한 목록으로 모은다. 직원이 고르고 수량을 맞춘 뒤 「넣기」를 눌러야 들어간다.
 */
export function PartPhotoDialog({ open, onOpenChange, initialFiles, existingCodes, onAdd, target }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** 열면서 바로 읽을 사진 (홈·내 업무에서 이미 찍은 사진) */
  initialFiles?: File[] | null;
  /** 이 작업에 이미 넣은 부품 번호 (기본으로 안 고름) */
  existingCodes: string[];
  onAdd: (parts: PhotoPartLine[]) => Promise<void>;
  /** 어디에 넣는지 (창 위에 보임) */
  target?: string;
}) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [list, setList] = useState<PhotoPart[]>([]);
  const [prices, setPrices] = useState<Map<string, number | null>>(new Map());
  const [adding, setAdding] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const usedInitial = useRef<File[] | null>(null);
  const existingRef = useRef(existingCodes);
  existingRef.current = existingCodes;

  // 닫으면 비운다 (사진 미리보기 주소도 정리)
  useEffect(() => {
    if (open) return;
    setShots((s) => { s.forEach((x) => URL.revokeObjectURL(x.url)); return []; });
    setList([]);
    setPrices(new Map());
    usedInitial.current = null;
  }, [open]);

  const readOne = async (file: File, id: string) => {
    try {
      const image = await toJpegDataUrl(file);
      const { data, error } = await supabase.functions.invoke("read-part-label", { body: { image } });
      if (error) throw new Error(await functionErrorMessage(error, "사진을 읽지 못했어요"));
      if (data?.error) throw new Error(data.error);
      const read = data as LabelRead;
      setList((l) => addLabelRead(l, read, existingRef.current));
      setShots((s) => s.map((x) => (x.id === id ? { ...x, status: "ok", found: read.codes.length } : x)));
      const codes = [...new Set(read.matches.map((m) => m.part_code))];
      if (codes.length) {
        const got = await fetchPartPrices(codes).catch(() => new Map());
        setPrices((p) => { const n = new Map(p); for (const [c, v] of got) n.set(c, v?.price ?? null); return n; });
      }
    } catch (e) {
      setShots((s) => s.map((x) => (x.id === id ? { ...x, status: "error", error: (e as Error).message } : x)));
    }
  };

  const addFiles = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length < files.length) toast.error("사진(JPG·PNG)만 읽을 수 있어요");
    const room = MAX_SHOTS - shots.length;
    if (imgs.length > room) toast.error(`한 번에 ${MAX_SHOTS}장까지예요. 넣고 나서 더 찍어 주세요.`);
    const take = imgs.slice(0, Math.max(0, room)).map((f) => ({ f, id: crypto.randomUUID() }));
    if (!take.length) return;
    setShots((s) => [...s, ...take.map(({ f, id }) => ({ id, url: URL.createObjectURL(f), status: "reading" as const, found: 0 }))]);
    // 두 장씩 나눠 읽는다 (한꺼번에 보내면 느려지고 한도에 걸린다)
    for (let i = 0; i < take.length; i += 2) await Promise.all(take.slice(i, i + 2).map(({ f, id }) => readOne(f, id)));
  };

  useEffect(() => {
    if (!open || !initialFiles?.length || usedInitial.current === initialFiles) return;
    usedInitial.current = initialFiles;
    void addFiles(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFiles]);

  const reading = shots.some((s) => s.status === "reading");
  const chosen = chosenParts(list, prices);
  const total = chosen.reduce((s, p) => s + p.quantity * p.unit_price, 0);
  const patch = (key: string, p: Partial<PhotoPart>) => setList((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const submit = async () => {
    if (!chosen.length) return;
    setAdding(true);
    try {
      await onAdd(chosen);
      onOpenChange(false);
    } catch (e) {
      toast.error(`부품을 넣지 못했어요: ${(e as Error).message}`);
    } finally {
      setAdding(false);
    }
  };

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) void addFiles(files);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !adding && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>사진으로 부품 넣기</DialogTitle>
          <DialogDescription className="text-xs">
            {target && <span className="block font-semibold text-foreground">{target}</span>}
            부품이나 포장지의 번호 라벨이 잘 보이게 찍어 주세요. 여러 장 한꺼번에 올려도 돼요. 읽은 번호를 확인하고 「넣기」를 눌러야 들어가요.
          </DialogDescription>
        </DialogHeader>

        <input ref={cameraRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onPicked} />
        <input ref={pickRef} type="file" accept="image/*" multiple className="hidden" onChange={onPicked} />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-11 gap-1.5" onClick={() => cameraRef.current?.click()} disabled={shots.length >= MAX_SHOTS}><Camera className="h-4 w-4" />사진 찍기</Button>
          <Button variant="outline" className="h-11 gap-1.5" onClick={() => pickRef.current?.click()} disabled={shots.length >= MAX_SHOTS}><ImagePlus className="h-4 w-4" />사진 고르기</Button>
        </div>

        {shots.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {shots.map((s) => (
              <div key={s.id} className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border bg-muted" title={s.error}>
                <img src={s.url} alt="" className="h-full w-full object-cover" />
                <span className={cn("absolute inset-x-0 bottom-0 px-1 py-0.5 text-center text-[10px] font-semibold text-white",
                  s.status === "reading" ? "bg-black/60" : s.status === "error" ? "bg-red-600/90" : s.found ? "bg-emerald-600/90" : "bg-amber-600/90")}>
                  {s.status === "reading" ? <Loader2 className="mx-auto h-3 w-3 animate-spin" /> : s.status === "error" ? "실패" : s.found ? `${s.found}개` : "못 읽음"}
                </span>
              </div>
            ))}
          </div>
        )}
        {shots.some((s) => s.status === "error") && (
          <p className="text-xs text-red-600 dark:text-red-400">{shots.find((s) => s.status === "error")?.error}</p>
        )}

        {list.length > 0 ? (
          <ul className="divide-y rounded-xl border">
            {list.map((p) => (
              <li key={p.key} className={cn("flex items-center gap-2 px-3 py-2", !p.checked && "bg-muted/30")}>
                <Checkbox checked={p.checked} onCheckedChange={(v) => patch(p.key, { checked: !!v })} aria-label={`${p.code} 넣기`} />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-sm font-semibold break-all">{p.code}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {p.name ?? "재고·도면에 없는 번호"}
                    {p.source && <span className="ml-1">· {p.source}</span>}
                    {p.photos > 1 && <span className="ml-1">· 사진 {p.photos}장</span>}
                    {prices.get(p.code) ? <span className="ml-1">· {won(prices.get(p.code)!)}</span> : null}
                  </p>
                  {(p.already || p.alt || !p.known) && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {p.already ? "이미 넣은 부품이에요" : p.alt ? "같은 라벨의 다른 번호 후보예요" : "번호를 확인하고 골라 주세요"}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => patch(p.key, { qty: Math.max(1, p.qty - 1) })} aria-label="수량 줄이기"><Minus className="h-3.5 w-3.5" /></Button>
                  <span className="w-6 text-center text-sm tabular-nums">{p.qty}</span>
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => patch(p.key, { qty: p.qty + 1, checked: true })} aria-label="수량 늘리기"><Plus className="h-3.5 w-3.5" /></Button>
                </div>
              </li>
            ))}
          </ul>
        ) : shots.length > 0 && !reading ? (
          <p className="flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
            <TriangleAlert className="h-4 w-4 shrink-0" />번호를 못 읽었어요. 라벨에 가까이, 밝은 곳에서 다시 찍어 주세요.
          </p>
        ) : null}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={adding}>취소</Button>
          <Button onClick={submit} disabled={!chosen.length || adding || reading} className="gap-1.5">
            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {reading ? "읽는 중…" : `${chosen.length}개 넣기${total ? ` · ${won(total)}` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
