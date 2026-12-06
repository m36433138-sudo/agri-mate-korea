import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Combine, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { invalidateFamily, mergeCustomers, useMergePreview, type MergePreview } from "@/components/customers/familyData";
import { splitParenName } from "@/lib/customerFamily";
import { cn } from "@/lib/utils";

const won = (v: number) => `${v.toLocaleString("ko-KR")}원`;
const weight = (p: MergePreview) => p.machines * 3 + p.repairs + p.part_sales + p.ledger_mj + p.ledger_app + (p.codes ? 50 : 0) + (p.has_account ? 100 : 0);

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("min-h-9 px-3 py-1.5 rounded-full border text-sm text-left", on ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
      {children}
    </button>
  );
}

/**
 * 관리자: 같은 분이 두 번 등록된 고객 합치기.
 * 남길 고객을 고르고 이름·대표 전화를 정하면, 기계·수리·원장·미수·가족 연결이 모두 남길 고객 앞으로 옮겨 가고 다른 쪽은 지워진다.
 */
export function CustomerMergeDialog({ open, onOpenChange, current, other: initialOther, stay = false }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  current: { id: string; name: string };
  /** 이름 정리 도우미에서 열면 정해져 있다 */
  other?: { id: string; name: string } | null;
  /** 합친 뒤 남긴 고객 화면으로 가지 않는다 (도우미 안에서) */
  stay?: boolean;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [other, setOther] = useState<{ id: string; name: string } | null>(initialOther ?? null);
  const [otherText, setOtherText] = useState(initialOther?.name ?? "");
  const [keep, setKeep] = useState<string>(current.id);
  const [name, setName] = useState(current.name);
  const [phone, setPhone] = useState<string>("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);

  useEffect(() => {
    if (!open) return;
    setOther(initialOther ?? null); setOtherText(initialOther?.name ?? "");
    setKeep(current.id); setReason(""); setSure(false);
  }, [open, initialOther, current.id]);

  const ids = other ? [current.id, other.id] : [];
  const { data: preview, isLoading } = useMergePreview(ids, open && !!other);
  const rows = useMemo(() => preview ?? [], [preview]);
  const keepRow = rows.find((r) => r.id === keep);
  const dropRow = rows.find((r) => r.id !== keep);

  // 미리보기를 받으면: 자료가 많은 쪽을 남기고, 이름은 괄호를 뗀 이름, 전화는 남길 쪽 번호
  useEffect(() => {
    if (rows.length !== 2) return;
    const [x, y] = rows;
    const k = weight(y) > weight(x) ? y : x;
    const d = k === x ? y : x;
    setKeep(k.id);
    const base = (n: string) => splitParenName(n)?.base ?? n;
    setName(base(k.name).length <= base(d.name).length ? base(k.name) : base(d.name));
    setPhone(k.phone || d.phone || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  const names = useMemo(() => [...new Set(rows.flatMap((r) => [r.name, splitParenName(r.name)?.base ?? r.name]))], [rows]);
  const phones = useMemo(() => [...new Set(rows.flatMap((r) => [r.phone, r.phone2]).filter((p): p is string => !!p && !!p.trim()))], [rows]);
  const bothAccounts = rows.length === 2 && rows.every((r) => r.has_account);

  const run = async () => {
    if (!keepRow || !dropRow) return;
    if (!name.trim()) return toast.error("남길 이름을 적어 주세요");
    setBusy(true);
    try {
      await mergeCustomers({ src: dropRow.id, dst: keepRow.id, name: name.trim(), phone: phone.trim() || null, reason: reason.trim() || "같은 고객 합치기" });
      toast.success(`${dropRow.name}님을 ${name.trim()}님에게 합쳤어요`);
      invalidateFamily(qc);
      for (const k of ["customer-machines", "customer-receivables", "customer-machine-history", "customer-part-sales", "customer-repairs", "customer-drive-links", "promises", "machines", "repairs"]) qc.invalidateQueries({ queryKey: [k] });
      onOpenChange(false);
      if (!stay) navigate(`/customers/${keepRow.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Combine className="h-5 w-5 text-primary" />고객 합치기</DialogTitle>
          <DialogDescription>같은 분이 두 번 등록됐을 때 하나로 합쳐요. 기계·수리·거래 원장·미수·가족 연결이 남길 고객 앞으로 옮겨 가요.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 min-w-0">
          {!initialOther && (
            <div className="space-y-1.5">
              <Label>합칠 고객</Label>
              <CustomerSearchInput value={otherText} onChange={(v) => { setOtherText(v); if (other && v !== other.name) setOther(null); }}
                onSelect={(c) => { if (c.id === current.id) return toast.error("같은 고객이에요"); setOther({ id: c.id, name: c.name }); setOtherText(c.name); }}
                placeholder="이름·전화로 찾기" />
            </div>
          )}

          {other && (isLoading || rows.length < 2 ? <Skeleton className="h-48 w-full" /> : (
            <>
              <div className="grid sm:grid-cols-2 gap-2">
                {rows.map((r) => {
                  const on = r.id === keep;
                  return (
                    <button key={r.id} type="button" onClick={() => setKeep(r.id)} aria-pressed={on}
                      className={cn("rounded-2xl border p-3 text-left text-sm space-y-1 transition-colors", on ? "border-primary bg-primary/[0.06]" : "opacity-80 hover:bg-muted/50")}>
                      <p className="flex items-center gap-2">
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{on ? "남길 고객" : "합쳐서 지울 고객"}</span>
                        {r.has_account && <span className="rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-[11px]">앱 계정</span>}
                      </p>
                      <p className="font-bold text-base break-words">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{[r.phone, r.phone2].filter(Boolean).join(" · ") || "전화 없음"}</p>
                      {r.address && <p className="text-xs text-muted-foreground truncate">{r.address}</p>}
                      <p className="text-xs">기계 {r.machines} · 수리 {r.repairs} · 부품 판매 {r.part_sales} · 방문수리 {r.onsite} · 견적 {r.quotes}</p>
                      <p className="text-xs">천년경영 줄 {r.ledger_mj}{r.codes ? ` (${r.codes})` : ""} · CSGM 장부 줄 {r.ledger_app}</p>
                      <p className="text-xs">미수 <b className="tabular-nums">{won(r.outstanding ?? 0)}</b>{r.relations ? ` · 가족 연결 ${r.relations}` : ""}{r.members ? ` · 함께 적는 가족 ${r.members}` : ""}</p>
                      <p className="text-[11px] text-muted-foreground">등록 {r.created_at.slice(0, 10)}</p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <Label>남길 이름</Label>
                <div className="flex flex-wrap gap-1.5">{names.map((n) => <Choice key={n} on={name === n} onClick={() => setName(n)}>{n}</Choice>)}</div>
                <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className="h-9" />
              </div>
              {phones.length > 0 && (
                <div className="space-y-1.5">
                  <Label>대표 전화</Label>
                  <div className="flex flex-wrap gap-1.5">{phones.map((p) => <Choice key={p} on={phone === p} onClick={() => setPhone(p)}>{p}</Choice>)}</div>
                  <p className="text-xs text-muted-foreground">다른 번호는 「다른 연락처」로 남아요.</p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>합치는 까닭 (선택)</Label>
                <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="예: 천년경영 이름과 앱 이름이 달라 두 번 등록됨" className="h-9" />
              </div>

              {bothAccounts ? (
                <p className="rounded-xl bg-destructive/10 text-destructive text-sm px-3 py-2">두 고객 모두 앱 계정이 연결돼 있어서 합칠 수 없어요.</p>
              ) : dropRow && keepRow && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-2">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <b>{dropRow.name}</b>{dropRow.phone && <span className="text-xs text-muted-foreground">{dropRow.phone}</span>}
                    <ArrowRight className="h-4 w-4" /><b>{name || keepRow.name}</b>{(phone || keepRow.phone) && <span className="text-xs text-muted-foreground">{phone || keepRow.phone}</span>}
                  </p>
                  <p className="text-xs">「{dropRow.name}{dropRow.phone ? ` · ${dropRow.phone}` : ""}」 고객은 지워지고 모든 기록이 옮겨 가요. 한 번 합치면 화면에서 되돌릴 수 없어요 (합친 기록은 관리자용으로 남아요).</p>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={sure} onCheckedChange={(v) => setSure(!!v)} />
                    같은 분이 맞아요
                  </label>
                </div>
              )}
            </>
          ))}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
          <Button onClick={run} disabled={busy || !keepRow || !dropRow || !sure || bothAccounts} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}합치기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
