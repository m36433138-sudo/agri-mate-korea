import { Suspense, useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { DraftPrefill } from "@/components/RepairInputModal";
import { useRepairDrafts } from "@/hooks/useRepairDrafts";
import { useToast } from "@/hooks/use-toast";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { stockMachineLabel } from "@/lib/stockBoard";

const RepairInputModal = lazyWithRetry(() => import("@/components/RepairInputModal"));

/**
 * 작업현황판 수리내역 → 수리이력 등록 창. 재고 기계 작업이면 그 기계로 바로 연다 (손님 고르기 없음, DB가 재고 수리로 표시).
 * 작업현황판과, 다른 화면(내 업무·홈·중고 매물)에서 연 「수리 내역」 창이 같이 쓴다.
 */
export function useBoardRepairInput(onClosed?: () => void) {
  const { toast } = useToast();
  const { finalizeDraft } = useRepairDrafts();
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<DraftPrefill | null>(null);
  const [machine, setMachine] = useState<{ id: string; name: string } | null>(null);

  const transfer = useCallback(async (p: DraftPrefill) => {
    let found: { id: string; name: string } | null = null;
    if (p.machineId) {
      const { data: m } = await supabase.from("machines").select("id, model_name, serial_number, status").eq("id", p.machineId).maybeSingle();
      if (m) {
        found = { id: m.id, name: stockMachineLabel(m) };
        if (m.status !== "재고중") {
          toast({ title: `이 기계는 이제 「${m.status ?? "재고 아님"}」 상태예요`, description: "재고 수리가 아니라 그 기계 주인 수리로 들어가요. 맞는지 확인하고 저장해 주세요." });
        }
      } else {
        toast({ title: "이어 둔 재고 기계를 찾지 못했어요", description: "지워진 것 같아요. 손님·기계를 직접 골라 주세요." });
      }
    }
    setMachine(found);
    setPrefill(p);
    setOpen(true);
  }, [toast]);

  const dialog = prefill && (
    <Suspense fallback={null}>
      <RepairInputModal
        open={open}
        onOpenChange={(v) => { setOpen(v); if (!v) { setMachine(null); onClosed?.(); } }}
        machineId={machine?.id}
        machineName={machine?.name}
        draftPrefill={prefill}
        onDraftFinalized={(draftId) => { finalizeDraft.mutate(draftId); setPrefill(null); }}
      />
    </Suspense>
  );
  return { transfer, dialog };
}
