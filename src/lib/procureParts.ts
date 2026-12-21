import { jdVariants } from "./partSearch";
import { bookMatchesMachine } from "./repairDiagrams";

/**
 * 작업현황판 조달/필요사항 메모 → 부품번호·수량·부품 이름 낱말.
 * 메모는 손으로 적은 글이라 전각 글자(「ＡＬ２０９７６８×１개」), 괄호 수량(「198071-25610(4)」),
 * 번호 없는 이름(「각종 체인 및 러그」)이 섞여 있다.
 */

export type ProcureItem = { code: string; qty: number | null };
export type ProcureNote = { items: ProcureItem[]; words: string[] };

/** 전각 → 반각, 전각 공백 → 공백 */
export const normalizeNote = (text: string) => (text ?? "").normalize("NFKC").replace(/\u3000/g, " ");

const bare = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");

/** 얀마 기종 이름(YH6115, YT5113A …)은 부품번호가 아니다 */
const YANMAR_MODEL = /^(YT|YH|YR|YS|YM|YC|YW|YA|EG|VP|CT|GC|AG)\d{3,4}[A-Z]{0,4}$/;

function isPartCode(token: string, model: string | null | undefined): boolean {
  const alnum = token.replace(/-/g, "");
  const digits = alnum.replace(/\D/g, "").length;
  if (digits < 3) return false;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(token)) return false; // 날짜
  if (/^0\d{1,2}-\d{3,4}-\d{4}$/.test(token)) return false; // 전화번호
  if (token.includes("-")) { if (alnum.length < 5) return false; }
  else if (alnum.length < 6) return false; // 1500H, 50000 같은 시간·금액
  if (/^\d+$/.test(alnum) && !token.includes("-") && alnum.length < 8) return false;
  if (YANMAR_MODEL.test(alnum)) return false;
  const m = bare(model);
  if (m && (alnum === m || (m.startsWith(alnum) && alnum.length >= 4))) return false; // 이 줄의 기종 이름
  return true;
}

const QTY = /^\s*(?:[X×*]\s*(\d{1,4})|\(\s*(\d{1,4})\s*\)|(\d{1,4})\s*(?:개|EA|PCS|PC|SET|세트|조|장|통)?(?![0-9A-Z]))/;
const QTY_LATER = /[X×*]\s*(\d{1,4})(?!\d)|\(\s*(\d{1,4})\s*\)|(\d{1,4})\s*(?:개|EA|PCS|SET|세트)/;
const STOP = new Set(["각종", "및", "등", "외", "기타", "필요", "교체", "주문", "요청", "조달", "부품", "확인", "정도", "신품", "새것", "그리고", "또는", "수리", "개", "세트"]);

/** 메모 한 줄 → 부품번호(수량)와, 번호가 없을 때 도면에서 찾을 이름 낱말 */
export function parseProcureNote(text: string, model?: string | null): ProcureNote {
  const s = normalizeNote(text).toUpperCase();
  const items: ProcureItem[] = [];
  const cut: [number, number][] = [];
  const codes: { code: string; start: number; end: number }[] = [];
  const re = /[A-Z0-9]+(?:-[A-Z0-9]+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (isPartCode(m[0], model)) codes.push({ code: m[0].replace(/^JD-(?=[A-Z0-9]*\d)/, ""), start: m.index, end: m.index + m[0].length });
  }
  codes.forEach((c, i) => {
    // 수량은 번호 바로 뒤(「×2」「(4)」「2개」), 아니면 다음 번호 전까지의 「×2」「2개」 (이름이 사이에 낀 경우)
    const seg = s.slice(c.end, codes[i + 1]?.start ?? s.length);
    const head = QTY.exec(seg);
    const later = head ? null : QTY_LATER.exec(seg);
    const q = head ?? later;
    const n = q ? Number(q[1] ?? q[2] ?? q[3]) : 0;
    const at = items.findIndex((x) => x.code === c.code);
    if (at < 0) items.push({ code: c.code, qty: n > 0 ? n : null });
    else if (n > 0) items[at] = { code: c.code, qty: (items[at].qty ?? 0) + n };
    cut.push([c.start, c.end]);
    if (q) cut.push([c.end + q.index, c.end + q.index + q[0].length]);
  });
  cut.sort((a, b) => a[0] - b[0]);
  let rest = s;
  for (const [a, b] of [...cut].reverse()) rest = rest.slice(0, a) + " " + rest.slice(b);
  const words: string[] = [];
  for (const raw of rest.split(/[\s,./()[\]·×*+:;~!?'"<>{}|&]+/)) {
    const w = raw.replace(/\d+\s*(개|EA|PCS|PC|SET|세트|조|장|통)?$/, "").replace(/^[-_]+|[-_]+$/g, "");
    if (!w || /\d/.test(w) || STOP.has(w) || words.includes(w)) continue; // 「YH6115용」 같은 기종 표시는 이름이 아니다
    if (/[가-힣]/.test(w) ? w.length >= 2 : /^[A-Z]{3,}$/.test(w)) words.push(w);
    if (words.length >= 3) break;
  }
  return { items, words: items.length ? [] : words };
}

/** 도면에서 골라 조달에 넣을 때의 메모: 「1A8060-21100 오일 필터 ×2」 */
export function procureNoteText(p: { part_code: string; part_name?: string | null; quantity?: number | null }): string {
  const name = (p.part_name ?? "").trim();
  const qty = Math.max(1, Math.round(Number(p.quantity) || 1));
  return [p.part_code.trim(), name, `×${qty}`].filter(Boolean).join(" ");
}

/** repair_notes에 저장하는 칸. content는 알림·예전 화면용으로 나머지를 조합한 글 */
export type ProcureFields = { content: string; part_code: string | null; part_name: string | null; quantity: number | null };

export const MAX_PROCURE_QTY = 9999;

/** 수량 칸에 친 글 → 1 이상 정수. 비었거나 0이면 null (전각 숫자도 읽는다) */
export function procureQty(text: string): number | null {
  const s = text.normalize("NFKC").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= MAX_PROCURE_QTY ? n : null;
}

/** 부품번호 칸의 글이 번호인지. 한글이 섞였거나 숫자가 없으면(「오일필터」) 이름으로 본다 */
export function procureCode(text: string | null | undefined): string | null {
  const s = normalizeNote(text ?? "").replace(/\s+/g, " ").trim().toUpperCase();
  return s && /\d/.test(s) && !/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(s) ? s : null;
}

/**
 * 입력 칸·도면에서 고른 부품 → 저장할 칸. 적은 것이 없으면 null.
 * 번호 없는 메모에 수량이 1(기본값)이면 수량을 적지 않는다: 「사무실로 전화」 같은 전달사항에 ×1이 붙지 않게.
 */
export function procureFields(p: { part_code?: string | null; part_name?: string | null; quantity?: number | null }): ProcureFields | null {
  const code = procureCode(p.part_code);
  const name = [code ? "" : (p.part_code ?? "").trim(), (p.part_name ?? "").trim()].filter(Boolean).join(" ");
  if (!code && !name) return null;
  const qty = Math.min(MAX_PROCURE_QTY, Math.max(1, Math.round(Number(p.quantity) || 1)));
  const quantity = code || qty > 1 ? qty : null;
  return {
    content: quantity == null ? name : procureNoteText({ part_code: code ?? "", part_name: name, quantity }),
    part_code: code,
    part_name: name || null,
    quantity,
  };
}

export type ProcureView = ProcureNote & {
  /** 칸으로 나눠 저장된 부품번호 (자유 글이면 null) */
  code: string | null;
  /** 부품명/메모 또는 예전 자유 글 */
  text: string;
  /** 줄 전체의 필요 수량. 자유 글에서 번호별로 읽은 수량은 items에 있다 */
  qty: number | null;
};

/** 저장된 조달 줄 → 화면에 보일 것. 부품번호 칸이 있으면 그것을 쓰고, 없으면 글에서 읽는다 */
export function readProcureNote(
  note: { content: string; part_code?: string | null; part_name?: string | null; quantity?: number | null },
  model?: string | null,
): ProcureView {
  const code = note.part_code?.trim() || null;
  const qty = note.quantity ?? null;
  if (code) return { code, text: note.part_name?.trim() ?? "", qty, items: [{ code, qty }], words: [] };
  const parsed = parseProcureNote(note.content, model);
  return { ...parsed, code: null, text: note.part_name?.trim() || note.content, qty: parsed.items.length ? null : qty };
}

export type StockRow = {
  part_code: string;
  alt_part_code: string | null;
  part_name?: string | null;
  branch: string;
  quantity: number | null;
  location_main: string | null;
  location_sub: string | null;
};
export type StockCell = { branch: "장흥" | "강진"; code: string; name: string | null; qty: number; location: string; exact: boolean };

const branchOf = (b: string): "장흥" | "강진" | null =>
  /^(Jangheung|00|장흥)/i.test(b) ? "장흥" : /^(Gangjin|01|강진)/i.test(b) ? "강진" : null;

/**
 * 부품번호의 두 창고 재고·위치. 번호가 그대로 맞는 줄(JD- 있고 없고, 대체 번호 포함)을 먼저,
 * 없으면 뒤에 -YNK·-W 같은 꼬리가 붙은 줄을 「비슷한 번호」로 보여 준다 (같은 부품이라는 뜻은 아니다).
 */
export function stockCells(code: string, rows: StockRow[]): StockCell[] {
  const targets = jdVariants(code);
  const up = (v: string | null | undefined) => (v ?? "").trim().toUpperCase();
  const isExact = (r: StockRow) => targets.includes(up(r.part_code)) || targets.includes(up(r.alt_part_code));
  const isFamily = (r: StockRow) => [r.part_code, r.alt_part_code].some((v) => targets.some((t) => up(v).startsWith(`${t}-`)));
  const out: StockCell[] = [];
  for (const b of ["장흥", "강진"] as const) {
    const mine = rows.filter((r) => branchOf(r.branch) === b);
    const exact = mine.filter(isExact);
    const pick = exact.length ? exact : mine.filter(isFamily);
    for (const r of pick) {
      out.push({
        branch: b,
        code: r.part_code.trim(),
        name: r.part_name?.trim() || null,
        qty: Number(r.quantity) || 0,
        location: [r.location_main, r.location_sub].map((v) => (v ?? "").trim()).filter(Boolean).join(" "),
        exact: exact.length > 0,
      });
    }
  }
  return out;
}

/** 재고 조회가 되는 번호인지 (영문·숫자·하이픈만 서버에서 찾는다) */
export const canCheckStock = (code: string) => /^[A-Z0-9-]+$/.test(code.trim().toUpperCase());

/**
 * 두 창고를 합쳐도 모자란 수량 (0이면 충분). 수량을 안 적었으면 1개로 본다.
 * 「비슷한 번호」 재고는 같은 부품이라는 뜻이 아니라서 세지 않고, 한 창고의 마이너스 재고가 다른 창고 재고를 깎지 않는다.
 */
export function stockShortage(cells: StockCell[], qty: number | null): number {
  const have = cells.reduce((sum, c) => sum + (c.exact ? Math.max(0, c.qty) : 0), 0);
  return Math.max(0, (qty ?? 1) - have);
}

/** 칩 한 개에 쓸 글: 「장흥 A-3 · 2개」, 재고 0이면 「장흥 0개」 */
export function stockCellText(c: StockCell): string {
  return [c.branch, c.location, `${c.qty}개`].filter(Boolean).join(" ").replace(/ (\d+개)$/, " · $1");
}

export type NameCandidate = { code: string; name: string; diagrams: { id: string; title: string }[] };

/**
 * 이름만 적힌 메모(「체인」)를 이 기종 도면의 부품 이름에서 찾은 후보.
 * 기종이 맞는 도면만 쓰고, 여러 그림에 나오는 부품을 먼저 보여 준다.
 */
export function nameCandidates(
  hotspots: { diagram_id: string; part_code: string; part_name: string | null }[],
  diagrams: Map<string, { id: string; title: string; model_name: string | null }>,
  model: string | null | undefined,
  limit = 30,
): NameCandidate[] {
  const by = new Map<string, NameCandidate>();
  for (const h of hotspots) {
    const d = diagrams.get(h.diagram_id);
    const code = h.part_code?.trim();
    if (!d || !code || !bookMatchesMachine(d.model_name, model ?? null)) continue;
    const c = by.get(code) ?? { code, name: (h.part_name ?? "").trim(), diagrams: [] };
    if (!c.name && h.part_name) c.name = h.part_name.trim();
    if (!c.diagrams.some((x) => x.id === d.id)) c.diagrams.push({ id: d.id, title: d.title });
    by.set(code, c);
  }
  return [...by.values()]
    .sort((a, b) => b.diagrams.length - a.diagrams.length || a.name.localeCompare(b.name, "ko") || a.code.localeCompare(b.code))
    .slice(0, limit);
}
