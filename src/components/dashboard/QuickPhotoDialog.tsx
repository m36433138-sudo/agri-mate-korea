import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Camera, FileText, ImagePlus, Loader2, PackageSearch, Receipt, Recycle, Tractor, TriangleAlert, Truck, X, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { functionErrorMessage } from "@/lib/functionError";
import { toJpegDataUrl } from "@/lib/photoPartFinder";
import { existingText, plateToPrefill, type MachinePrefill, type PlateExisting, type PlateRead } from "@/lib/machinePlate";
import { handOff } from "@/lib/photoHandoff";
import { cn } from "@/lib/utils";
import AddMachineDialog from "@/components/machines/AddMachineDialog";
import AddUsedMachineDialog from "@/components/used/AddUsedMachineDialog";
import { BoardRowDraft, BoardRowPicker } from "@/components/operations/BoardRowDraft";
import { VisitPhotoParts, VisitPicker } from "@/components/onsite/VisitPhotoParts";

type Dest = "machine" | "used" | "purchase" | "parts" | "onsite";
type Shot = { id: string; file: File; url: string | null };
type PlateResult = { prefill: MachinePrefill; existing: PlateExisting[]; plate: PlateRead | null; error?: string };

const isImage = (f: File) => f.type.startsWith("image/");
const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

/**
 * 홈 「사진으로 등록」: 사진·파일을 먼저 올리고 어디에 넣을지 고른다.
 * - 새 기계 / 중고 입고: 명판 사진을 읽어(read-machine-plate) 등록 창을 채우고, 사진은 그 기계 사진으로
 * - 매입: 매입관리로 넘겨 명세서 읽기(read-receipt·얀마 PDF)와 같은 흐름
 * - 수리 부품: 작업현황판 작업을 골라 그 수리내역에 「사진으로 부품 넣기」
 * - 방문수리 부품: 방문 건을 골라 읽은 부품을 그 건의 수리 이력(새로 넣기 / 이미 있으면 수정)에
 * AI는 읽기만 하고, 저장은 늘 직원이 창에서 확인한 뒤에 된다.
 */
export function QuickPhotoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate();
  const { isAdmin, hasPermission } = useUserRole();
  const canMachine = isAdmin || hasPermission("add_machines");
  const canUsed = isAdmin || hasPermission("add_machines") || hasPermission("edit_machines");
  const canPurchase = isAdmin || hasPermission("manage_purchases");
  // 방문 건을 보고 수리 이력을 넣을 수 있어야 한다
  const canOnsite = isAdmin || (hasPermission("view_onsite") && hasPermission("manage_repairs"));

  const [shots, setShots] = useState<Shot[]>([]);
  const [step, setStep] = useState<"pick" | "plate" | "board" | "visit">("pick");
  const [dest, setDest] = useState<Dest | null>(null);
  const [plate, setPlate] = useState<PlateResult | null>(null);
  const [reading, setReading] = useState(false);
  // 등록 창에 넘길 값 (이 창을 닫아도 남도록 따로 둔다)
  const [form, setForm] = useState<{ kind: "machine" | "used"; prefill: MachinePrefill; photos: File[] } | null>(null);
  const [boardRow, setBoardRow] = useState<string | null>(null);
  const [boardPhotos, setBoardPhotos] = useState<File[] | null>(null);
  const [visit, setVisit] = useState<{ id: string; photos: File[] } | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) return;
    setShots((s) => { s.forEach((x) => x.url && URL.revokeObjectURL(x.url)); return []; });
    setStep("pick"); setDest(null); setPlate(null); setReading(false);
  }, [open]);

  const images = shots.filter((s) => isImage(s.file)).map((s) => s.file);
  const hasPdf = shots.some((s) => isPdf(s.file));

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    const ok = files.filter((f) => isImage(f) || isPdf(f));
    if (ok.length < files.length) toast.error("사진과 PDF만 올릴 수 있어요");
    setShots((s) => [...s, ...ok.map((file) => ({ id: crypto.randomUUID(), file, url: isImage(file) ? URL.createObjectURL(file) : null }))].slice(0, 10));
  };
  const remove = (id: string) => setShots((s) => { const x = s.find((y) => y.id === id); if (x?.url) URL.revokeObjectURL(x.url); return s.filter((y) => y.id !== id); });

  const readPlate = async (d: "machine" | "used") => {
    setDest(d); setStep("plate"); setPlate(null); setReading(true);
    try {
      const imgs = await Promise.all(images.slice(0, 3).map((f) => toJpegDataUrl(f, 1600)));
      const { data, error } = await supabase.functions.invoke("read-machine-plate", { body: { images: imgs } });
      if (error) throw new Error(await functionErrorMessage(error, "명판을 읽지 못했어요"));
      if (data?.error) throw new Error(data.error);
      const p = data.plate as PlateRead;
      if (data.degraded) toast.warning("한 단계 아래 AI로 읽었어요", { description: "제조번호를 명판과 한 글자씩 맞춰 봐 주세요." });
      setPlate({ plate: p, prefill: p.is_plate ? plateToPrefill(p) : {}, existing: (data.existing ?? []) as PlateExisting[] });
    } catch (e) {
      setPlate({ plate: null, prefill: {}, existing: [], error: (e as Error).message });
    } finally {
      setReading(false);
    }
  };

  const choose = (d: Dest) => {
    if (d === "purchase") {
      handOff("purchase", shots.map((s) => s.file));
      onOpenChange(false);
      navigate("/purchases");
      return;
    }
    if (d === "parts") { setDest("parts"); setStep("board"); return; }
    if (d === "onsite") { setDest("onsite"); setStep("visit"); return; }
    void readPlate(d);
  };

  const openForm = () => {
    if (!dest || dest === "purchase" || dest === "parts" || dest === "onsite") return;
    setForm({ kind: dest, prefill: plate?.prefill ?? {}, photos: images });
    onOpenChange(false);
  };

  const DESTS: { key: Dest; icon: LucideIcon; title: string; hint: string; allowed: boolean; needImage: boolean }[] = [
    { key: "machine", icon: Tractor, title: "새 기계 등록", hint: "제조번호판(명판) 사진 → 모델·제조번호를 읽어 기계 등록 창을 채워요", allowed: canMachine, needImage: true },
    { key: "used", icon: Recycle, title: "중고 입고", hint: "사 온 중고기계 명판 사진 → 중고 재고 등록 창을 채워요", allowed: canUsed, needImage: true },
    { key: "purchase", icon: Receipt, title: "매입 등록", hint: "거래명세서·영수증 사진이나 PDF → 매입관리에서 품목·금액을 읽어 채워요", allowed: canPurchase, needImage: false },
    { key: "parts", icon: PackageSearch, title: "수리 부품 · 작업현황판", hint: "부품·라벨 사진 → 부품번호를 읽어 작업현황판 수리내역에 넣어요", allowed: true, needImage: true },
    { key: "onsite", icon: Truck, title: "수리 부품 · 방문수리", hint: "부품·라벨 사진 → 부품번호를 읽어 방문 건의 수리 이력에 넣어요", allowed: canOnsite, needImage: true },
  ];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {step !== "pick" && (
                <button type="button" onClick={() => { setStep("pick"); setDest(null); }} className="-ml-1 rounded-full p-1 hover:bg-muted" aria-label="뒤로"><ArrowLeft className="h-4 w-4" /></button>
              )}
              {step === "board" ? "어느 작업에 넣을까요?" : step === "visit" ? "어느 방문 건에 넣을까요?" : step === "plate" ? (dest === "used" ? "중고 입고 — 명판 읽기" : "새 기계 — 명판 읽기") : "사진으로 등록"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {step === "board" ? "고른 작업의 수리내역에 사진 속 부품번호를 넣어요. 내 담당 작업이 위에 있어요."
                : step === "visit" ? "고른 방문 건의 수리 이력에 사진 속 부품번호를 넣어요. 수리 이력이 없으면 새로 넣는 창이, 있으면 수정 창이 열려요. 내 담당이 위에 있어요."
                : step === "plate" ? "읽은 내용은 등록 창에 채워질 뿐이에요. 확인하고 고친 뒤 저장해 주세요."
                : "사진을 찍거나 파일을 올린 뒤 어디에 넣을지 골라 주세요. AI가 읽어서 칸을 채워 주고, 저장은 직접 확인한 뒤에 돼요."}
            </DialogDescription>
          </DialogHeader>

          <input ref={cameraRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onPicked} />
          <input ref={pickRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={onPicked} />

          {step === "pick" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="h-12 gap-1.5" onClick={() => cameraRef.current?.click()}><Camera className="h-4 w-4" />사진 찍기</Button>
                <Button variant="outline" className="h-12 gap-1.5" onClick={() => pickRef.current?.click()}><ImagePlus className="h-4 w-4" />사진·파일 고르기</Button>
              </div>
              {shots.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {shots.map((s) => (
                    <div key={s.id} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border bg-muted">
                      {s.url ? <img src={s.url} alt="" className="h-full w-full object-cover" />
                        : <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-center"><FileText className="h-5 w-5 text-muted-foreground" /><span className="line-clamp-2 text-[10px] text-muted-foreground break-all">{s.file.name}</span></div>}
                      <button type="button" onClick={() => remove(s.id)} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white" aria-label="빼기"><X className="h-3 w-3" /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                <p className="text-sm font-semibold">어디에 넣을까요?</p>
                {DESTS.filter((d) => d.allowed).map((d) => {
                  const disabled = !shots.length || (d.needImage && !images.length);
                  return (
                    <button key={d.key} type="button" disabled={disabled} onClick={() => choose(d.key)}
                      className={cn("flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                        disabled ? "opacity-50" : "hover:border-primary/50 hover:bg-primary/5")}>
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><d.icon className="h-5 w-5" /></span>
                      <span className="min-w-0">
                        <span className="block font-semibold">{d.title}</span>
                        <span className="block text-xs text-muted-foreground">{d.hint}</span>
                      </span>
                    </button>
                  );
                })}
                {!shots.length && <p className="text-xs text-muted-foreground">먼저 사진을 찍거나 파일을 골라 주세요.</p>}
                {hasPdf && !images.length && <p className="text-xs text-muted-foreground">PDF는 매입 등록에만 쓸 수 있어요.</p>}
              </div>
            </div>
          )}

          {step === "plate" && (
            <div className="space-y-3">
              {reading ? (
                <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />명판 읽는 중…</p>
              ) : plate && (
                <>
                  {plate.error ? (
                    <p className="flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{plate.error} 등록 창에 직접 적어 주세요.</p>
                  ) : !plate.plate?.is_plate || !Object.keys(plate.prefill).length ? (
                    <p className="flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />명판을 읽지 못했어요. 명판이 화면에 꽉 차게, 빛 반사 없이 다시 찍거나 등록 창에 직접 적어 주세요.</p>
                  ) : (
                    <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border p-3 text-sm">
                      {([["모델", plate.prefill.model_name], ["제조번호", plate.prefill.serial_number], ["제조사", plate.prefill.manufacturer], ["기종", plate.prefill.classification], ["비고", plate.prefill.notes]] as const)
                        .filter(([, v]) => v).map(([k, v]) => (
                          <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className={cn("font-medium break-all", k !== "비고" && "font-mono")}>{v}</dd></div>
                        ))}
                    </dl>
                  )}
                  {plate.existing.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-red-500/40 bg-red-500/5 p-3">
                      <p className="text-sm font-semibold text-red-700 dark:text-red-300">같은 제조번호 기계가 이미 있어요</p>
                      {plate.existing.map((m) => (
                        <button key={m.id} type="button" onClick={() => { onOpenChange(false); navigate(`/machines/${m.id}`); }} className="block w-full truncate text-left text-sm underline-offset-2 hover:underline">
                          {existingText(m)}
                        </button>
                      ))}
                      <p className="text-xs text-muted-foreground">손님 기계를 받아 온 거면 그 기계 상세의 「중고 인수」를 써 주세요.</p>
                    </div>
                  )}
                  <Button className="h-11 w-full" onClick={openForm}>
                    {dest === "used" ? "중고 입고 창 열기" : "기계 등록 창 열기"}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">찍은 사진 {images.length}장은 등록한 기계의 기계 사진으로 들어가요.</p>
                </>
              )}
            </div>
          )}

          {step === "board" && (
            <BoardRowPicker onPick={(id) => { setBoardPhotos(images); setBoardRow(id); onOpenChange(false); }} />
          )}
          {step === "visit" && (
            <VisitPicker onPick={(id) => { setVisit({ id, photos: images }); onOpenChange(false); }} />
          )}
        </DialogContent>
      </Dialog>

      <AddMachineDialog open={form?.kind === "machine"} onOpenChange={(v) => !v && setForm(null)} prefill={form?.prefill ?? null} photos={form?.photos}
        onCreated={(id) => navigate(`/machines/${id}`)} />
      <AddUsedMachineDialog open={form?.kind === "used"} onOpenChange={(v) => !v && setForm(null)} prefill={form?.prefill ?? null} photos={form?.photos}
        onCreated={(id) => navigate(`/used-machines?machine=${id}`)} />
      <BoardRowDraft rowId={boardRow} photos={boardPhotos} onClose={() => { setBoardRow(null); setBoardPhotos(null); }} />
      <VisitPhotoParts visitId={visit?.id ?? null} photos={visit?.photos} onClose={() => setVisit(null)} />
    </>
  );
}
