import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { invalidateFamily, saveRelation } from "@/components/customers/familyData";
import {
  billingState, ieyo, inverseRole, RELATION_PAIRS, splitParenName,
  type Billing, type BillingState, type FamilyInfo, type FamilyRelation,
} from "@/lib/customerFamily";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; bill_to: string | null };

/** 괄호 속이 상대 이름이면 괄호를 뗀 이름을 권한다 (「홍길동(홍판서)」 → 「홍길동」) */
function suggestedName(name: string, otherName: string | null): string | null {
  const p = splitParenName(name);
  if (!p) return null;
  if (!otherName) return p.base;
  const other = (splitParenName(otherName)?.base ?? otherName).replace(/\s/g, "");
  return p.inner.replace(/\s/g, "").includes(other) ? p.base : null;
}

/**
 * 가족 연결·고치기: 누구와(상대 고객), 무슨 사이(아들–아버지…), 이름 정리, 미수 함께/따로.
 * 미수 함께/따로는 미수금 관리 권한(canBill)이 있어야 바꾼다.
 */
export function RelationDialog({ open, onOpenChange, customer, family, relation, canBill }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  /** 지금 보는 고객 (A) */
  customer: { id: string; name: string };
  family: FamilyInfo;
  /** 고칠 연결 (비우면 새로 잇기) */
  relation?: FamilyRelation | null;
  canBill: boolean;
}) {
  const qc = useQueryClient();
  const me: Person = { id: customer.id, name: customer.name, bill_to: family.bill_to };
  const [other, setOther] = useState<Person | null>(null);
  const [otherText, setOtherText] = useState("");
  const [aRole, setARole] = useState("가족");
  const [bRole, setBRole] = useState("가족");
  const [custom, setCustom] = useState(false);
  const [note, setNote] = useState("");
  const [renameOn, setRenameOn] = useState(false);
  const [newName, setNewName] = useState("");
  const [billing, setBilling] = useState<BillingState>("separate");
  const [busy, setBusy] = useState(false);

  const initial: BillingState = other ? billingState(me, other) : "separate";

  useEffect(() => {
    if (!open) return;
    const o = relation ? { id: relation.other_id, name: relation.other_name, bill_to: relation.other_bill_to } : null;
    setOther(o); setOtherText(o?.name ?? "");
    setARole(relation?.my_role ?? "가족"); setBRole(relation?.other_role ?? "가족");
    setCustom(!!relation && !RELATION_PAIRS.some(([a, b]) => a === relation.my_role && b === relation.other_role));
    setNote(relation?.note ?? "");
    const s = suggestedName(customer.name, o?.name ?? null);
    setRenameOn(!!s && !!o); setNewName(s ?? customer.name);
    setBilling(o ? billingState(me, o) : "separate");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, relation, customer.id]);

  const pick = (c: { id: string; name: string; bill_to?: string | null }) => {
    if (c.id === customer.id) return toast.error("자기 자신과는 이을 수 없어요");
    const o = { id: c.id, name: c.name, bill_to: c.bill_to ?? null };
    setOther(o); setOtherText(c.name);
    const s = suggestedName(customer.name, c.name);
    setRenameOn(!!s); setNewName(s ?? customer.name);
    setBilling(billingState(me, o));
  };

  const headName = (id: string | null) =>
    id === family.head?.id ? family.head?.name : id === other?.id ? other?.name : id === customer.id ? customer.name : null;

  /** 고른 쪽으로 함께 하면 실제로 모이는 대표 장부 */
  const hint = useMemo(() => {
    if (!other) return null;
    if (billing === "a_to_b") {
      const head = other.bill_to && other.bill_to !== me.id ? headName(other.bill_to) ?? "대표" : other.name;
      const moving = family.members.filter((m) => m.id !== other.id).map((m) => m.name);
      return `${customer.name}님 거래를 ${head}님 장부에 적어요.${moving.length ? ` ${customer.name}님 장부에 함께 적던 ${moving.join(", ")}님도 같이 옮겨 가요.` : ""}`;
    }
    if (billing === "b_to_a") {
      const head = me.bill_to && me.bill_to !== other.id ? headName(me.bill_to) ?? "대표" : customer.name;
      return `${other.name}님 거래를 ${head}님 장부에 적어요.`;
    }
    if (billing === "both_in") return `두 분 다 ${headName(me.bill_to) ?? "대표"}님 장부에 함께 적혀요.`;
    return "각자 자기 장부에 적어요.";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billing, other, family, customer.name]);

  const save = async () => {
    if (!other) return toast.error("이을 고객을 골라 주세요");
    if (!aRole.trim() || !bRole.trim()) return toast.error("무슨 사이인지 적어 주세요");
    const changeBilling = canBill && billing !== initial && billing !== "both_in";
    setBusy(true);
    try {
      await saveRelation({
        a: customer.id, b: other.id, a_role: aRole.trim(), b_role: bRole.trim(), note: note.trim() || null,
        a_name: renameOn && newName.trim() && newName.trim() !== customer.name ? newName.trim() : null,
        billing: changeBilling ? (billing as Billing) : null,
      });
      toast.success(relation ? "가족 연결을 고쳤어요" : `${other.name}님과 이었어요`, {
        description: changeBilling ? (billing === "separate" ? "미수를 따로 관리해요" : hint ?? undefined) : undefined,
      });
      invalidateFamily(qc);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const BILLING_OPTIONS: { v: BillingState; label: string }[] = other ? [
    { v: "separate", label: "따로 — 각자 장부" },
    { v: "a_to_b", label: `함께 — ${customer.name}님 거래를 ${other.name}님 장부에` },
    { v: "b_to_a", label: `함께 — ${other.name}님 거래를 ${customer.name}님 장부에` },
    ...(initial === "both_in" ? [{ v: "both_in" as const, label: `함께 — 두 분 다 ${headName(me.bill_to) ?? "대표"}님 장부에 (지금)` }] : []),
  ] : [];

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" />{relation ? "가족 연결 고치기" : "가족 연결"}</DialogTitle>
          <DialogDescription>따로 등록된 가족(아들·아버지 등)을 이어 두면 서로 바로 갈 수 있고, 미수를 한 장부에 모을 수도 있어요.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 min-w-0">
          <div className="space-y-1.5">
            <Label>이을 고객</Label>
            {relation ? (
              <p className="h-10 flex items-center rounded-md border px-3 text-sm font-semibold bg-muted/40">{relation.other_name}</p>
            ) : (
              <CustomerSearchInput value={otherText} onChange={(v) => { setOtherText(v); if (other && v !== other.name) setOther(null); }}
                onSelect={(c) => pick(c as unknown as { id: string; name: string; bill_to?: string | null })} placeholder="이름·전화로 찾기" />
            )}
          </div>

          {other && (
            <>
              <div className="space-y-1.5">
                <Label>무슨 사이예요?</Label>
                <div className="flex flex-wrap gap-1.5">
                  {RELATION_PAIRS.map(([a, b]) => {
                    const on = !custom && aRole === a && bRole === b;
                    return (
                      <button key={`${a}|${b}`} type="button" aria-pressed={on} onClick={() => { setCustom(false); setARole(a); setBRole(b); }}
                        className={cn("h-8 px-2.5 rounded-full border text-xs", on ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                        {a === b ? a : `${a} ↔ ${b}`}
                      </button>
                    );
                  })}
                  <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}
                    className={cn("h-8 px-2.5 rounded-full border text-xs", custom ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>직접 쓰기</button>
                </div>
                {custom && (
                  <div className="grid grid-cols-2 gap-2">
                    <Input value={aRole} maxLength={20} onChange={(e) => { setARole(e.target.value); setBRole(inverseRole(e.target.value)); }} placeholder={`${customer.name}님은 …`} className="h-9" />
                    <Input value={bRole} maxLength={20} onChange={(e) => setBRole(e.target.value)} placeholder={`${other.name}님은 …`} className="h-9" />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  <b className="text-foreground">{customer.name}</b>님은 {other.name}님의 <b className="text-foreground">{aRole || "…"}</b>,{" "}
                  <b className="text-foreground">{other.name}</b>님은 {customer.name}님의 <b className="text-foreground">{bRole || "…"}</b>{ieyo(bRole || "가족")}.
                </p>
              </div>

              {splitParenName(customer.name) && (
                <div className="rounded-2xl border p-3 space-y-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={renameOn} onCheckedChange={(v) => setRenameOn(!!v)} />
                    이름 정리: 「{customer.name}」 →
                  </label>
                  <Input value={newName} maxLength={100} disabled={!renameOn} onChange={(e) => setNewName(e.target.value)} className="h-9" />
                  <p className="text-xs text-muted-foreground">괄호에 적어 두던 가족 이름은 이 연결로 남아요.</p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>미수 (받을 돈)</Label>
                <div className="grid gap-1.5">
                  {BILLING_OPTIONS.map((o) => (
                    <button key={o.v} type="button" aria-pressed={billing === o.v} disabled={!canBill} onClick={() => setBilling(o.v)}
                      className={cn("min-h-10 px-3 py-2 rounded-xl border text-sm text-left disabled:opacity-60",
                        billing === o.v ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                      {o.label}{o.v === initial && <span className="ml-1 text-[11px] font-normal">(지금)</span>}
                    </button>
                  ))}
                </div>
                {hint && <p className="text-xs text-foreground">{hint}</p>}
                <p className="text-xs text-muted-foreground">
                  함께면 수리·부품 판매·기계 판매·거래 입력이 대표 장부에 이름표를 달고 적혀요. 이미 적힌 CSGM 거래와 그 자리에서 받은 돈도 옮겨 가고,
                  천년경영에서 넘어온 이월 잔액은 각자 장부에 그대로 남아요. 따로 관리해 달라는 분은 「따로」로 두세요.
                </p>
                {!canBill && <p className="text-xs text-amber-700 dark:text-amber-400">미수 함께·따로는 미수금 관리 권한이 있는 분이 바꿀 수 있어요.</p>}
              </div>

              <div className="space-y-1.5">
                <Label>메모 (선택)</Label>
                <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="예: 아버지 기계를 아들이 몰아요" className="h-9" />
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>닫기</Button>
          <Button onClick={save} disabled={busy || !other} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />}저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
