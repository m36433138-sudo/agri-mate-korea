import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { db } from "@/components/partReceipts/receiptData";
import {
  gmCode, linkChain, normCode, patternCandidates, sameName, splitVariant, variantCodes, ynkCode, type CodeLink,
} from "@/lib/partCodes";
import { ArrowRight, GitBranch, Link2, Link2Off, Loader2, Plus } from "lucide-react";

type InvRow = { id: string; branch: string; part_code: string; part_name: string; quantity: number | null; sales_price: number | null; purchase_price: number | null; location_main: string | null; location_sub: string | null };
type SupplyRow = { part_code: string; part_name: string | null; supply_price: number | null; effective_date: string | null };

export type FamilyRole = "이 품번" | "신품번" | "구품번" | "YNK" | "사제" | "비슷한 번호";
export type FamilyRow = {
  code: string; role: FamilyRole; step?: number; name: string | null;
  stock: Partial<Record<"장흥" | "강진", { qty: number; loc: string; price: number | null }>>;
  supply: number | null; link?: CodeLink & { id: string };
};

const ROLE_STYLE: Record<FamilyRole, string> = {
  "이 품번": "bg-primary/15 text-primary",
  신품번: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  구품번: "bg-muted text-muted-foreground",
  YNK: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  사제: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "비슷한 번호": "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};
export function RoleBadge({ role, step }: { role: FamilyRole; step?: number }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", ROLE_STYLE[role])}>{role}{step && step > 1 ? ` ${step}` : ""}</span>;
}

async function fetchLinksAround(code: string): Promise<(CodeLink & { id: string })[]> {
  const found = new Map<string, CodeLink & { id: string }>();
  let frontier = [splitVariant(code).base];
  for (let i = 0; i < 4 && frontier.length; i++) {
    const list = frontier.map((c) => `"${c.replace(/"/g, "")}"`).join(",");
    const { data, error } = await db.from("part_code_links").select("*").or(`old_code.in.(${list}),new_code.in.(${list})`).limit(50);
    if (error) throw new Error(error.message);
    const next: string[] = [];
    for (const l of (data ?? []) as (CodeLink & { id: string })[]) {
      if (found.has(l.id)) continue;
      found.set(l.id, l);
      next.push(normCode(l.old_code), normCode(l.new_code));
    }
    frontier = [...new Set(next)].filter((c) => !frontier.includes(c));
  }
  return [...found.values()];
}

/** 한 품번의 가족: 설계 변경 사슬, YNK·사제, 이름이 같은 비슷한 번호 + 두 창고 재고·매출가·얀마 공급가 */
export function usePartFamily(code: string | null) {
  return useQuery({
    queryKey: ["part-family", code],
    enabled: !!code,
    staleTime: 30_000,
    queryFn: async (): Promise<{ base: string; name: string | null; rows: FamilyRow[] }> => {
      const base = splitVariant(code!).base;
      const links = await fetchLinksAround(base);
      const { newer, older } = linkChain(base, links);
      const chainCodes = [...newer, ...older];
      const candidates = [...new Set([
        ...variantCodes(base), ...chainCodes.flatMap(variantCodes), ...patternCandidates(base),
      ])];
      const [inv, sup] = await Promise.all([
        db.from("inventory").select("id, branch, part_code, part_name, quantity, sales_price, purchase_price, location_main, location_sub").in("part_code", candidates),
        db.from("yanmar_supply_prices").select("part_code, part_name, supply_price, effective_date").in("part_code", candidates).order("effective_date", { ascending: false }),
      ]);
      if (inv.error) throw new Error(inv.error.message);
      const invRows = (inv.data ?? []) as InvRow[];
      const supRows = (sup.data ?? []) as SupplyRow[];
      const nameOf = (c: string) => invRows.find((r) => normCode(r.part_code) === c)?.part_name ?? supRows.find((r) => normCode(r.part_code) === c)?.part_name ?? null;
      const make = (c: string, role: FamilyRole, extra: Partial<FamilyRow> = {}): FamilyRow => {
        const stock: FamilyRow["stock"] = {};
        for (const r of invRows.filter((x) => normCode(x.part_code) === c)) {
          if (r.branch === "장흥" || r.branch === "강진") stock[r.branch] = { qty: r.quantity ?? 0, loc: [r.location_main, r.location_sub].filter(Boolean).join(" "), price: r.sales_price };
        }
        return { code: c, role, name: nameOf(c), stock, supply: supRows.find((r) => normCode(r.part_code) === c)?.supply_price ?? null, ...extra };
      };
      const exists = (c: string) => invRows.some((r) => normCode(r.part_code) === c) || supRows.some((r) => normCode(r.part_code) === c);
      const baseName = nameOf(base) ?? nameOf(ynkCode(base)) ?? nameOf(gmCode(base));
      const linkFor = (a: string, b: string) => links.find((l) => (normCode(l.old_code) === a && normCode(l.new_code) === b) || (normCode(l.old_code) === b && normCode(l.new_code) === a));

      const rows: FamilyRow[] = [make(base, "이 품번")];
      newer.forEach((c, i) => rows.push(make(c, "신품번", { step: i + 1, link: linkFor(i ? newer[i - 1] : base, c) })));
      older.forEach((c, i) => rows.push(make(c, "구품번", { step: i + 1, link: linkFor(i ? older[i - 1] : base, c) })));
      for (const c of [base, ...chainCodes]) {
        if (exists(ynkCode(c))) rows.push(make(ynkCode(c), "YNK"));
        if (exists(gmCode(c))) rows.push(make(gmCode(c), "사제"));
      }
      const known = new Set(rows.map((r) => r.code));
      for (const c of patternCandidates(base)) {
        if (!known.has(c) && exists(c) && sameName(nameOf(c), baseName)) rows.push(make(c, "비슷한 번호"));
      }
      return { base, name: baseName, rows };
    },
  });
}

const won = (n: number | null | undefined) => (n == null ? "-" : `${n.toLocaleString("ko-KR")}원`);

/** 관련 품번 창: 정품·YNK·사제 가격 비교, 설계 변경 연결·끊기, 사제 품번 만들기 */
export function PartFamilyDialog({ code, onClose }: { code: string | null; onClose: () => void }) {
  return (
    <Dialog open={!!code} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><GitBranch className="h-5 w-5 text-primary" /> 관련 품번</DialogTitle>
          <DialogDescription>설계 변경(구품번 → 신품번), YNK(얀마코리아 제작), 사제(-GM) 품번과 두 창고 재고·가격을 비교해요. 호환 여부는 도면의 적용 조건을 확인하세요.</DialogDescription>
        </DialogHeader>
        {code && <PartFamilyPanel code={code} />}
      </DialogContent>
    </Dialog>
  );
}

export function PartFamilyPanel({ code }: { code: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error } = usePartFamily(code);
  const [gmOpen, setGmOpen] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["part-family"] }); qc.invalidateQueries({ queryKey: ["part-code-flags"] }); qc.invalidateQueries({ queryKey: ["part-code-links"] }); };

  const link = useMutation({
    mutationFn: async (v: { old_code: string; new_code: string }) => {
      const { error } = await db.from("part_code_links").insert({ ...v, kind: "설계변경", source: "수동" });
      if (error) throw new Error(error.message.includes("duplicate") ? "이미 연결돼 있어요" : error.message);
    },
    onSuccess: () => { toast({ title: "설계 변경으로 연결했어요" }); refresh(); },
    onError: (e: Error) => toast({ title: "연결하지 못했어요", description: e.message, variant: "destructive" }),
  });
  const unlink = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("part_code_links").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast({ title: "연결을 끊었어요" }); refresh(); },
  });

  if (isLoading) return <Skeleton className="h-40 rounded-2xl" />;
  if (error || !data) return <p className="text-sm text-destructive">불러오지 못했어요: {(error as Error)?.message}</p>;
  const genuine = data.rows.find((r) => r.role === "이 품번");
  const gm = data.rows.find((r) => r.role === "사제" && r.code === gmCode(data.base));
  const priceOf = (r?: FamilyRow) => r?.stock["장흥"]?.price ?? r?.stock["강진"]?.price ?? null;

  return (
    <div className="space-y-4 min-w-0">
      <div className="rounded-2xl bg-muted/50 px-4 py-3">
        <p className="font-mono text-sm [overflow-wrap:anywhere]">{data.base}</p>
        <p className="font-semibold">{data.name ?? "품명 없음"}</p>
        {(priceOf(genuine) != null || priceOf(gm) != null) && (
          <p className="text-sm mt-1">
            정품 매출가 <b>{won(priceOf(genuine))}</b>
            {gm && <> · 사제 매출가 <b className="text-violet-700 dark:text-violet-300">{won(priceOf(gm))}</b></>}
            {genuine?.supply != null && <span className="text-muted-foreground"> · 얀마 공급가 {won(genuine.supply)}</span>}
          </p>
        )}
      </div>

      <div className="rounded-2xl border overflow-x-auto">
        <table className="block w-full text-sm md:table md:min-w-[640px]">
          <thead className="hidden md:table-header-group bg-muted/50 text-xs text-muted-foreground">
            <tr>{["구분", "품번", "품명", "장흥", "강진", "매출가", "공급가", ""].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="block divide-y md:table-row-group">
            {data.rows.map((r) => {
              const newer = r.role === "비슷한 번호" ? (r.code > data.base ? { old_code: data.base, new_code: r.code } : { old_code: r.code, new_code: data.base }) : null;
              return (
                <tr key={`${r.role}-${r.code}`} className={cn("grid grid-cols-2 gap-2 p-3 md:table-row [overflow-wrap:anywhere]", r.role === "이 품번" && "bg-primary/5")}>
                  <td className="md:px-3 md:py-2"><RoleBadge role={r.role} step={r.step} />{r.link?.source === "도면" && <span className="block text-[10px] text-muted-foreground mt-0.5">도면 4→4-1</span>}</td>
                  <td className="text-right font-mono text-xs md:px-3 md:py-2 md:text-left md:whitespace-nowrap">{r.code}</td>
                  <td className="col-span-2 font-medium md:px-3 md:py-2 md:max-w-[12rem]">{r.name ?? "-"}</td>
                  {(["장흥", "강진"] as const).map((b) => (
                    <td key={b} className="rounded-lg bg-muted/60 p-2 text-xs md:bg-transparent md:px-3 md:whitespace-nowrap"><span className="mb-1 block text-muted-foreground md:hidden">{b}</span>{r.stock[b] ? <><b className="tabular-nums">{r.stock[b]!.qty}개</b>{r.stock[b]!.loc ? <span className="text-muted-foreground"> {r.stock[b]!.loc}</span> : null}</> : <span className="text-muted-foreground">-</span>}</td>
                  ))}
                  <td className="md:px-3 md:py-2 tabular-nums md:whitespace-nowrap"><span className="mr-1 text-xs text-muted-foreground md:hidden">매출가</span>{won(priceOf(r))}</td>
                  <td className="md:px-3 md:py-2 tabular-nums md:whitespace-nowrap text-muted-foreground"><span className="mr-1 text-xs text-muted-foreground md:hidden">공급가</span>{won(r.supply)}</td>
                  <td className="col-span-2 empty:hidden md:table-cell md:empty:table-cell md:px-3 md:py-2 whitespace-nowrap">
                    {r.link && <Button size="sm" variant="ghost" className="h-7 gap-1 text-muted-foreground" onClick={async () => { if (await confirmAction(`${r.link!.old_code} → ${r.link!.new_code} 연결을 끊을까요?`, "discard")) unlink.mutate(r.link!.id); }}><Link2Off className="h-3.5 w-3.5" /> 끊기</Button>}
                    {newer && <Button size="sm" variant="outline" className="h-7 gap-1" disabled={link.isPending} onClick={() => link.mutate(newer)}><Link2 className="h-3.5 w-3.5" /> 설계 변경으로 연결</Button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        「비슷한 번호」는 번호 규칙(앞자리 ±1·2, 끝자리 0~9)이 맞고 품명이 같은 것이에요. 실제 설계 변경이면 「연결」을 눌러 두면 다음부터 신품번·구품번으로 보여요.
        번호가 큰 쪽을 신품번으로 연결해요.
      </p>

      <div className="flex flex-wrap gap-2">
        {!gm && <Button variant="outline" className="h-auto max-w-full whitespace-normal gap-1.5 [overflow-wrap:anywhere]" onClick={() => setGmOpen(true)}><Plus className="h-4 w-4" /> 사제 품번 만들기 ({gmCode(data.base)})</Button>}
        <ManualLink base={data.base} onSaved={refresh} />
      </div>
      <GmDialog open={gmOpen} onOpenChange={setGmOpen} base={data.base} name={data.name} onSaved={refresh} />
    </div>
  );
}

function ManualLink({ base, onSaved }: { base: string; onSaved: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState("");
  const [dir, setDir] = useState<"newer" | "older">("newer");
  const save = async () => {
    const o = normCode(other);
    if (!o || o === base) return;
    const row = dir === "newer" ? { old_code: base, new_code: o } : { old_code: o, new_code: base };
    const { error } = await db.from("part_code_links").insert({ ...row, kind: "설계변경", source: "수동" });
    if (error) { toast({ title: "연결하지 못했어요", description: error.message, variant: "destructive" }); return; }
    toast({ title: `${row.old_code} → ${row.new_code} 연결했어요` });
    setOpen(false); setOther(""); onSaved();
  };
  if (!open) return <Button variant="outline" className="gap-1.5" onClick={() => setOpen(true)}><Link2 className="h-4 w-4" /> 품번 변경 직접 연결</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border p-2 w-full">
      <span className="font-mono text-xs">{dir === "newer" ? base : other || "구품번"}</span>
      <ArrowRight className="h-4 w-4 text-muted-foreground" />
      <span className="font-mono text-xs">{dir === "newer" ? other || "신품번" : base}</span>
      <Input value={other} onChange={(e) => setOther(e.target.value)} placeholder="다른 품번" className="h-9 w-44 font-mono" />
      <Button size="sm" variant="ghost" onClick={() => setDir(dir === "newer" ? "older" : "newer")}>방향 바꾸기</Button>
      <Button size="sm" onClick={save} disabled={!other.trim()}>연결</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>취소</Button>
    </div>
  );
}

function GmDialog({ open, onOpenChange, base, name, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; base: string; name: string | null; onSaved: () => void }) {
  const { toast } = useToast();
  const [branch, setBranch] = useState<"장흥" | "강진">("장흥");
  const [pname, setPname] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState("0");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setPname(`${name ?? ""} (사제)`.trim()); setPrice(""); setCost(""); setQty("0"); } }, [open, name]);
  const code = gmCode(base);
  const save = async () => {
    setBusy(true);
    const { error } = await db.from("inventory").insert({
      branch, part_code: code, part_name: pname.trim() || code, quantity: Number(qty) || 0, min_stock: 0,
      sales_price: price ? Number(price) : null, purchase_price: cost ? Number(cost) : null,
    });
    setBusy(false);
    if (error) { toast({ title: "만들지 못했어요", description: error.message, variant: "destructive" }); return; }
    toast({ title: `사제 품번 ${code} 을 ${branch} 재고에 만들었어요` });
    onOpenChange(false); onSaved();
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>사제 품번 만들기</DialogTitle>
          <DialogDescription>정품 품번 끝에 -GM 을 붙여 우리 회사 사제로 따로 관리해요. 정품과 가격·재고가 따로 잡혀요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="font-mono text-lg font-bold">{code}</p>
          <div className="flex gap-2">
            {(["장흥", "강진"] as const).map((b) => <Button key={b} type="button" variant={branch === b ? "default" : "outline"} onClick={() => setBranch(b)}>{b}</Button>)}
          </div>
          <div className="space-y-1.5"><Label>품명</Label><Input value={pname} onChange={(e) => setPname(e.target.value)} /></div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5"><Label>매입가</Label><Input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/\D/g, ""))} /></div>
            <div className="space-y-1.5"><Label>매출가</Label><Input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /></div>
            <div className="space-y-1.5"><Label>수량</Label><Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} /></div>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>취소</Button>
          <Button onClick={save} disabled={busy} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />} 만들기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 목록용 작은 표시: 신품번 있음·YNK·사제 */
export function usePartCodeFlags(codes: string[]) {
  const key = codes.map(normCode).sort().join("|");
  return useQuery({
    queryKey: ["part-code-flags", key],
    enabled: codes.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const bases = [...new Set(codes.map((c) => splitVariant(c).base))];
      const list = bases.map((c) => `"${c}"`).join(",");
      const { data } = await db.from("part_code_links").select("old_code, new_code").or(`old_code.in.(${list}),new_code.in.(${list})`);
      const flags = new Map<string, { newer?: string; older?: string }>();
      for (const l of (data ?? []) as CodeLink[]) {
        const o = normCode(l.old_code), n = normCode(l.new_code);
        flags.set(o, { ...flags.get(o), newer: n });
        flags.set(n, { ...flags.get(n), older: o });
      }
      return flags;
    },
  });
}

export function CodeFlags({ code, flags }: { code: string; flags?: Map<string, { newer?: string; older?: string }> }) {
  const { base, variant } = splitVariant(code);
  const f = flags?.get(base);
  const chips = useMemo(() => {
    const out: { t: string; cls: string; title?: string }[] = [];
    if (variant === "YNK") out.push({ t: "YNK", cls: ROLE_STYLE.YNK });
    if (variant === "사제") out.push({ t: "사제", cls: ROLE_STYLE.사제 });
    if (f?.newer) out.push({ t: "신품번 있음", cls: ROLE_STYLE.신품번, title: `→ ${f.newer}` });
    if (f?.older && !f?.newer) out.push({ t: "변경품", cls: ROLE_STYLE["비슷한 번호"], title: `← ${f.older}` });
    return out;
  }, [variant, f]);
  if (!chips.length) return null;
  return <>{chips.map((c) => <span key={c.t} title={c.title} className={cn("ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold align-middle", c.cls)}>{c.t}</span>)}</>;
}
