import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpenText, MoreHorizontal, Pencil, Plus, Unlink, Users } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RelationDialog } from "@/components/customers/RelationDialog";
import { deleteRelation, invalidateFamily, useCustomerFamily } from "@/components/customers/familyData";
import { billingState, type FamilyRelation } from "@/lib/customerFamily";
import { cn } from "@/lib/utils";

const won = (v: number) => `${v.toLocaleString("ko-KR")}원`;

/**
 * 고객 상세 「가족·관계」: 이어 둔 가족, 미수 함께(대표 장부)/따로.
 * 잇기·고치기는 고객 수정 권한(canEdit), 미수 함께/따로는 미수금 관리 권한(canBill).
 */
export function CustomerFamilyCard({ customer, canEdit, canBill }: {
  customer: { id: string; name: string };
  canEdit: boolean;
  canBill: boolean;
}) {
  const qc = useQueryClient();
  const { data: fam } = useCustomerFamily(customer.id);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<FamilyRelation | null>(null);
  const [unlinking, setUnlinking] = useState<FamilyRelation | null>(null);
  const [separate, setSeparate] = useState(true);
  const [busy, setBusy] = useState(false);

  if (!fam) return null;
  const empty = !fam.relations.length && !fam.head && !fam.members.length;
  if (empty && !canEdit) return null;

  const me = { id: customer.id, bill_to: fam.bill_to };
  const stateOf = (r: FamilyRelation) => billingState(me, { id: r.other_id, bill_to: r.other_bill_to });
  const together = (r: FamilyRelation) => stateOf(r) === "a_to_b" || stateOf(r) === "b_to_a";

  // 관계 줄에 이미 「미수 함께」 표시가 붙는 사람은 위 안내에서 빼다 (같은 말을 두 번 하지 않게)
  const inRelations = (id: string) => fam.relations.some((r) => r.other_id === id);
  const headNote = fam.head && !inRelations(fam.head.id) ? fam.head : null;
  const extraMembers = fam.members.filter((m) => !inRelations(m.id));

  const openNew = () => { setEditing(null); setEditOpen(true); };
  const openEdit = (r: FamilyRelation) => { setEditing(r); setEditOpen(true); };

  const unlink = async () => {
    if (!unlinking) return;
    setBusy(true);
    try {
      await deleteRelation(unlinking.id, canBill && together(unlinking) && separate);
      toast.success(`${unlinking.other_name}님과 연결을 끊었어요`);
      invalidateFamily(qc);
      setUnlinking(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader className={cn("flex flex-row flex-wrap items-center justify-between gap-3 space-y-0", empty ? "py-4" : "pb-3")}>
        <CardTitle className="min-w-0 text-base font-semibold flex items-center gap-2">
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" /> 가족·관계
          {fam.relations.length > 0 && <span className="text-xs font-normal text-muted-foreground">{fam.relations.length}명</span>}
          {empty && <span className="text-xs font-normal text-muted-foreground">없음</span>}
        </CardTitle>
        {canEdit && (
          <Button size="sm" variant="outline" className="gap-1" onClick={openNew}><Plus className="h-4 w-4" />가족 연결</Button>
        )}
      </CardHeader>
      {!empty && <CardContent className="space-y-3">
        {headNote && (
          <div className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm">
            <BookOpenText className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <span className="min-w-0 flex-1">
              <b>미수 함께</b> · 이 고객의 수리·판매 거래는{" "}
              <Link to={`/customers/${headNote.id}`} className="font-semibold text-primary hover:underline">{headNote.name}</Link>님 장부(대표)에 적어요.
              {(fam.outstanding[headNote.id] ?? 0) !== 0 && <span className="block text-xs tabular-nums text-muted-foreground">대표 장부 잔액 {won(fam.outstanding[headNote.id] ?? 0)}</span>}
            </span>
          </div>
        )}
        {extraMembers.length > 0 && (
          <div className="flex items-start gap-2 rounded-2xl bg-primary/[0.06] px-4 py-3 text-sm">
            <BookOpenText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              이 장부에 함께 적는 가족:{" "}
              {extraMembers.map((m, i) => (
                <span key={m.id}>{i > 0 && ", "}<Link to={`/customers/${m.id}`} className="font-semibold text-primary hover:underline">{m.name}</Link></span>
              ))}
              <span className="text-muted-foreground"> — 거래 원장에 이름표가 붙어요.</span>
            </span>
          </div>
        )}

        {fam.relations.length > 0 && (
          <ul className="divide-y rounded-2xl border overflow-hidden">
            {fam.relations.map((r) => {
              const st = stateOf(r);
              const owe = fam.outstanding[r.other_id] ?? 0;
              return (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold shrink-0">{r.other_name.charAt(0)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link to={`/customers/${r.other_id}`} className="font-semibold hover:text-primary truncate">{r.other_name}</Link>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">{r.other_role}</span>
                      {st !== "separate" && (
                        <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[11px] font-semibold">
                          {st === "a_to_b" ? `미수 함께 · ${r.other_name}님 장부` : st === "b_to_a" ? "미수 함께 · 이 장부" : "미수 함께 · 대표 장부"}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground break-words">
                      {r.other_phone || "전화 없음"}
                      {owe !== 0 && <> · 미수 <b className={cn("tabular-nums", owe > 0 ? "text-rose-600 dark:text-rose-400" : "text-sky-700 dark:text-sky-300")}>{won(owe)}</b></>}
                      {r.note && <> · {r.note}</>}
                    </p>
                  </div>
                  {canEdit && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={`${r.other_name} 연결 메뉴`}><MoreHorizontal className="h-5 w-5" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onSelect={() => openEdit(r)}><Pencil className="h-4 w-4 mr-2" />관계·미수 바꾸기</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => { setSeparate(true); setUnlinking(r); }} className="text-destructive focus:text-destructive">
                          <Unlink className="h-4 w-4 mr-2" />연결 끊기
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>}

      {canEdit && (
        <RelationDialog open={editOpen} onOpenChange={setEditOpen} customer={customer} family={fam} relation={editing} canBill={canBill} />
      )}
      <AlertDialog open={!!unlinking} onOpenChange={(v) => !v && !busy && setUnlinking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{unlinking?.other_name}님과 연결을 끊을까요?</AlertDialogTitle>
            <AlertDialogDescription>두 고객 정보는 그대로 남고, 가족 연결만 없어져요.</AlertDialogDescription>
          </AlertDialogHeader>
          {unlinking && together(unlinking) && (
            canBill ? (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={separate} onCheckedChange={(v) => setSeparate(!!v)} />
                미수도 따로로 (각자 장부로 되돌리기)
              </label>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-400">미수 함께는 그대로 남아요. 따로로 바꾸려면 미수금 관리 권한이 있는 분께 부탁해 주세요.</p>
            )
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>취소</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void unlink(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">끊기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
