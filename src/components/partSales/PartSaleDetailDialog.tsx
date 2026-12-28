import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { formatPrice } from "@/lib/formatters";
import { ExternalLink, Printer, Trash2, Undo2, UserPlus } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { PartReturnDialog } from "@/components/customers/PartReturnDialog";
import type { PartSaleRow } from "./types";
import { buyerOf, PAYMENT_MODE_LABELS } from "./types";
import { StatementPrintDialog } from "@/components/print/StatementPrintDialog";
import { partSaleToStatement } from "@/lib/printPartSale";
import { toastDeleted } from "@/components/trash/undoDelete";
import { AssignBuyerDialog } from "@/components/sales/AssignBuyerDialog";

export function PartSaleDetailDialog({ sale, onClose, canManage, printNow = false }: {
  sale: PartSaleRow | null; onClose: () => void; canManage: boolean;
  /** 열자마자 거래명세서 인쇄 창까지 (저장 뒤 결과 창에서 올 때) */
  printNow?: boolean;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const saleId = sale?.id;
  useEffect(() => { setPrintOpen(!!saleId && printNow); }, [saleId, printNow]);
  // 부품 반납: 고객 판매는 그 고객 원장에 빼기 줄로(거래 입력 권한 = 미수금 관리), 이름 없는 손님 판매는 안내
  const { isAdmin, hasPermission } = useUserRole();
  const canReturn = isAdmin || hasPermission("manage_receivables");
  const [returnOpen, setReturnOpen] = useState(false);
  const [walkinInfo, setWalkinInfo] = useState(false);
  // 고객 없는 판매: 산 사람을 알게 되면 고객에게 잇거나, 안 적힌 것은 현장 손님 장부에 넣는다
  const canAssign = canReturn || hasPermission("manage_part_sales");
  const [assignOpen, setAssignOpen] = useState(false);

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).rpc("delete_part_sale", { _sale_id: id });
      if (error) throw error;
    },
    onSuccess: (_, id) => {
      const refresh = () => ["part-sales", "customer-part-sales", "finance", "customer-receivables", "inventory", "outside-sales", "vat-summary"].forEach((k) =>
        qc.invalidateQueries({ queryKey: [k] }));
      refresh();
      toastDeleted("판매를 취소했어요", "part_sales", id, refresh, "재고를 되돌리고 연결된 미수금도 지웠어요. 실수였다면 「되살리기」를 누르세요.");
      setConfirm(false);
      onClose();
    },
    onError: (e: any) => toast({ title: "취소하지 못했어요", description: e.message, variant: "destructive" }),
  });

  if (!sale) return null;
  const items = sale.part_sale_items ?? [];
  const receivable = Number(sale.total_amount) - Number(sale.paid_amount);

  return (
    <>
      <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              부품 판매 · {sale.sale_date}
              <Badge variant="outline">{sale.branch}</Badge>
              <Badge className={sale.payment_mode === "paid" ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400"}>
                {PAYMENT_MODE_LABELS[sale.payment_mode]}
              </Badge>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">구매자</span>
              {sale.customer_id ? (
                <Link to={`/customers/${sale.customer_id}`} className="font-semibold hover:text-primary flex items-center gap-1">
                  {buyerOf(sale)} <ExternalLink className="h-3 w-3 opacity-60" />
                </Link>
              ) : (
                <span className="font-semibold">{buyerOf(sale)} <span className="text-xs font-normal text-muted-foreground">({sale.walkin ? `현장 손님 장부 · ${sale.branch}` : "고객 없음 · 거래 원장에 없음"})</span></span>
              )}
              {(sale.customers?.phone ?? sale.buyer_phone) && (
                <span className="text-muted-foreground">{sale.customers?.phone ?? sale.buyer_phone}</span>
              )}
            </div>

            <div className="rounded-xl border border-border/60 divide-y divide-border/40">
              {items.map((it) => (
                <div key={it.id} className="px-3 py-2 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="truncate">
                      <span className="font-mono text-xs text-muted-foreground mr-1.5">{it.part_code}</span>
                      {it.part_name}
                    </p>
                  </div>
                  <span className="text-muted-foreground tabular-nums shrink-0">{it.quantity} × {formatPrice(it.unit_price)}</span>
                  <span className="w-24 text-right font-semibold tabular-nums shrink-0">{formatPrice(it.quantity * it.unit_price)}</span>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-muted/40 p-4 space-y-1.5">
              <div className="flex justify-between"><span className="text-muted-foreground">소계</span><span className="tabular-nums">{formatPrice(sale.subtotal)}</span></div>
              {Number(sale.discount) > 0 && (
                <div className="flex justify-between"><span className="text-muted-foreground">할인</span><span className="tabular-nums">-{formatPrice(sale.discount)}</span></div>
              )}
              <div className="flex justify-between font-bold text-base"><span>합계</span><span className="tabular-nums">{formatPrice(sale.total_amount)}</span></div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">받은 금액{sale.payment_method ? ` (${sale.payment_method})` : ""}</span>
                <span className="tabular-nums">{formatPrice(sale.paid_amount)}</span>
              </div>
              {receivable > 0 && (
                <div className="flex justify-between text-destructive font-semibold">
                  <span>판매 당시 미수금</span><span className="tabular-nums">{formatPrice(receivable)}</span>
                </div>
              )}
            </div>
            {receivable > 0 && (
              <p className="text-xs text-muted-foreground">
                입금 처리는 <Link to="/receivables" className="text-primary hover:underline">미수금 관리</Link>에서 해주세요.
              </p>
            )}
            {sale.notes && <p className="text-muted-foreground">메모: {sale.notes}</p>}
            {!sale.customer_id && canAssign && (
              <div className="rounded-xl border border-dashed p-3 flex flex-wrap items-center gap-2">
                <p className="flex-1 min-w-[12rem] text-xs text-muted-foreground">
                  {sale.walkin ? "누가 샀는지 알게 되면 고객에게 이어요. 받은 돈까지 그 고객 거래 원장으로 같이 옮겨 가요."
                    : "산 사람이 고객이면 이어 주세요. 이으면 그 고객 거래 원장에 적혀요."}
                </p>
                <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}><UserPlus className="h-4 w-4 mr-1" /> 구매자 고객 연결</Button>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            {canManage && (
              <Button variant="ghost" className="text-destructive mr-auto" onClick={() => setConfirm(true)}>
                <Trash2 className="h-4 w-4 mr-1" /> 판매 취소
              </Button>
            )}
            {(canReturn || canManage) && (
              <Button variant="outline" onClick={() => (sale.customer_id && canReturn ? setReturnOpen(true) : setWalkinInfo(true))}>
                <Undo2 className="h-4 w-4 mr-1" /> 반납
              </Button>
            )}
            <Button variant="outline" onClick={() => setPrintOpen(true)}>
              <Printer className="h-4 w-4 mr-1" /> 거래명세서 인쇄
            </Button>
            <Button onClick={onClose}>닫기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {sale && <StatementPrintDialog doc={partSaleToStatement(sale)} open={printOpen} onOpenChange={setPrintOpen} />}
      {sale.customer_id && canReturn && (
        <PartReturnDialog open={returnOpen} onOpenChange={setReturnOpen} saleId={sale.id}
          customer={{ id: sale.customer_id, name: buyerOf(sale) }} />
      )}

      {!sale.customer_id && canAssign && (
        <AssignBuyerDialog open={assignOpen} onOpenChange={setAssignOpen} onDone={onClose} target={{
          kind: "part_sale", id: sale.id, title: (items[0]?.part_name ?? "부품") + (items.length > 1 ? ` 외 ${items.length - 1}가지` : ""), date: sale.sale_date, amount: Number(sale.total_amount),
          buyer: sale.buyer_name, walkin: !!sale.walkin, branch: sale.branch, method: sale.payment_method,
        }} />
      )}

      <AlertDialog open={walkinInfo} onOpenChange={setWalkinInfo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>부품 반납</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {sale.customer_id ? (
                  <p>반납은 거래 원장에 빼기 줄로 넣어요. 미수금 관리 권한이 있는 분께 부탁해 주세요.</p>
                ) : (
                  <>
                    <p><b>전부</b> 돌려받았으면 「판매 취소」를 누르세요. 부품이 {sale.branch} 재고로 돌아가고 받은 돈 기록도 지워져요.</p>
                    <p><b>일부만</b> 돌려받았으면 이 창의 「구매자 고객 연결」로 손님을 고객에게 이은 뒤, 「반납」을 다시 눌러 돌려받은 부품만 골라 주세요.</p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>닫기</AlertDialogCancel>
            {!sale.customer_id && canManage && (
              <AlertDialogAction onClick={() => { setWalkinInfo(false); setConfirm(true); }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90">판매 취소로</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 판매를 취소할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              판매한 부품 수량이 {sale.branch} 재고로 돌아가고, 이 판매로 생긴 미수금과 그 입금 기록도 함께 지워져요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>그대로 두기</AlertDialogCancel>
            <AlertDialogAction onClick={() => del.mutate(sale.id)} disabled={del.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              판매 취소
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
