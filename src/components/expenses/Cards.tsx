import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StaffPicker } from "@/components/StaffPicker";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { db } from "@/components/partReceipts/receiptData";
import type { Expense } from "@/lib/expenses";
import { CreditCard, Pencil, Plus } from "lucide-react";

export type CompanyCard = { id: string; name: string; issuer: string | null; last4: string | null; holder: string | null; branch: string | null; is_active: boolean; notes: string | null; company_id?: string | null };
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

export function useCards() {
  return useQuery({
    queryKey: ["company-cards"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("company_cards").select("*").order("is_active", { ascending: false }).order("name");
      if (error) throw new Error(error.message);
      return (data ?? []) as CompanyCard[];
    },
  });
}

/** 사업자 이름만 (카드에 사업자를 고를 때) */
function useCompanyNames() {
  return useQuery({
    queryKey: ["company-names"], staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("companies").select("id, company_name").order("sort_order");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; company_name: string }[];
    },
  });
}

export const cardLabel = (c?: CompanyCard | null) => (c ? `${c.name}${c.last4 ? ` ${c.last4}` : ""}` : "");

/** 카드 끝 4자리로 회사 카드 찾기 */
export const cardByLast4 = (cards: CompanyCard[], last4?: string | null) => (last4 ? cards.find((c) => c.last4 === last4) ?? null : null);

/** 카드 관리: 카드마다 이번 달 사용액, 사용자별·가맹점별 */
export function CardsPanel({ rows, month, canManage, onPick }: { rows: Expense[]; month: string; canManage: boolean; onPick: (cardId: string) => void }) {
  const { data: cards = [] } = useCards();
  const [edit, setEdit] = useState<Partial<CompanyCard> | null>(null);
  const stats = useMemo(() => cards.map((c) => {
    const mine = rows.filter((r) => r.card_id === c.id);
    const byUser = new Map<string, number>();
    const byShop = new Map<string, number>();
    for (const r of mine) {
      byUser.set(r.used_by || c.holder || "미지정", (byUser.get(r.used_by || c.holder || "미지정") ?? 0) + Number(r.amount));
      byShop.set(r.vendor || "-", (byShop.get(r.vendor || "-") ?? 0) + Number(r.amount));
    }
    return { c, total: mine.reduce((s, r) => s + Number(r.amount), 0), count: mine.length, byUser: [...byUser].sort((a, b) => b[1] - a[1]), byShop: [...byShop].sort((a, b) => b[1] - a[1]).slice(0, 4) };
  }), [cards, rows]);
  const unassigned = rows.filter((r) => !r.card_id && /카드/.test(r.payment_method ?? ""));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <p className="text-sm text-muted-foreground flex-1">{month.replace("-", "년 ")}월 카드 사용. 지출을 눌러 「쓴 곳 · 카드 · 쓴 사람」에서 어느 카드를 누가 썼는지 고를 수 있어요. 카드 영수증·카드명세서를 올리면 끝 4자리로 카드를 자동으로 골라요.</p>
        {canManage && <Button className="gap-1.5 shrink-0" onClick={() => setEdit({ is_active: true })}><Plus className="h-4 w-4" /> 카드 등록</Button>}
      </div>
      {unassigned.length > 0 && <p className="text-sm rounded-2xl bg-amber-500/10 text-amber-800 dark:text-amber-300 px-4 py-2.5">카드로 결제했는데 카드를 안 고른 지출이 {unassigned.length}건({won(unassigned.reduce((s, r) => s + Number(r.amount), 0))}) 있어요.</p>}
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground rounded-3xl border border-dashed p-6 text-center">등록된 카드가 없어요. 「카드 등록」으로 회사 카드(카드 이름·끝 4자리·주로 쓰는 사람)를 넣어 주세요.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {stats.map(({ c, total, count, byUser, byShop }) => (
            <li key={c.id} className={cn("rounded-3xl border border-border/70 bg-card card-shadow p-4 space-y-2", !c.is_active && "opacity-60")}>
              <div className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-primary shrink-0" />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onPick(c.id)}>
                  <p className="font-bold truncate">{c.name} {c.last4 && <span className="font-mono text-sm text-muted-foreground">··{c.last4}</span>}</p>
                  <p className="text-xs text-muted-foreground">{[c.issuer, c.holder && `사용자 ${c.holder}`, c.branch, !c.is_active && "사용 안 함"].filter(Boolean).join(" · ")}</p>
                </button>
                {canManage && <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEdit(c)} aria-label="카드 고치기"><Pencil className="h-3.5 w-3.5" /></Button>}
              </div>
              <button type="button" className="w-full text-left" onClick={() => onPick(c.id)}>
                <p className="text-2xl font-extrabold tabular-nums">{won(total)} <span className="text-sm font-normal text-muted-foreground">{count}건</span></p>
              </button>
              {byUser.length > 0 && <p className="text-xs"><b>사용자</b> {byUser.map(([u, v]) => `${u} ${won(v)}`).join(" · ")}</p>}
              {byShop.length > 0 && <p className="text-xs text-muted-foreground"><b className="text-foreground">어디에</b> {byShop.map(([u, v]) => `${u} ${won(v)}`).join(" · ")}</p>}
            </li>
          ))}
        </ul>
      )}
      {edit && <CardDialog value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CardDialog({ value, onClose }: { value: Partial<CompanyCard>; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState(value);
  const { data: companies = [] } = useCompanyNames();
  const save = useMutation({
    mutationFn: async () => {
      const row = { name: f.name?.trim(), issuer: f.issuer?.trim() || null, last4: f.last4?.trim() || null, holder: f.holder?.trim() || null, branch: f.branch || null, is_active: f.is_active ?? true, notes: f.notes?.trim() || null, company_id: f.company_id ?? null };
      const { error } = f.id ? await db.from("company_cards").update(row).eq("id", f.id) : await db.from("company_cards").insert(row);
      if (error) throw new Error(error.message.includes("last4") ? "끝 4자리는 숫자 4개로 넣어 주세요" : error.message);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["company-cards"] }); onClose(); },
    onError: (e: Error) => toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" }),
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /> {f.id ? "카드 고치기" : "카드 등록"}</DialogTitle>
          <DialogDescription>카드 번호 전체는 넣지 마세요. 끝 4자리만으로 충분해요.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5 col-span-2"><Label>카드 이름</Label><Input value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 농협 법인카드 (주유)" /></div>
            <div className="space-y-1.5"><Label>카드사</Label><Input value={f.issuer ?? ""} onChange={(e) => setF({ ...f, issuer: e.target.value })} placeholder="예: NH농협" /></div>
            <div className="space-y-1.5"><Label>끝 4자리</Label><Input value={f.last4 ?? ""} inputMode="numeric" maxLength={4} onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="1234" /></div>
          </div>
          <div className="space-y-1.5"><Label>주로 쓰는 사람</Label><StaffPicker value={f.holder ?? ""} onChange={(v) => setF({ ...f, holder: v })} placeholder="사용자" /></div>
          <div className="flex gap-2">
            {["장흥", "강진"].map((b) => <Button key={b} type="button" variant={f.branch === b ? "default" : "outline"} size="sm" onClick={() => setF({ ...f, branch: f.branch === b ? null : b })}>{b}</Button>)}
          </div>
          {companies.length > 1 && (
            <div className="space-y-1.5">
              <Label>어느 사업자 카드예요?</Label>
              <div className="flex flex-wrap gap-2">{companies.map((c) => <Button key={c.id} type="button" variant={f.company_id === c.id ? "default" : "outline"} size="sm" className="h-auto min-h-9 whitespace-normal text-left" onClick={() => setF({ ...f, company_id: f.company_id === c.id ? null : c.id })}>{c.company_name}</Button>)}</div>
              <p className="text-xs text-muted-foreground">골라 두면 이 카드로 쓴 돈이 저절로 그 사업자 것이 돼요.</p>
            </div>
          )}
          <div className="space-y-1.5"><Label>메모</Label><Input value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="예: 기사팀 차량 주유용" /></div>
          <label className="flex items-center justify-between rounded-2xl border p-3 text-sm">사용 중<Switch checked={f.is_active ?? true} onCheckedChange={(v) => setF({ ...f, is_active: v })} /></label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={() => save.mutate()} disabled={!f.name?.trim() || save.isPending}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 영수증 한 장의 결제 정보: 어디서, 어느 카드로, 누가 썼는지. 품목이 여러 줄이면 모두 같이 바꾼다 */
export function PayInfoDialog({ rows, onClose }: { rows: Expense[] | null; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: cards = [] } = useCards();
  const [cardId, setCardId] = useState<string>("none");
  const [usedBy, setUsedBy] = useState("");
  const [method, setMethod] = useState("");
  const [vendor, setVendor] = useState("");
  const row = rows?.[0] ?? null;
  useEffect(() => {
    if (row) { setCardId(row.card_id ?? "none"); setUsedBy(row.used_by ?? ""); setMethod(row.payment_method ?? ""); setVendor(row.vendor ?? ""); }
  }, [row]);
  const save = async () => {
    if (!row) return;
    const card = cards.find((c) => c.id === cardId);
    const { error } = await db.from("expenses").update({
      card_id: card?.id ?? null, used_by: usedBy.trim() || card?.holder || null, payment_method: card ? "카드" : (method.trim() || null),
      ...(vendor.trim() !== (row.vendor ?? "") ? { vendor: vendor.trim() || null } : {}),
    }).in("id", rows!.map((r) => r.id));
    if (error) { toast({ title: "저장하지 못했어요", description: error.message, variant: "destructive" }); return; }
    qc.invalidateQueries({ queryKey: ["expenses"] });
    onClose();
  };
  return (
    <Dialog open={!!row} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /> 쓴 곳 · 카드 · 쓴 사람</DialogTitle>
          <DialogDescription>{row ? `${row.expense_date.replace(/-/g, ".")} · ${won(rows!.reduce((s, r) => s + Number(r.amount), 0))}${rows!.length > 1 ? ` · ${rows!.length}가지 모두 바뀌어요` : ""}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="pay-vendor">쓴 곳</Label><Input id="pay-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="가게 이름" /></div>
          <div className="space-y-1.5">
            <Label>카드</Label>
            <Select value={cardId} onValueChange={(v) => { setCardId(v); const c = cards.find((x) => x.id === v); if (c?.holder && !usedBy) setUsedBy(c.holder); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">카드 아님 (현금·계좌 등)</SelectItem>
                {cards.filter((c) => c.is_active || c.id === cardId).map((c) => <SelectItem key={c.id} value={c.id}>{cardLabel(c)}{c.holder ? ` · ${c.holder}` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {cardId === "none" && <div className="space-y-1.5"><Label>결제 수단</Label><Input value={method} onChange={(e) => setMethod(e.target.value)} placeholder="현금, 계좌이체, 외상…" /></div>}
          <div className="space-y-1.5"><Label>쓴 사람</Label><StaffPicker value={usedBy} onChange={setUsedBy} placeholder="누가 썼는지" /></div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={save}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
