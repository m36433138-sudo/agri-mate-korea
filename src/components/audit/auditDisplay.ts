import { changeLines, fieldLabel, formatValue, type AuditEntry } from "@/lib/audit";

export const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { year: "2-digit", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export type AuditSubject = { name: string; code?: string; branch?: string };

// 등록·삭제·되살림의 원본 값과, 수정 기록을 식별하려고 보충한 현재 값을 섞지 않는다.
export function recordedStock(e: AuditEntry): AuditSubject | undefined {
  if (e.table_name !== "inventory" || e.action === "수정") return;
  const { part_name, part_code, branch } = e.changed ?? {};
  if (typeof part_name !== "string" && typeof part_code !== "string") return;
  return {
    name: typeof part_name === "string" ? part_name : "",
    code: typeof part_code === "string" ? part_code : undefined,
    branch: typeof branch === "string" ? branch : undefined,
  };
}

export type AuditLine = { label: string; before?: string; after: string; delta?: number };

export function auditDisplay(e: AuditEntry): AuditLine[] {
  const changes = { ...e.changed };
  const lines: AuditLine[] = [];
  const editing = e.action === "수정";
  const stock = e.table_name === "inventory";
  if (recordedStock(e)) {
    delete changes.part_name;
    delete changes.part_code;
    delete changes.branch;
  }
  // 아래 필드만 구조화한다. 다른 자료의 숨김·금액 비공개 규칙은 changeLines 단일 경로를 유지한다.
  const fields = stock
    ? [
        "quantity",
        "location_main",
        "location_sub",
        "branch",
        "part_code",
        "part_name",
        ...(editing ? ["min_stock", "purchase_price", "sales_price"] : []),
      ]
    : e.table_name === "finance_payments"
      ? ["amount", "paid_date", "method"]
      : [];
  for (const key of fields) {
    if (!(key in changes)) continue;
    const value = changes[key];
    if (editing && (!Array.isArray(value) || value.length !== 2)) continue;
    delete changes[key];
    if (!editing && (value == null || value === "")) continue;
    const [old, next] = editing ? (value as unknown[]) : [undefined, value];
    const display = (v: unknown) =>
      typeof v === "number" && ["amount", "purchase_price", "sales_price"].includes(key)
        ? formatValue(v) + "원"
        : formatValue(v);
    lines.push({
      label: fieldLabel(key, e.table_name),
      before: editing ? display(old) : undefined,
      after: display(next),
      delta: key === "quantity" && typeof old === "number" && typeof next === "number" ? next - old : undefined,
    });
  }
  for (const text of changeLines({ ...e, changed: changes })) {
    const i = text.indexOf(": ");
    lines.push({ label: i < 0 ? "" : text.slice(0, i), after: i < 0 ? text : text.slice(i + 2) });
  }
  return lines;
}
