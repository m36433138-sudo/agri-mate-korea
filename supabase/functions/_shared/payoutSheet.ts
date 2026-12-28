/**
 * 「인사관리」 시트의 달별 탭(초과수당)을 읽고 지급·사인 칸을 체크하는 규칙.
 * hr-overtime-sheet 함수와 화면(src/lib/payoutSheet.ts)이 같이 쓴다. 여기에는 Deno·네트워크를 쓰지 않는다 (시험이 그대로 부른다).
 * 직원에게는 본인 줄만 나간다: 본인 이름은 화면이 아니라 서버가 employees 에서 읽은 것을 쓴다.
 */
export type PayoutRow = {
  /** 시트의 줄 번호 (1부터) */ rowIndex: number;
  name: string; periodStart: string; periodEnd: string;
  hours: number | null; amount: number | null; bonus: number | null; total: number | null;
  /** H 지급 여부 / I 사인 여부 체크 */ paidChecked: boolean; signedChecked: boolean;
};
/** 줄 주인을 가리는 데 쓰는 본인 정보 (namesake: 같은 이름의 직원이 또 있음 → 시트에 「이름(지점)」으로 적혀야 본인 줄) */
export type Person = { name: string; branch: string | null; namesake: boolean };

/** 이름 비교용: 띄어쓰기와 괄호를 뺀다 (SQL _name_key 와 같은 규칙) */
export const nameKey = (s: unknown) => String(s ?? "").replace(/[\s()（）·]/g, "");
export function isMyName(cell: unknown, me: Person | null): boolean {
  const k = nameKey(cell);
  if (!me || !k || !nameKey(me.name)) return false;
  if (me.branch && k === nameKey(me.name + me.branch)) return true;
  return !me.namesake && k === nameKey(me.name);
}

const cellText = (v: unknown) => (v == null ? "" : String(v).trim());
const cellNumber = (v: unknown): number | null => {
  const t = cellText(v).replace(/[^0-9.-]/g, "");
  const n = t && /\d/.test(t) ? Number(t) : NaN;
  return Number.isFinite(n) ? n : null;
};
const isChecked = (v: unknown) => ["TRUE", "Y", "1", "V", "O", "✓", "✔"].includes(cellText(v).toUpperCase());

/** 시트 날짜 칸("2026. 6. 27", "9-18", "20260919")을 「2026.06.27」로 */
export function sheetDate(raw: unknown, refYear?: number): string {
  const s = cellText(raw);
  const p = (x: string) => x.padStart(2, "0");
  let m = s.match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/);
  if (m) return `${m[1]}.${p(m[2])}.${p(m[3])}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}.${m[2]}.${m[3]}`;
  m = s.match(/^(\d{1,2})[.\-/]\s*(\d{1,2})\.?$/);
  if (m) return `${refYear ?? new Date(Date.now() + 9 * 3600_000).getUTCFullYear()}.${p(m[1])}.${p(m[2])}`;
  return s;
}

const isHeader = (name: unknown) => nameKey(name) === "기사이름";
const isTotal = (name: string) => /총합|합계/.test(name);
/** 초과수당 탭인지: 위쪽 줄에 「기사 이름」 머리글이 있다 */
export const isPayoutTab = (values: unknown[][]) => values.slice(0, 6).some((r) => isHeader(r?.[0]));

/** A 이름 · B 시작 · C 끝 · D 시간 · E 추가수당 · F 보너스 · G 총금액 · H 지급 · I 사인. 머리글 위(제목)는 줄로 세지 않는다 */
export function parsePayoutRows(values: unknown[][]): PayoutRow[] {
  const out: PayoutRow[] = [];
  const head = values.findIndex((r) => isHeader(r?.[0]));
  values.forEach((raw, i) => {
    const name = cellText(raw?.[0]);
    if (i <= head || !name || isHeader(name) || isTotal(name)) return;
    const refYear = Number(cellText(raw[1]).match(/^\d{4}/)?.[0]) || undefined;
    out.push({
      rowIndex: i + 1, name, periodStart: sheetDate(raw[1]), periodEnd: sheetDate(raw[2], refYear),
      hours: cellNumber(raw[3]), amount: cellNumber(raw[4]), bonus: cellNumber(raw[5]), total: cellNumber(raw[6]),
      paidChecked: isChecked(raw[7]), signedChecked: isChecked(raw[8]),
    });
  });
  return out;
}

/** 본인 줄과 머리글만 남긴다. 줄 번호가 밀리지 않게 나머지는 빈 줄로 둔다 (제목 줄에도 합계가 있을 수 있어 비운다) */
export const onlyMine = (values: unknown[][], me: Person | null): unknown[][] =>
  values.map((r) => (isHeader(r?.[0]) || isMyName(r?.[0], me) ? r : []));

// ── 서버가 하는 일 (시트 읽고 쓰기는 밖에서 넣어 준다) ──
export type SheetIO = {
  titles: () => Promise<string[]>;
  /** 여러 범위를 한 번에 읽는다 (넣은 순서대로) */
  read: (ranges: string[]) => Promise<unknown[][][]>;
  write: (range: string, values: unknown[][]) => Promise<void>;
};
export type Reply = { status: number; body: Record<string, unknown> };
const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;
const refuse = (status: number, error: string): Reply => ({ status, body: { error } });

export async function payoutAction(
  body: Record<string, unknown>, who: { admin: boolean; me: Person | null }, io: SheetIO,
): Promise<Reply> {
  const action = String(body.action ?? "");
  if (!who.admin && !who.me) return refuse(403, "내 직원 정보가 계정에 이어져 있지 않아요. 관리자에게 말해 주세요");

  if (action === "listTabs") {
    const all = await io.titles();
    if (!all.length) return { status: 200, body: { tabs: [] } };
    const cols = await io.read(all.map((t) => `${q(t)}!A1:A200`));
    const pay = all.filter((_, i) => isPayoutTab(cols[i] ?? []));
    if (who.admin) return { status: 200, body: { tabs: pay.length ? pay : all } };
    return { status: 200, body: { tabs: pay.filter((t) => (cols[all.indexOf(t)] ?? []).some((r) => isMyName(r?.[0], who.me))) } };
  }

  const tab = String(body.tab ?? "");
  if (action === "readRows") {
    if (!tab) return refuse(400, "어느 달인지 골라 주세요");
    const [values] = await io.read([`${q(tab)}!A1:I200`]);
    if (who.admin) return { status: 200, body: { values: values ?? [] } };
    if (!isPayoutTab(values ?? [])) return refuse(403, "볼 수 없는 탭이에요");
    return { status: 200, body: { values: onlyMine(values, who.me) } };
  }

  // 칸 체크: 직원은 자기 줄의 「사인 여부」만, 관리자는 「지급 여부」까지. 쓰기 전에 그 줄이 아직 그 사람 줄인지 다시 읽어 본다.
  if (action === "markPaidAndSigned") {
    const row = Number(body.rowIndex);
    if (!tab || !Number.isInteger(row) || row < 1 || row > 2000) return refuse(400, "시트의 어느 줄인지 알 수 없어요");
    const [cells] = await io.read([`${q(tab)}!A${row}:I${row}`]);
    const name = cellText(cells?.[0]?.[0]);
    const moved = () => refuse(409, "그 사이 시트의 줄이 바뀌었어요. 새로고침한 뒤 다시 해 주세요");
    if (!name || isHeader(name) || isTotal(name)) return moved();
    if (body.name != null && nameKey(body.name) !== nameKey(name)) return moved();
    if (!who.admin && !isMyName(name, who.me)) return refuse(403, "내 줄에만 표시할 수 있어요");
    const done: string[] = [];
    if (body.signed === true) { await io.write(`${q(tab)}!I${row}`, [["TRUE"]]); done.push("signed"); }
    if (who.admin && typeof body.paid === "boolean") { await io.write(`${q(tab)}!H${row}`, [[body.paid ? "TRUE" : "FALSE"]]); done.push("paid"); }
    return { status: 200, body: { success: true, done } };
  }
  return refuse(400, "모르는 요청이에요. 화면을 새로고침해 주세요");
}
