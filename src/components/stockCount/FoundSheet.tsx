import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import type { CountStore, SaveItem } from "@/lib/countStore";
import { functionErrorMessage } from "@/lib/functionError";
import type { LabelRead } from "@/lib/photoParts";
import { toJpegDataUrl } from "@/lib/photoPartFinder";
import { cleanCode, findParts, homeOf, ieyo, locProblem, ro, spotKey, tidyLoc, type CountPart } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { SheetTop, sheetClass } from "./FixSheet";
import { HereLine, NumberPad } from "./Inputs";
import { n, won } from "./countData";

type Lookup = { code: string; name: string | null; name_en: string | null; price: number | null; other: { branch: string; qty: number; main: string | null } | null; supply: boolean };
type Step = { kind: "find" } | { kind: "part"; part: CountPart } | { kind: "new"; code: string };

/** 「여기 있는데 목록에 없어요」: 품번을 치거나 라벨을 찍어서 찾고, 이 자리로 옮기거나 새 줄로 넣는다 */
export function FoundSheet({ store, branch, spot, spots, start = "", onClose, onSave }: {
  store: CountStore; branch: string; /** 지금 세는 자리 */ spot: string | null; spots: string[]; start?: string; onClose: () => void; onSave: (item: SaveItem) => void;
}) {
  const [text, setText] = useState(start), [step, setStep] = useState<Step>({ kind: "find" });
  const [reading, setReading] = useState(false), [note, setNote] = useState<string | null>(null);
  const photo = useRef<HTMLInputElement>(null);
  const code = cleanCode(text);
  const hits = useMemo(() => findParts(store.parts.values(), text, 8), [store, text]);
  const exact = hits.some((h) => cleanCode(h.code) === code);

  const readLabel = async (file: File) => {
    setReading(true); setNote(null);
    try {
      const { data, error } = await supabase.functions.invoke("read-part-label", { body: { image: await toJpegDataUrl(file) } });
      if (error || (data as { error?: string })?.error) throw new Error((data as { error?: string })?.error ?? await functionErrorMessage(error));
      const read = data as LabelRead, found = read.matches[0]?.part_code ?? read.codes[0];
      if (!found) { setNote("번호를 읽지 못했어요. 라벨이 크게 보이게 다시 찍거나 번호를 적어 주세요."); return; }
      setText(found);
      const here = store.shown(found);
      if (here) setStep({ kind: "part", part: here }); else setNote(`사진에서 ${found} 를 읽었어요. 라벨과 같은지 봐 주세요.`);
    } catch (e) { setNote(`사진을 읽지 못했어요. ${(e as Error).message}`); }
    finally { setReading(false); }
  };

  return (
    <Sheet open onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="bottom" className={cn(sheetClass, "h-[92dvh]")} onOpenAutoFocus={(e) => e.preventDefault()}>
        {step.kind === "find" ? (
          <>
            <SheetTop title="목록에 없는 부품" sub={spot ? `${spot}에 있는데 목록에 안 나오는 부품을 찾아 넣어요` : "품번으로 찾아서 위치를 맞춰요"} onClose={onClose} />
            <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void readLabel(f); }} />
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="품번이나 이름" autoFocus value={text} onChange={(e) => { setText(e.target.value); setNote(null); }} autoComplete="off" autoCapitalize="characters" placeholder="품번 (뒷자리만 쳐도 돼요)" className="h-14 rounded-xl pl-10 text-lg font-semibold placeholder:text-sm placeholder:font-normal" />
              </div>
              <Button variant="outline" className="h-14 shrink-0 gap-1.5 rounded-xl px-3" disabled={reading} onClick={() => photo.current?.click()}>{reading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}라벨 찍기</Button>
            </div>
            {note && <p className="mt-2 text-sm text-muted-foreground" role="status">{note}</p>}
            <ul className="mt-3 divide-y rounded-2xl border empty:hidden">
              {hits.map((p) => (
                <li key={p.code}><button type="button" onClick={() => setStep({ kind: "part", part: store.shown(p.code) ?? p })} className="flex min-h-14 w-full items-center gap-2 px-3 py-2 text-left">
                  <span className="min-w-0 flex-1"><b className="block truncate text-base">{p.code}</b><span className="block truncate text-sm text-muted-foreground">{p.name}</span></span>
                  <span className="shrink-0 text-right text-sm"><b>{homeOf(p) ?? "위치 없음"}</b><span className="block text-muted-foreground">{n(p.qty)}개</span></span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button></li>
              ))}
            </ul>
            {code.length >= 4 && !exact && (hits.length > 0
              ? <button type="button" className="mt-2 min-h-11 w-full break-all text-sm text-muted-foreground underline underline-offset-4" onClick={() => setStep({ kind: "new", code })}>이 중에 없어요 · 「{code}」 새로 넣기</button>
              : <Button variant="outline" className="mt-3 h-auto min-h-14 w-full whitespace-normal break-keep rounded-2xl text-base font-semibold" onClick={() => setStep({ kind: "new", code })}><span className="break-all">「{code}」 {branch} 재고에 없음 · 새로 넣기</span></Button>)}
          </>
        ) : step.kind === "part" ? <Existing key={step.part.code} part={step.part} counted={store.latest.get(step.part.code)?.counted ?? null} spot={spot} spots={spots} onBack={() => setStep({ kind: "find" })} onClose={onClose} onSave={onSave} />
          : <Fresh key={step.code} code={step.code} branch={branch} spot={spot} spots={spots} onBack={() => setStep({ kind: "find" })} onClose={onClose} onSave={onSave} />}
      </SheetContent>
    </Sheet>
  );
}

/** 저장 단추는 내용이 길어도 늘 아래에 보인다 */
const foot = "sticky -bottom-[calc(var(--sab)+1rem)] -mx-4 mt-3 border-t bg-background px-4 pb-[calc(var(--sab)+1rem)] pt-3";
const Back = ({ onBack }: { onBack: () => void }) => <Button variant="ghost" size="sm" className="-ml-2 mb-1 h-10 gap-1 text-muted-foreground" onClick={onBack}><ChevronLeft className="h-4 w-4" />다시 찾기</Button>;

/** 재고에 있는 부품: 이 자리로 옮기기 / 두 군데에 있어요 */
function Existing({ part: p, counted, spot, spots, onBack, onClose, onSave }: { part: CountPart; counted: number | null; spot: string | null; spots: string[]; onBack: () => void; onClose: () => void; onSave: (i: SaveItem) => void }) {
  const home = homeOf(p);
  const [here, setHere] = useState(spot ?? home ?? ""), [both, setBoth] = useState(false);
  const [qty, setQty] = useState(Math.max(0, p.qty)), [fresh, setFresh] = useState(true);
  const at = tidyLoc(here), same = !!home && !!at && spotKey(home) === spotKey(at), problem = locProblem(here) ?? (at ? null : "어느 자리인지 적어 주세요");
  const two = both && !!home && !same;
  const label = two ? `${home}, ${at} 두 군데 · ${n(qty)}개` : same ? (qty === p.qty ? "맞아요" : `${n(qty)}개로 고치기`) : `${ro(at ?? "이 자리")} ${home ? "옮기기" : "적기"} · ${n(qty)}개`;
  return (
    <>
      <Back onBack={onBack} />
      <SheetTop title={p.code} sub={p.name} onClose={onClose} />
      <p className="mb-3 rounded-2xl bg-primary/5 p-3 text-[15px] font-medium leading-snug">
        {!home ? <>아직 위치가 안 적힌 부품이에요. {ro(at ?? "이 자리")} 적을게요.</> : same ? <>전산에도 {ro(home)} 적혀 있어요. 몇 개인지만 봐 주세요.</> : <>지금 위치는 <b>{home}</b>{ieyo(home).slice(home.length)}. <b>{ro(at ?? "이 자리")}</b> 옮길까요?</>}
        <span className="mt-1 block text-sm font-normal text-muted-foreground">전산 수량 {n(p.qty)}개{counted !== null && ` · 이번 실사에서 이미 ${n(counted)}개로 셌어요`}</span>
      </p>
      {home && !same && (
        <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="어떻게 있어요?">
          {([[false, "여기로 옮기기"], [true, "두 군데에 있어요"]] as const).map(([v, t]) => <button key={t} type="button" aria-pressed={both === v} onClick={() => setBoth(v)} className={cn("min-h-12 rounded-2xl border-2 px-2 text-[15px] font-semibold", both === v ? "border-primary bg-primary/5" : "border-border text-muted-foreground")}>{t}</button>)}
        </div>
      )}
      <div className="space-y-4">
        <HereLine id="found-loc" value={here} onChange={setHere} spots={spots} near={spot} />
        <div><p className="mb-1 text-sm font-medium">{two ? "두 군데 합쳐서 몇 개예요?" : "몇 개 있어요?"}</p><NumberPad value={qty} fresh={fresh} onChange={(v) => { setQty(v); setFresh(false); }} /></div>
      </div>
      <div className={foot}><Button className="h-14 w-full rounded-2xl text-lg font-bold" disabled={!!problem}
        onClick={() => onSave({ code: p.code, name: p.name, seen: { q: p.qty, m: p.main, s: p.sub }, qty, main: two ? (p.main ?? p.sub) : same ? p.main : at, sub: two ? at : same ? p.sub : null, spot: at })}>{label}</Button>
      {problem && <p className="mt-2 text-center text-sm text-destructive">{problem}</p>}</div>
    </>
  );
}

/** 이 창고에 줄이 없는 품번 */
function Fresh({ code, branch, spot, spots, onBack, onClose, onSave }: { code: string; branch: string; spot: string | null; spots: string[]; onBack: () => void; onClose: () => void; onSave: (i: SaveItem) => void }) {
  const { data: known, isLoading, isError, refetch } = useQuery({ queryKey: ["stock-count", "lookup", branch, code], queryFn: () => callRpc<Lookup>("stock_count_lookup", { p_branch: branch, p_code: code }) });
  const [typed, setTyped] = useState<string | null>(null), [price, setPrice] = useState("");
  const [here, setHere] = useState(spot ?? ""), [qty, setQty] = useState(1), [fresh, setFresh] = useState(true);
  const name = typed ?? known?.name ?? "", at = tidyLoc(here);
  const problem = isLoading ? "이름을 찾는 중이에요" : !name.trim() ? "부품 이름을 적어 주세요" : locProblem(here);
  return (
    <>
      <Back onBack={onBack} />
      <SheetTop title={code} sub={`${branch} 재고에 새 줄로 넣어요. 품번이 라벨과 같은지 한 번 더 봐 주세요.`} onClose={onClose} />
      {isLoading ? <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />이름과 판매가를 찾는 중…</p>
        : isError ? <p className="mb-3 text-sm text-muted-foreground">이름을 찾아보지 못했어요. 직접 적어도 돼요. <button type="button" className="underline" onClick={() => void refetch()}>다시 찾기</button></p>
        : known?.name ? <p className="mb-3 rounded-2xl bg-primary/5 p-3 text-[15px] leading-snug">{known.other ? <>{known.other.branch} 창고에 있는 부품이에요 ({known.other.main ?? "위치 없음"}, {n(known.other.qty)}개).</> : "얀마 공급가 표에 있는 부품이에요."} 이름{known.price ? `과 판매가 ${won(known.price)}` : ""}을 가져왔어요.</p>
        : <p className="mb-3 rounded-2xl bg-amber-500/15 p-3 text-[15px] leading-snug">어디에도 없는 품번이에요. 라벨을 다시 확인하고 이름을 적어 주세요.</p>}
      <div className="space-y-4">
        <label className="block text-sm font-medium">부품 이름<Input value={name} maxLength={200} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 h-12 rounded-xl text-base" /></label>
        {!isLoading && !known?.price && <label className="block text-sm font-medium">판매가 <span className="font-normal text-muted-foreground">(모르면 비워 두세요)</span><Input inputMode="numeric" value={price} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 9); setPrice(v ? Number(v).toLocaleString("ko-KR") : ""); }} className="mt-1.5 h-12 rounded-xl text-base" /></label>}
        <HereLine id="fresh-loc" value={here} onChange={setHere} spots={spots} near={spot} />
        <div><p className="mb-1 text-sm font-medium">몇 개 있어요?</p><NumberPad value={qty} fresh={fresh} onChange={(v) => { setQty(v); setFresh(false); }} /></div>
      </div>
      <div className={foot}><Button className="h-14 w-full rounded-2xl text-lg font-bold" disabled={!!problem}
        onClick={() => onSave({ code, name: name.trim(), seen: { q: 0, m: null, s: null }, qty, main: at, sub: null, spot: at, create: { name: name.trim(), price: price ? Number(price.replace(/,/g, "")) : undefined } })}>새로 넣기 · {n(qty)}개</Button>
      {problem && <p className="mt-2 text-center text-sm text-muted-foreground">{problem}</p>}</div>
    </>
  );
}
