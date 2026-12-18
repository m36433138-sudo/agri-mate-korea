import type { PageText } from "./pdfDiagramExtract";

export type ModelColumn = { key: string; model: string };
export type ModelUsage = ModelColumn & { qty: number | null; from?: string };
export type Fitment = {
  no: string;
  models: ModelUsage[];
  change?: string;
  remark?: string;
  detail?: string;
};

export const changes: Record<string, string> = {
  N: "신품을 구형에 사용 가능",
  Q: "구품을 신형에 사용 가능",
  R: "신·구품 양방향 호환",
  S: "신·구품 호환 불가",
  W: "새로 추가",
  Z: "폐지",
  F: "세트로 함께 교체해야 호환",
  K: "수량 변경",
};

const center = (i: PageText) => i.x + i.w / 2;
const byX = (a: PageText, b: PageText) => a.x - b.x;
const byY = (a: PageText, b: PageText) => a.y - b.y;
const sameLine = (a: PageText, b: PageText) => Math.abs(a.y + a.h - b.y - b.h) < Math.min(a.h, b.h) * 0.55;

export function coverEdition(items: PageText[]) {
  const id = items.find(i => /^0[A-Z0-9]{4,}-[A-Z0-9]{5,}$/i.test(i.str.trim()));
  const update = items.find(i => /^last update$/i.test(i.str.trim()));
  if (!id || !update) return "";
  const date = items.find(i => i.x > update.x && sameLine(i, update))?.str.trim();
  return [id.str.trim(), date].filter(Boolean).join(" · ");
}

// 비고 번호(R열)만으로 다른 부품을 추정하지 않고 같은 쪽의 해당 비고를 읽는다.
function footnotes(items: PageText[]) {
  const head = items.find(i => i.str === "비고");
  const notes = new Map<string, string>();
  if (!head) return notes;
  const lines: PageText[][] = [];
  for (const i of items.filter(i => i.y > head.y + head.h / 2 && !/copyright/i.test(i.str)).sort(byY)) {
    const last = lines[lines.length - 1];
    if (last && sameLine(last[0], i)) last.push(i);
    else lines.push([i]);
  }
  let key = "";
  for (const line of lines) {
    const text = line.sort(byX).map(i => i.str).join(" ");
    if (/^多+$/.test(text) || text.includes("CONTINUE")) continue;
    const num = text.match(/^\((\d+)\)/);
    if (num) key = num[1];
    if (key) notes.set(key, [notes.get(key), text].filter(Boolean).join(" ").slice(0, 350));
  }
  return notes;
}

/** (A)=모델과 수량 칸 (A)는 쪽마다 다시 연결한다. 빈 수량 칸을 밀어서 채우지 않는다. */
export function yanmarTable(items: PageText[], header: PageText) {
  const labels = new Map<string, string>();
  for (const i of items) {
    if (i.y >= header.y) continue;
    const m = i.str.match(/^\(([A-F])\)\s*=\s*([A-Z0-9-]+)(?:,.*)?$/i);
    if (m) labels.set(m[1], m[2].toUpperCase());
  }
  const columns = items.filter(i => i.x > header.x && Math.abs(i.y - header.y) < 2.5 * header.h && /^\([A-F]\)$/.test(i.str))
    .sort(byX).map(i => ({ key: i.str[1], model: labels.get(i.str[1]), x: center(i) }));
  if (!labels.size || columns.length < labels.size || [...labels.keys()].some(key => !columns.some(c => c.key === key))) return null;
  const marker = (key: string) => items.find(i => i.str === key && sameLine(i, header) && i.x > columns[columns.length - 1].x);
  const change = marker("I"), remark = marker("R");
  const notes = footnotes(items);
  const rows = items.filter(i => i.y > header.y && i.x >= header.x - header.w * 1.5);
  const thresholds = items.filter(i => /^\([A-F]=/.test(i.str));
  return {
    columns: columns.flatMap(c => c.model ? [{ key: c.key, model: c.model }] : []),
    row(code: PageText, no: string, nextY: number): Fitment {
      const line = rows.filter(i => sameLine(i, code));
      const at = (x: number) => line.find(i => Math.abs(center(i) - x) < code.h * 0.8)?.str;
      const from = new Map<string, string>();
      for (const i of thresholds) {
        if (i.y <= code.y + code.h / 2 || i.y >= nextY || i.y > code.y + code.h * 4) continue;
        for (const m of i.str.matchAll(/\(([A-F])=([^)]+)\)/g)) from.set(m[1], m[2]);
      }
      const models = columns.flatMap(({key, model, x}) => {
        if (!model) return [];
        const raw = at(x);
        return [{ key, model, qty: raw && /^\d+$/.test(raw) ? Number(raw) : null, from: from.get(key) }];
      });
      const ref = remark && at(center(remark));
      return { no, models, change: change && at(center(change)), remark: ref, detail: ref && notes.get(ref) };
    },
  };
}

export function thresholdLabel(raw: string) {
  const month = raw.match(/^\*(\d{4})\.(0[1-9]|1[0-2])\.?$/);
  if (month) return `${month[1]}년 ${month[2]}월 생산분부터`;
  if (/^F\d{6}$/.test(raw)) return `제조번호 ${raw}부터`;
  return raw;
}

/** 생산 기준과 호환성은 별개다. 입력이 부족하면 적용 여부를 단정하지 않는다. */
export function compareProduction(raw: string, serial: string, month: string) {
  const suffix = serial.trim().match(/^[A-Z0-9-]*?(\d{6})$/i);
  if (/^F\d{6}$/.test(raw) && suffix) return suffix[1] >= raw.slice(1) ? "기준 이상" : "기준 이전";
  if (/^\*\d{4}\.(0[1-9]|1[0-2])\.?$/.test(raw) && /^\d{4}-\d{2}$/.test(month)) {
    return month >= raw.slice(1, 8).replace(".", "-") ? "기준 이상" : "기준 이전";
  }
  return null;
}

export function usageNote(row: Fitment) {
  return row.models.map(m => `${m.model} ${m.qty ?? "-"}`).join(" / ");
}

/** ++ CONTINUE ++ 뒤의 첫 줄이 앞쪽 마지막 부품의 적용 기준인 경우. */
export function continueConditions(previous: Fitment | undefined, items: PageText[], current: ModelColumn[] | undefined) {
  if (!previous || !current || previous.models.length !== current.length ||
      previous.models.some((m, i) => m.model !== current[i].model || m.key !== current[i].key)) return;
  const header = items.find(t => t.str.trim() === "부품번호");
  if (!header) return;
  const first = items.filter(i => i.y > header.y && /^[A-Z0-9]{5,6}-[A-Z0-9]{5,6}(?:-[A-Z0-9]{1,3})?$/.test(i.str.trim())).sort(byY)[0];
  if (!first) return;
  for (const i of items) {
    if (i.y >= first.y || first.y - i.y > first.h * 4) continue;
    const match = i.str.trim().match(/^\(([A-F])=([^)]+)\)$/);
    if (!match) continue;
    const col = previous.models.find(m => m.key === match[1]);
    if (col && !col.from) col.from = match[2];
  }
}

export type CatalogRow = { code: string; data: Fitment };

/** 같은 품번이 다른 위치나 수량 변경 전후에 재등장할 수 있다. 그림 번호별로 이력을 펼친다. */
export function relatedRows(rows: CatalogRow[], code: string, no?: string | null) {
  const group = (n: string) => n.replace(/-\d+$/, "");
  const own = rows.filter(r => r.code === code);
  const groups = new Set(own.map(r => group(r.data.no)));
  if (no && own.some(r => r.data.no === no)) return rows.filter(r => group(r.data.no) === group(no));
  return rows.filter(r => groups.has(group(r.data.no)));
}
