import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SheetRow } from "@/types/operations";
import {
  nameCore, pickBoardCustomer, pickBoardMachine, type BoardWork, type CustomerCand, type MachineCand,
} from "@/lib/boardRepairMatch";
import { phoneLikePattern } from "@/lib/onsiteRepair";
import { insuranceDescription, type WorkKinds } from "@/lib/boardInsurance";
import { fetchPartPrices } from "@/lib/diagramInventory";
import type { InsurancePrefill } from "@/components/insurance/InsuranceRepairModal";

const db = supabase as any;

/** 작업 줄 하나를 고칠 조건: 앱 id가 있으면 id, 없으면 지점+행 번호 */
const rowFilter = (q: any, row: SheetRow) =>
  row._id ? q.eq("id", row._id) : q.eq("branch", row._branch).eq("source_tab", "active").eq("row_index", row._rowIndex);

const GONE = "이 작업을 찾지 못했어요. 새로고침해 주세요.";

/** 이 작업에 들어 있는 수리 (보험/일반). 보험을 끄면 이어 둔 보험수리 건도 끊는다 */
export async function saveRowKinds(row: SheetRow, k: WorkKinds) {
  const patch: Record<string, unknown> = { insurance_work: k.insurance, general_work: k.insurance ? k.general : true };
  if (!k.insurance) patch.insurance_repair_id = null;
  const { data, error } = await rowFilter(db.from("operation_rows").update(patch), row).select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error(GONE);
}

/** 보험수리 건 잇기 / 끊기 (한 건은 한 작업에만) */
export async function linkRowInsurance(row: SheetRow, insuranceId: string | null) {
  const patch = insuranceId ? { insurance_repair_id: insuranceId, insurance_work: true } : { insurance_repair_id: null };
  const { data, error } = await rowFilter(db.from("operation_rows").update(patch), row).select("id");
  if (error) {
    if (error.code === "23505") throw new Error("이 보험수리 건은 이미 다른 작업과 이어져 있어요. 그 작업에서 먼저 끊어 주세요.");
    throw new Error(error.message);
  }
  if (!data?.length) throw new Error(GONE);
}

/** 작업현황판 손님 이름·전화로 고객 후보 (이름 앞부분 / 전화 끝자리) */
export async function lookupBoardCustomers(work: BoardWork): Promise<(CustomerCand & { address: string | null })[]> {
  const name = nameCore(work.customerName);
  const pat = phoneLikePattern(work.phone);
  if (!name && !pat) return [];
  const sel = "id, name, phone, phone2, address";
  const [byName, byPhone] = await Promise.all([
    name ? db.from("customers").select(sel).ilike("name", `${name.replace(/[%_]/g, "")}%`).limit(50) : Promise.resolve({ data: [] }),
    pat ? db.from("customers").select(sel).or(`phone.ilike.${pat},phone2.ilike.${pat}`).limit(50) : Promise.resolve({ data: [] }),
  ]);
  const seen = new Set<string>();
  return [...(byName.data ?? []), ...(byPhone.data ?? [])].filter((c: { id: string }) => !seen.has(c.id) && !!seen.add(c.id));
}

const boardWork = (row: SheetRow): BoardWork => ({
  customerName: row.손님성명, phone: row.전화번호, machineType: row.기계, model: row.품목, serial: row.제조번호 || undefined,
});

/** 「보험수리 새로 만들기」 칸 채우기: 고객·기계는 수리이력 전환과 같은 엄격한 규칙으로만 고른다 (못 고르면 비워 둔다) */
export async function insurancePrefillFromRow(row: SheetRow): Promise<InsurancePrefill> {
  const work = boardWork(row);
  const base: InsurancePrefill = {
    customerName: row.손님성명 || "",
    branch: row._branch,
    technician: row.수리기사 || "",
    description: insuranceDescription(row.손님요구사항),
    notes: `[작업현황판] ${row._branch} ${row.손님성명}${row.기계 || row.품목 ? ` - ${[row.기계, row.품목].filter(Boolean).join(" ")}` : ""}`,
  };
  try {
    const hit = pickBoardCustomer(work, await lookupBoardCustomers(work));
    if (!hit) return base;
    const c = hit.customer as CustomerCand & { address?: string | null };
    const out: InsurancePrefill = { ...base, customerId: c.id, customerName: c.name, customerPhone: c.phone ?? null, customerAddress: c.address ?? null };
    const { data: machines } = await db.from("machines").select("id, model_name, serial_number, classification").eq("customer_id", c.id);
    const m = pickBoardMachine(work, (machines ?? []) as MachineCand[]);
    if (m) {
      out.machineId = m.machine.id;
      out.machineModel = m.machine.model_name;
      out.machineName = `${m.machine.model_name} (${m.machine.serial_number})`;
    }
    return out;
  } catch {
    return base;
  }
}

/** 보험수리 화면: 어느 작업현황판 작업과 이어졌는지 */
export type BoardLink = {
  id: string; branch: string; customer_name: string | null; status_label: string | null; is_completed: boolean;
  general_work: boolean; insurance_repair_id: string;
};

export function useInsuranceBoardLinks() {
  return useQuery({
    queryKey: ["insurance-board-links"],
    queryFn: async () => {
      const { data, error } = await db.from("operation_rows")
        .select("id, branch, customer_name, status_label, is_completed, general_work, insurance_repair_id")
        .not("insurance_repair_id", "is", null);
      if (error) throw error;
      return new Map(((data ?? []) as BoardLink[]).map((r) => [r.insurance_repair_id, r]));
    },
    staleTime: 60_000,
  });
}

export function useRefreshBoardInsurance() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["insurance-board-links"] });
    qc.invalidateQueries({ queryKey: ["insurance-repairs"] });
  };
}

/** 수리내역의 보험 부품을 보험 견적에 넣는다. 단가가 0인 부품은 부품관리·얀마 공급가로 찾아 넣는다 */
export async function sendPartsToInsurance(
  insuranceId: string,
  parts: { id: string; part_code: string | null; unit_price: number }[],
): Promise<{ added: number; already: number; unused: number }> {
  const zero = parts.filter((p) => !(Number(p.unit_price) > 0) && p.part_code);
  const prices: Record<string, number> = {};
  if (zero.length) {
    try {
      const found = await fetchPartPrices([...new Set(zero.map((p) => p.part_code as string))]);
      for (const p of zero) {
        const v = found.get(p.part_code as string)?.price;
        if (v) prices[p.id] = v;
      }
    } catch { /* 단가는 보험 견적에서 고쳐도 된다 */ }
  }
  const { data, error } = await db.rpc("add_board_parts_to_insurance", {
    p_insurance_repair_id: insuranceId, p_part_ids: parts.map((p) => p.id), p_prices: prices,
  });
  if (error) throw new Error(error.message);
  return data as { added: number; already: number; unused: number };
}
