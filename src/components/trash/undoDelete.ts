import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type RestoreResult = { restored: number; skipped: number; missing_photos: number };

/** 휴지통 한 묶음 되살리기 (지운 사람 본인 또는 관리자) */
export async function restoreGroup(tx: number): Promise<RestoreResult> {
  const { data, error } = await db.rpc("restore_deleted", { p_tx: tx });
  if (error) throw new Error(error.message);
  return data as RestoreResult;
}

/** 방금 지운 것 되살리기: 그 자료가 들어 있는 가장 최근 묶음 */
export async function restoreLastDeleted(table: string, rowId: string): Promise<RestoreResult> {
  const { data, error } = await db.rpc("restore_last_deleted", { p_table: table, p_row_id: rowId });
  if (error) throw new Error(error.message);
  return data as RestoreResult;
}

export const missingPhotosNote = (r: RestoreResult) =>
  r.missing_photos > 0 ? `사진 ${r.missing_photos}장은 파일이 이미 지워져서 빠졌어요.` : undefined;

/**
 * 지운 뒤 알림: 「되살리기」를 누르면 바로 돌아오고, 놓쳐도 휴지통에서 되살릴 수 있다.
 * onRestored 에서 화면 목록을 다시 불러온다.
 */
export function toastDeleted(message: string, table: string, rowId: string, onRestored?: () => void, description?: string) {
  toast.success(message, {
    description: description ?? "실수였다면 「되살리기」를 누르세요. 메뉴 「휴지통」에서도 되살릴 수 있어요.",
    duration: 10_000,
    action: {
      label: "되살리기",
      onClick: () => {
        restoreLastDeleted(table, rowId)
          .then((r) => { toast.success("되살렸어요", { description: missingPhotosNote(r) }); onRestored?.(); })
          .catch((e: Error) => toast.error("되살리지 못했어요", { description: e.message }));
      },
    },
  });
}
