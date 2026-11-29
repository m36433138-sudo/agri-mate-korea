import { sendPush } from "@/lib/appPush";
import { splitNames, type StaffEntry } from "@/hooks/useTechnicians";

/** 작업현황판 「조달/필요사항」을 적으면 알림 받을 사람 (마지막 선택을 이 기기에 기억, 처음엔 사무팀) */
const KEY = "ops.procureNotifyTo";
export function rememberedProcureTo(staff: StaffEntry[]): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved != null) return saved;
  } catch { /* 기억을 못 읽으면 사무팀으로 */ }
  return defaultProcureTo(staff);
}
export function rememberProcureTo(v: string) {
  try { localStorage.setItem(KEY, v); } catch { /* 기억 못 해도 이번엔 보낸다 */ }
}
export const defaultProcureTo = (staff: StaffEntry[]) => staff.filter((s) => s.team === "사무팀").map((s) => s.name).join(", ");

/** 알림 글: 누구 기계에 무엇이 필요한지 */
export function procureNotice(row: { branch: string; rowIndex: number; customer?: string | null; machine?: string | null; model?: string | null }, content: string, by?: string | null) {
  const who = [row.customer, [row.machine, row.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  return {
    title: `부품 조달${who ? ` · ${who}` : ""}`,
    body: [content.replace(/\s+/g, " ").trim().slice(0, 120), [`${row.branch} 작업현황판`, by && `요청 ${by}`].filter(Boolean).join(" · ")].join("\n"),
    url: "/dashboard/operations",
    tag: `procure-${row.branch}-${row.rowIndex}`,
  };
}

export async function notifyProcure(to: string, notice: ReturnType<typeof procureNotice>) {
  const names = splitNames(to);
  if (!names.length) return null;
  return sendPush("repair", { employee_names: names }, notice);
}
