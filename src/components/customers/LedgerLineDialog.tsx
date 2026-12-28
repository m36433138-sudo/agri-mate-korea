import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ArrowRightLeft, ChevronRight, ExternalLink, Loader2, PencilLine, Printer, Trash2, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/components/partReceipts/receiptData";
import { mjBookLabel } from "@/components/customers/MjLedgerImportDialog";
import { useUserRole } from "@/hooks/useUserRole";
import { isOldBook, type LedgerLine } from "@/lib/customerLedger";
import { editBlock } from "@/lib/ledgerEdit";
import { deleteBlock, moveBlock } from "@/lib/ledgerMove";
import { signedWon } from "@/lib/ledgerSlip";
import { machineRepairsPath } from "@/lib/serviceLinks";
import { cn } from "@/lib/utils";

export const SOURCE_LABEL: Record<LedgerLine["source"], string> = {
  mjsoft: "천년경영", repair: "수리", part_sale: "부품판매", machine: "기계", insurance: "보험수리", manual: "직접 입력", app: "거래 입력", app_pay: "입금",
};
const won = (v: number) => v.toLocaleString("ko-KR");

/** 원래 거래가 있는 화면 (수리·기계·부품 판매) */
function useOrigin(l: LedgerLine | null) {
  return useQuery({
    queryKey: ["ledger-line-origin", l?.originType, l?.originId], enabled: !!l && (l.source === "repair" || l.source === "machine"), staleTime: 60_000,
    queryFn: async () => {
      if (l!.source === "machine") {
        const { data } = await db.from("machine_sales_history").select("machine_id").eq("id", l!.originId).maybeSingle();
        return { machineId: (data?.machine_id ?? null) as string | null, repair: null };
      }
      const { data } = await db.from("repairs")
        .select("*, bill:customers!repairs_bill_customer_id_fkey(name), machines(id, model_name, serial_number, customer_id, manufacturer, machine_type, customers(name))").eq("id", l!.originId).maybeSingle();
      return { machineId: (data?.machine_id ?? null) as string | null, repair: (data ?? null) as Record<string, unknown> | null };
    },
  });
}

/**
 * 원장 줄을 누르면 뜨는 창: 무엇이 적혀 있는지 보여 주고, 고치기 · 다른 고객으로 옮기기 · 지우기를 바로 누른다.
 * 못 하는 것은 버튼을 숨기지 않고 까닭과 어디서 하는지를 적는다.
 */
export function LedgerLineDialog({ line, onClose, canManage, edited, onEdit, onRepair, onMove, onDelete, onPrint, onFix }: {
  line: LedgerLine | null; onClose: () => void; canManage: boolean;
  /** 고친 줄이면 무엇이 어떻게 바뀌었는지 */
  edited?: string[];
  onEdit: (l: LedgerLine) => void; onRepair: (repair: Record<string, unknown>) => void; onMove: (l: LedgerLine) => void; onDelete: (l: LedgerLine) => void; onPrint: (l: LedgerLine) => void; onFix: () => void;
}) {
  const nav = useNavigate();
  const { isAdmin, hasPermission } = useUserRole();
  const { data: origin, isLoading } = useOrigin(line);
  if (!line) return null;
  const l = line, can = (p: string) => isAdmin || hasPermission(p);
  const go = (fn: () => void) => () => { onClose(); fn(); };
  const carry = l.kind === "carry" || l.kind === "adjust", old = isOldBook(l), sale = l.kind === "sale" || l.kind === "memo";
  const amount = l.kind === "payment" || l.kind === "discount" ? -(l.paid + l.discount) : l.total;
  const whole = l.source === "mjsoft" || l.source === "app_pay" || l.source === "manual" ? null : l.source === "machine" ? "같이 판 작업기·보상 중고까지 함께" : `같은 ${SOURCE_LABEL[l.source]} 한 건이 함께`;
  const rows: [string, string][] = [
    ["날짜", l.date], ...(l.qty != null ? [["수량 × 단가", `${l.qty < 0 ? `−${-l.qty}` : l.qty}${l.unit ?? ""} × ${won(l.unitPrice)}`] as [string, string]] : []),
    ...(l.kind === "sale" && l.total ? [["공급가 · 부가세", `${won(l.supply)} · ${won(l.vat)}`] as [string, string]] : []),
    ...(l.code ? [["부품번호", l.code] as [string, string]] : []),
    ["어디서 왔나요", l.source === "mjsoft" ? `${mjBookLabel(l.book ?? "new")} (천년경영에서 가져옴)` : `CSGM ${SOURCE_LABEL[l.source]}`],
    ...(l.forName ? [["원래 고객", l.forName] as [string, string]] : []),
  ];
  const block = editBlock(l);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-md max-h-[92vh] overflow-y-auto overflow-x-hidden gap-3">
        <DialogHeader className="text-left">
          <DialogTitle className="pr-6 leading-snug break-words">{l.name}{l.spec ? <span className="text-sm font-normal text-muted-foreground"> {l.spec}</span> : null}</DialogTitle>
          <DialogDescription className={cn("text-lg font-bold tabular-nums", amount < 0 ? "text-sky-700 dark:text-sky-300" : "text-foreground")}>{l.kind === "memo" ? "메모 줄" : signedWon(amount)}</DialogDescription>
        </DialogHeader>
        <dl className="rounded-2xl bg-muted/50 px-3 py-2 text-sm">
          {rows.map(([k, v]) => <div key={k} className="flex gap-3 py-0.5"><dt className="shrink-0 text-muted-foreground">{k}</dt><dd className="ml-auto min-w-0 break-words text-right tabular-nums">{v}</dd></div>)}
          {!!edited?.length && <div className="mt-1 border-t pt-1.5 text-xs text-amber-800 dark:text-amber-300">고친 줄이에요: {edited.join(", ")}</div>}
        </dl>

        {old ? <p className="text-sm text-muted-foreground">구천년(2025-10-31까지) 기록은 참고용이라 고치거나 지우지 않아요. 잔액에도 들어가지 않아요.</p>
          : carry ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">앞 장부에서 넘어온 잔액이에요. 직접 고치거나 지울 수 없고, 잔액이 다르면 「정정」으로 맞는 잔액을 적으면 돼요.</p>
              {canManage && <Act icon={PencilLine} title="잔액 정정하기" hint="맞는 잔액을 적고 까닭을 골라요" onClick={go(onFix)} />}
            </div>
          ) : !canManage ? (
            <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">고치기 · 옮기기 · 지우기는 「미수금 관리」 권한이 있어야 해요. 관리자에게 권한을 부탁하거나, 잘못된 줄을 알려 주세요.</p>
          ) : (
            <div className="space-y-2">
              {l.source === "repair" ? (
                <Act icon={PencilLine} title="수리 이력 고치기" hint={can("manage_repairs") ? "날짜·부품·공임을 고치면 원장도 바로 바뀌어요" : "「수리 관리」 권한이 있어야 고칠 수 있어요"} busy={isLoading}
                  disabled={!can("manage_repairs") || !origin?.repair} onClick={go(() => onRepair(origin!.repair))} />
              ) : l.source === "insurance" ? (
                <Act icon={PencilLine} title="보험수리에서 보기" hint={can("view_insurance") || can("manage_insurance") ? block! : "「보험수리」 권한이 있어야 열 수 있어요"}
                  disabled={!(can("view_insurance") || can("manage_insurance"))} onClick={go(() => nav(`/insurance-repairs?bill=${l.originId}`))} />
              ) : block ? (
                <Act icon={PencilLine} title="기계 화면에서 고치기" hint={block} busy={isLoading} disabled={!origin?.machineId} onClick={go(() => nav(`/machines/${origin!.machineId}`))} />
              ) : (
                <Act icon={PencilLine} title="고치기" hint={l.kind === "memo" ? "날짜·내용" : l.kind === "payment" || l.kind === "discount" ? "날짜·금액·메모" : l.source === "machine" ? "판매일·판매가" : l.source === "part_sale" ? "날짜·수량·단가" : "날짜·품목·수량·금액"} onClick={go(() => onEdit(l))} />
              )}
              {!moveBlock(l) && <Act icon={ArrowRightLeft} title="다른 고객으로 옮기기" hint={whole ? `${whole} 옮겨져요` : "엉뚱한 분께 올렸거나 대신 계산할 때"} onClick={go(() => onMove(l))} />}
              {!deleteBlock(l) && <Act icon={Trash2} danger title="지우기" hint={whole ? `${whole} 지워져요 · 되살릴 수 있어요` : "처음부터 안 넣은 것처럼 · 되살릴 수 있어요"} onClick={go(() => onDelete(l))} />}
            </div>
          )}
        {!carry && !old && (sale || l.source === "part_sale") && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-2 text-sm">
            <Mini icon={Printer} onClick={go(() => onPrint(l))}>이 날 거래명세서</Mini>
            {l.source === "repair" && origin?.machineId && <Mini icon={ExternalLink} onClick={go(() => nav(machineRepairsPath(origin.machineId!, l.originId!)))}>기계에서 이 수리 보기</Mini>}
            {l.source === "machine" && !block && origin?.machineId && <Mini icon={ExternalLink} onClick={go(() => nav(`/machines/${origin.machineId}`))}>기계 화면 보기</Mini>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Act({ icon: Icon, title, hint, onClick, danger, disabled, busy }: { icon: LucideIcon; title: string; hint: string; onClick: () => void; danger?: boolean; disabled?: boolean; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy}
      className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-2.5 text-left transition-colors hover:bg-muted/60 disabled:opacity-60 disabled:hover:bg-transparent", danger && "hover:border-destructive/50 hover:bg-destructive/5")}>
      {busy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" /> : <Icon className={cn("h-5 w-5 shrink-0", danger ? "text-destructive" : "text-primary")} />}
      <span className="min-w-0 flex-1"><span className={cn("block text-sm font-semibold", danger && "text-destructive")}>{title}</span><span className="block break-words text-xs text-muted-foreground">{hint}</span></span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
function Mini({ icon: Icon, onClick, children }: { icon: LucideIcon; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="inline-flex h-9 items-center gap-1.5 text-muted-foreground hover:text-foreground"><Icon className="h-4 w-4" />{children}</button>;
}
