import { useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Download, FileSpreadsheet, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/page/PageParts";
import { MoreMenu } from "@/components/page/MoreMenu";
import { callRpc, isHint } from "@/lib/callRpc";
import type { CountStore } from "@/lib/countStore";
import { columnsText, type PlanColumn } from "@/lib/stockCount";
import { CAN_ADD, LEFT_OUT_LABEL, YANMAR_MAX_ROWS, checkRows, columnsLabel, type LeftOutWhy, type YanmarRow } from "@/lib/yanmarAdjust";
import { cn } from "@/lib/utils";
import { ColumnPicker } from "./ColumnPicker";
import { YanmarGuide } from "./YanmarGuide";
import { dayTime, downloadYanmar, n, useYanmarRows, type MadeFile } from "./countData";

/** 고른 열에서 세거나(지금 자리), 세다가 다른 열로 옮긴 부품까지 */
const codesOf = (cols: PlanColumn[]) => [...new Set(cols.flatMap((c) => c.bays.flatMap((b) => b.spots.flatMap((s) => s.items.filter((i) => i.role !== "also").map((i) => i.code)))))];

export function YanmarView({ store, plan }: { store: CountStore; plan: PlanColumn[] }) {
  const info = store.info!, branch = info.count.branch, order = plan.map((c) => c.key);
  const [cols, setCols] = useState<string[]>([]), [fixedOnly, setFixedOnly] = useState(false), [withLeft, setWithLeft] = useState(false);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set()), [asking, setAsking] = useState(false);
  const files = useRef<HTMLElement>(null);
  const { data: rows, isLoading, error, refetch } = useYanmarRows(store.id, store.changes, true);

  const picked = plan.filter((c) => cols.includes(c.key)), all = codesOf(picked);
  const left = all.filter((c) => !store.done(c));
  const want = fixedOnly ? all.filter(store.changed) : withLeft ? all : all.filter(store.done);
  const by = useMemo(() => new Map((rows ?? []).map((r) => [r.code, r])), [rows]);
  const check = checkRows(want.flatMap((c) => by.get(c) ?? []), added);
  const parts = Math.ceil(check.put.length / YANMAR_MAX_ROWS);

  const make = useMutation({
    mutationFn: async (v: { codes: string[]; label: string; columns: string[]; only_fixed: boolean; with_left: boolean }) => {
      const made = await callRpc<MadeFile>("yanmar_file_make", { p: { count_id: store.id, key: crypto.randomUUID(), ...v } });
      return { made, names: await downloadYanmar(made) };
    },
    onSuccess: ({ made, names }) => {
      toast.success(names.length > 1 ? `파일 ${names.length}개를 받았어요` : "파일을 받았어요", { description: names.join("\n") });
      if (made.skipped?.length) toast.warning(`${made.skipped.length}개는 그 사이 바뀌어 빠졌어요`, { description: made.skipped.slice(0, 5).join(", ") });
      void store.refresh().then(() => files.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    },
    onError: (e: Error) => { if (isHint(e, "yanmar_code")) setAsking(true); else toast.error("파일을 만들지 못했어요", { description: e.message }); },
  });
  const start = () => {
    if (!info.warehouse) { setAsking(true); return; }
    // 한 줄도 안 들어간 열(하나도 안 센 열)은 올린 열로 남기지 않는다
    const put = new Set(check.put.map((r) => r.code)), used = picked.filter((c) => codesOf([c]).some((x) => put.has(x))).map((c) => c.key);
    make.mutate({ codes: [...put], label: columnsLabel(used, order), columns: used, only_fixed: fixedOnly, with_left: withLeft && !fixedOnly });
  };
  const simple = useMutation({
    mutationFn: (v: { name: string; args: Record<string, unknown>; done?: string }) => callRpc<unknown>(v.name, v.args),
    onSuccess: (_d, v) => { if (v.done) toast.success(v.done); void store.refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const again = useMutation({ mutationFn: async (id: string) => downloadYanmar(await callRpc<MadeFile>("yanmar_file_get", { p_id: id })), onSuccess: (names) => toast.success("다시 받았어요", { description: names.join("\n") }), onError: (e: Error) => toast.error("받지 못했어요", { description: e.message }) });

  /* 올린 뒤 바뀐 부품 */
  const drift = info.drift, driftCheck = checkRows(drift.flatMap((c) => by.get(c) ?? []), new Set(drift));

  return (
    <div className="space-y-4">
      {drift.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="font-bold">얀마에 올린 뒤 바뀐 부품 {n(drift.length)}개</p>
          <p className="mt-0.5 text-sm text-muted-foreground">팔리거나 들어와서 우리 재고와 얀마 전산이 달라졌어요. 이 부품만 다시 올리면 돼요.</p>
          <Button variant="outline" className="mt-3 h-12 w-full gap-1.5 rounded-xl bg-card font-semibold" disabled={make.isPending || !driftCheck.put.length} onClick={() => make.mutate({ codes: driftCheck.put.map((r) => r.code), label: "바뀐부품", columns: plan.filter((c) => c.codes.some((x) => drift.includes(x))).map((c) => c.key), only_fixed: true, with_left: false })}><RefreshCw className="h-4 w-4" />바뀐 {n(driftCheck.put.length)}개만 엑셀로</Button>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="flex items-start justify-between gap-2">
          <div><h3 className="text-base font-bold">{branch} 재고조정 엑셀 만들기</h3><p className="text-sm text-muted-foreground">얀마에 올릴 열을 골라요</p></div>
          <Button variant="ghost" size="sm" className="-mr-2 h-10 shrink-0 text-muted-foreground" onClick={() => setAsking(true)}>창고 코드 <b className="ml-1 text-foreground">{info.warehouse ?? "넣기"}</b></Button>
        </div>
        <ColumnPicker value={cols} onChange={setCols} columns={plan.map((c) => ({ key: c.key, sub: { all: "올림", some: "일부 올림", none: undefined }[store.upload(c) ?? "none"] }))} />
        {cols.length > 0 && (
          <>
            <Segmented label="넣을 부품" value={fixedOnly ? "fixed" : "all"} onChange={(v) => setFixedOnly(v === "fixed")} className="w-full [&>button]:flex-1" options={[{ value: "all", label: "센 부품 모두" }, { value: "fixed", label: "고친 것만" }]} />
            {!fixedOnly && left.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 p-3 text-sm">
                <p><b>{n(left.length)}개는 아직 안 셌어요.</b> {withLeft ? "전산에 적힌 수량 그대로 넣어요." : "지금은 빼고 만들어요."}</p>
                <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="안 센 부품">
                  {([[false, "빼기"], [true, "그대로 넣기"]] as const).map(([v, t]) => <button key={t} type="button" aria-pressed={withLeft === v} onClick={() => setWithLeft(v)} className={cn("min-h-11 rounded-xl border-2 bg-card font-semibold", withLeft === v ? "border-primary" : "border-border text-muted-foreground")}>{t}</button>)}
                </div>
              </div>
            )}
            {isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />부품을 살펴보는 중…</p>
              : error ? <p className="text-sm">부품을 불러오지 못했어요. <button type="button" className="font-semibold underline" onClick={() => void refetch()}>다시 불러오기</button></p>
              : check.left.length + check.noPrice.length > 0 && (
                <div className="space-y-2">
                  {check.left.length > 0 && <LeftOut left={check.left} onAdd={(codes) => setAdded(new Set([...added, ...codes]))} />}
                  {check.noPrice.length > 0 && <More title={<><b>판매가 없음</b> {n(check.noPrice.length)}개</>} hint="판매가 0원으로 올라가요. 부품현황에서 판매가를 넣고 다시 만들어도 돼요."><List rows={check.noPrice.map((row) => ({ row }))} /></More>}
                </div>
              )}
            <Button className="h-14 w-full gap-2 rounded-2xl text-lg font-bold" disabled={!check.put.length || make.isPending || store.unsent.length > 0} onClick={start}>{make.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileSpreadsheet className="h-5 w-5" />}{check.put.length ? `엑셀 만들기 · ${n(check.put.length)}줄` : fixedOnly ? "고친 부품이 없어요" : "넣을 부품이 없어요"}</Button>
            <p className="-mt-2 text-center text-xs text-muted-foreground">{store.unsent.length > 0 ? "아직 저장 안 된 것이 있어요. 저장이 끝나면 만들 수 있어요." : `${columnsText(cols, order)} · 수량은 지금 이 순간의 재고예요${parts > 1 ? ` · 3,000줄씩 파일 ${parts}개로 나눠요` : ""}`}</p>
          </>
        )}
      </section>

      {info.files.length > 0 && (
        <section ref={files} className="scroll-mt-20 space-y-2">
          <h3 className="text-base font-bold">만든 파일</h3>
          <ul className="space-y-2">
            {info.files.map((f) => (
              <li key={f.id} className={cn("rounded-2xl border bg-card p-4", !f.uploaded_at && "border-primary/40")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1"><p className="truncate font-bold">{f.label} <span className="font-medium text-muted-foreground">{n(f.row_count)}줄{f.only_fixed && f.label !== "바뀐부품" && " · 고친 것만"}</span></p>
                    <p className="text-xs text-muted-foreground">{f.created_by_name} {dayTime(f.created_at)}</p></div>
                  <Button variant="outline" size="sm" className="h-10 shrink-0 gap-1 rounded-lg" disabled={again.isPending} onClick={() => again.mutate(f.id)}><Download className="h-4 w-4" />다시 받기</Button>
                  <MoreMenu className="h-10 w-10" actions={[f.uploaded_at ? { label: "올렸어요 풀기", onSelect: () => simple.mutate({ name: "yanmar_file_uploaded", args: { p_id: f.id, p_done: false } }) } : { label: "기록 지우기", icon: Trash2, onSelect: () => simple.mutate({ name: "delete_yanmar_file", args: { p_id: f.id }, done: "파일 기록을 지웠어요" }) }]} />
                </div>
                {f.uploaded_at ? <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-sky-700 dark:text-sky-300"><CheckCircle2 className="h-4 w-4" />얀마에 올림 <span className="font-normal text-muted-foreground">{f.uploaded_by_name} {dayTime(f.uploaded_at)}</span></p>
                  : <Button className="mt-3 h-12 w-full gap-1.5 rounded-xl font-bold" disabled={simple.isPending} onClick={() => simple.mutate({ name: "yanmar_file_uploaded", args: { p_id: f.id, p_done: true }, done: "얀마에 올린 것으로 표시했어요" })}><CheckCircle2 className="h-5 w-5" />얀마에 올렸어요</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <YanmarGuide />
      {asking && <CodeDialog branch={branch} now={info.warehouse} onClose={() => setAsking(false)} onSaved={() => { setAsking(false); void store.refresh(); }} />}
    </div>
  );
}

/** 접었다 펴는 목록 */
function More({ title, hint, children }: { title: React.ReactNode; hint: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 text-sm [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1">{title}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <div className="border-t px-3 pb-2"><p className="py-2 text-xs text-muted-foreground">{hint}</p>{children}</div>
    </details>
  );
}
function List({ rows, onAdd }: { rows: { row: YanmarRow; why?: LeftOutWhy }[]; onAdd?: (code: string) => void }) {
  const [shown, setShown] = useState(30);
  return (
    <>
      <ul className="max-h-72 divide-y overflow-y-auto text-sm">
        {rows.slice(0, shown).map(({ row: r, why }) => (
          <li key={r.code} className="flex min-h-11 items-center gap-2 py-1.5"><span className="min-w-0 flex-1"><b className="block truncate font-semibold">{r.code || "(품번 없음)"}</b><span className="block truncate text-xs text-muted-foreground">{r.name} · {r.main ?? "위치 없음"} · {n(r.qty)}개</span></span>
            {onAdd && why && (CAN_ADD.includes(why) ? <Button size="sm" variant="outline" className="h-9 shrink-0 rounded-lg" onClick={() => onAdd(r.code)}>넣기</Button> : <span className="shrink-0 text-xs font-semibold text-destructive">{why === "minus" ? "다시 세기" : why === "loc" ? "위치 고치기" : "못 넣음"}</span>)}</li>
        ))}
      </ul>
      {rows.length > shown && <button type="button" className="min-h-10 w-full text-sm text-muted-foreground underline" onClick={() => setShown((s) => s + 100)}>{n(rows.length - shown)}개 더 보기</button>}
    </>
  );
}
function LeftOut({ left, onAdd }: { left: { row: YanmarRow; why: LeftOutWhy }[]; onAdd: (codes: string[]) => void }) {
  const kinds = [...new Set(left.map((l) => l.why))];
  return (
    <More title={<><b>뺀 부품</b> {n(left.length)}개 <span className="text-muted-foreground">· {kinds.map((k) => `${LEFT_OUT_LABEL[k]} ${n(left.filter((l) => l.why === k).length)}`).join(", ")}</span></>} hint="얀마 전산에 없는 부품 같아서 뺐어요. 얀마 부품이 맞으면 「넣기」를 누르세요. 마이너스 수량이나 긴 위치는 먼저 고쳐야 넣을 수 있어요.">
      <List rows={left} onAdd={(c) => onAdd([c])} />
      {left.some((l) => CAN_ADD.includes(l.why)) && left.length > 5 && <Button variant="ghost" size="sm" className="h-10 w-full" onClick={() => onAdd(left.filter((l) => CAN_ADD.includes(l.why)).map((l) => l.row.code))}>넣을 수 있는 것 모두 넣기</Button>}
    </More>
  );
}

/** 얀마 창고 코드 두 자리: 창고마다 한 번 넣으면 기억한다 */
function CodeDialog({ branch, now, onClose, onSaved }: { branch: string; now: string | null; onClose: () => void; onSaved: () => void }) {
  const [code, setCode] = useState(now ?? "");
  const save = useMutation({ mutationFn: () => callRpc("save_yanmar_warehouse_code", { p_branch: branch, p_code: code }), onSuccess: () => { toast.success(`${branch} 창고 코드를 저장했어요`); onSaved(); }, onError: (e: Error) => toast.error(e.message) });
  const ok = /^[0-9A-Z]{2}$/.test(code);
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !save.isPending) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-sm">
        <DialogHeader className="text-left"><DialogTitle>{branch} 창고의 얀마 코드</DialogTitle><DialogDescription>얀마 전산에서 {branch} 창고를 부르는 두 자리 코드예요 (예: 00, 01). 한 번만 넣으면 기억해요.</DialogDescription></DialogHeader>
        <Input aria-label="얀마 창고 코드 두 자리" autoFocus value={code} maxLength={2} autoComplete="off" onChange={(e) => setCode(e.target.value.normalize("NFKC").toUpperCase().replace(/[^0-9A-Z]/g, ""))} className="h-16 rounded-2xl text-center text-3xl font-bold tracking-[0.3em]" />
        <p className="rounded-xl bg-muted/50 p-3 text-sm leading-snug text-muted-foreground">어디서 보나요? 얀마 Parts Xpress의 「Parts Inventory」 화면에서 「부품창고」 고르는 칸을 누르면 창고마다 코드가 보여요. 장흥과 강진 코드를 바꿔 넣지 않게 꼭 확인해 주세요.</p>
        <DialogFooter className="gap-2 sm:gap-2"><Button variant="outline" className="h-12 rounded-xl" onClick={onClose}>닫기</Button><Button className="h-12 rounded-xl" disabled={!ok || save.isPending} onClick={() => save.mutate()}>저장</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
