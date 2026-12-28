/**
 * 정비 자료의 글을 화면에서 보기 좋은 조각으로 나눈다: 전선(색 + 선 번호), 잰 값, 「이름: 내용」 줄, 순서, 덧붙인 말.
 * 글은 고치지 않고 나누기만 한다. 조각을 다시 이으면 뜻이 같아야 하고, 못 알아본 것은 글자 그대로 나온다.
 */
export type Wire = { t: "wire"; /** 바탕색 */ base: string; /** 줄 색 */ stripe: string | null; /** 배선도의 선 번호 */ no: string | null; text: string };
export type Bit = { t: "text" | "value"; text: string } | Wire;
export type NoteRow = {
  label: Bit[] | null; parts: Bit[][];
  /** 짧은 이름이 차례로 이어진 줄(퓨즈박스 윗줄 …): 위아래로 쌓지 않고 옆으로 늘어놓는다 */ side?: true;
  /** 온도마다 저항, 볼트마다 조임처럼 「이름 값」이 이어진 줄: 작은 표로 */ cells?: { k: string; v: string }[];
};
export type NoteBlock =
  | { t: "rows"; rows: NoteRow[] }
  | { t: "steps"; steps: { no: string; bits: Bit[] }[] }
  | { t: "text"; bits: Bit[] }
  | { t: "ours"; bits: Bit[] };

/** 전선 색 → 화면 색 */
export const WIRE_COLORS: Record<string, string> = {
  빨강: "#dc2626", 검정: "#1f2937", 흰: "#ffffff", 초록: "#15803d", 노랑: "#facc15", 파랑: "#2563eb", 갈색: "#854d0e",
  주황: "#f97316", 회색: "#9ca3af", 보라: "#7e22ce", 분홍: "#f472b6", 연두: "#84cc16", 하늘: "#38bdf8",
};
/** 트랙터 책에서 옮긴 글은 「P48(검/빨)」처럼 한 글자로 적혀 있다 */
const SHORT: Record<string, string> = { 빨: "빨강", 검: "검정", 흰: "흰", 초: "초록", 노: "노랑", 파: "파랑", 갈: "갈색", 주: "주황", 회: "회색", 보: "보라", 분: "분홍", 연두: "연두", 하늘: "하늘", 연: "연두", 하: "하늘" };

const LONG = Object.keys(WIRE_COLORS).join("|"), ONE = Object.keys(SHORT).sort((a, b) => b.length - a.length).join("|");
const NO = "[A-Z]{0,3}\\d{2,3}[A-Z]?(?:\\s?[·,~]\\s?[A-Z]{0,3}\\d{1,3})*";
/** 빨강/흰(J26) · 빨강(J26) · 빨강/흰 · 빨강 · 100 검정 */
const LONG_WIRE = `(?<![가-힣])(?:([01]00) )?(${LONG})(?:/(${LONG}))?(?:\\s?\\((${NO})\\)|(?![가-힣]))`;
/** P48(검/빨) · 1(주황) · ①(갈) */
const SHORT_WIRE = `(?<![A-Za-z0-9])([A-Z]{1,3}\\d{1,3}|[A-Z]|\\d{1,3}|[①-⑳])\\((${LONG}|${ONE})(?:/(${LONG}|${ONE}))?\\)`;
/** 엔코더 A상(파) · 접지(100 검정): 괄호 안에 색만 있을 때. 다른 뜻도 있는 (주) · (하) · (연)은 뺀다 */
const AFTER_WIRE = `\\((?:([01]00) )?(${LONG}|[빨검흰초노파갈회보분])(?:/(${LONG}|${ONE}))?\\)`;
const N = "\\d[\\d,]*(?:\\.\\d+)?";
const VALUE = `(?<![\\dA-Za-z.-]|\\d/)(?:약 )?${N}(?:\\s?[~±]\\s?${N})?\\s?(?:(?:kΩ|MΩ|Ω|MPa|kPa|N·m|mm|mA|kW|rpm|cc|km\\/h|℃|°|V|A|L|kg)(?![A-Za-z0-9])|(?:초|바퀴)(?![가-힣]))(?: ?(?:이상|이하|미만))?`;
const TOKEN = new RegExp(`${LONG_WIRE}|${SHORT_WIRE}|${AFTER_WIRE}|(${VALUE})`, "g");

export function noteBits(s: string): Bit[] {
  const out: Bit[] = [];
  let last = 0;
  const text = (to: number) => { if (to > last) out.push({ t: "text", text: s.slice(last, to) }); };
  for (const m of s.matchAll(TOKEN)) {
    text(m.index);
    const [all, ground, base, stripe, no, pin, b, st, ground2, b2, st2, value] = m;
    const full = (x: string | undefined) => (x ? SHORT[x] ?? x : null);
    if (value) out.push({ t: "value", text: all });
    else if (base) out.push({ t: "wire", base, stripe: stripe ?? null, no: no ?? ground ?? null, text: all });
    else out.push({ t: "wire", base: full(b ?? b2)!, stripe: full(st ?? st2), no: pin ?? ground2 ?? null, text: all });
    last = m.index + all.length;
  }
  text(s.length);
  return out;
}

/** 괄호 밖의 구분표로만 나눈다 */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    if ("(「[".includes(s[i])) depth++;
    else if (")」]".includes(s[i])) depth = Math.max(0, depth - 1);
    else if (!depth && s.startsWith(sep, i)) { out.push(s.slice(from, i)); from = i + sep.length; i = from - 1; }
  }
  return [...out, s.slice(from)];
}

const GROUND = /접지\s?\d{3}/;
const telling = (bits: Bit[]) => bits.some((b) => b.t !== "text" || GROUND.test(b.text));
/** 색만 있고 이름이 없는 조각(「노랑(R02) · 초록(R03)」의 뒤쪽)은 앞의 것에 이어지는 말이다 */
const bare = (bits: Bit[]) => bits.every((b) => b.t !== "text" || !/[가-힣A-Za-z0-9]/.test(b.text));
/** 앞의 것에 이어지는 조각은 도로 붙인다 */
function gather(s: string, sep: string): string[] {
  const out: string[] = [];
  for (const p of splitTop(s, sep)) if (out.length && bare(noteBits(p))) out[out.length - 1] += sep + p; else out.push(p);
  return out;
}

/** 「핀 · 핀 · 핀」을 한 줄에 하나씩. 나눠도 저마다 뜻이 통할 때만 나누고, 아니면 한 덩어리로 둔다 */
export function noteParts(s: string): Bit[][] {
  const seps = [" · ", " / "].filter((x) => splitTop(s, x).length > 1);
  let parts = [s];
  if (seps.length === 1) parts = gather(s, seps[0]);
  else if (seps.length === 2) {
    // 「앞 노랑 · 초록 / 뒤 노랑 · 초록」은 빗금이, 「센서 전원 / 신호 · 센서 전원 / 신호」는 가운뎃점이 큰 구분이다
    const slash = gather(s, " / "), rest = slash.flatMap((p) => splitTop(p, " · ").slice(1));
    parts = rest.every((p) => bare(noteBits(p)) || /^접지 \d{3}$/.test(p.trim())) ? slash : gather(s, " · ");
    if (parts !== slash && parts.length < splitTop(s, " · ").length) parts = [s];
  }
  const bits = parts.map((p) => noteBits(p.trim()));
  return bits.length > 1 && bits.every(telling) ? bits : [noteBits(s)];
}

const MAX_LABEL = 40;
function rowsOf(line: string): NoteRow[] {
  // 「앞: … · 중간: … · 뒤: …」처럼 이름이 여럿 든 줄은 이름마다 한 줄
  for (const sep of [" · ", " / "]) {
    const each = splitTop(line, sep);
    if (each.length > 1 && each.every((p) => { const at = splitTop(p, ": "); return at.length === 2 && at[0].length <= MAX_LABEL; })) return each.flatMap((p) => rowsOf(p.trim()));
  }
  const label = splitTop(line, ": ")[0];
  if (label.length < line.length && label.length <= MAX_LABEL) return [{ label: noteBits(label.trim()), parts: noteParts(line.slice(label.length + 2).trim()) }];
  return [{ label: null, parts: noteParts(line) }];
}

const CODE = /[0-9A-Z]{5,7}-[0-9A-Z]{5}/;
/** 「ECU 129A00-00000 / 인젝터 129E00-00000 / …」: 이름과 번호(전선 · 값)가 셋 넘게 이어진 줄은 한 줄에 하나씩 */
function manyRows(line: string): NoteRow[] | null {
  const parts = splitTop(line, " / ");
  const each = (parts.length >= 3 && parts.every((p) => CODE.test(p))) || (parts.length >= 4 && parts.every((p) => p.length <= 40 && telling(noteBits(p))));
  return each ? parts.map((p) => ({ label: null, parts: [noteBits(p.trim())] })) : null;
}

const CELL = /^(\S.*?)\s(\d[\d.,]*(?:\s?[~±]\s?\d[\d.,]*)?)$/;
/** 짧은 것이 넷 넘게 이어진 줄: 「20℃ 2.2~2.7 / 30℃ 1.65 / …」 · 「윗줄: 전원릴레이2 / 작업등릴레이1 / …」 · 「아랫줄: 미터 10A, 혼 15A, …」 */
function listRow(line: string): NoteRow | null {
  const head = splitTop(line, ": ")[0], named = head.length < line.length && head.length <= MAX_LABEL;
  const rest = (named ? line.slice(head.length + 2) : line).trim(), label = named ? noteBits(head.trim()) : null;
  const slash = splitTop(rest, " / ").map((p) => p.trim()), short = (all: string[]) => all.length >= 4 && all.every((p) => p.length <= 28);
  if (short(slash)) {
    const cells = slash.map((p) => p.match(CELL));
    if (cells.every(Boolean)) return { label, parts: [], cells: cells.map((m) => ({ k: m![1], v: m![2] })) };
    if (named && !slash.some((p) => telling(noteBits(p)) || p.includes(": "))) return { label, parts: slash.map(noteBits), side: true };
  }
  const comma = splitTop(rest.replace(/\.$/, ""), ", ").map((p) => p.trim());
  return named && short(comma) && comma.every((p) => noteBits(p).some((b) => b.t === "value")) ? { label, parts: comma.map(noteBits), side: true } : null;
}

/** 전선 색을 적는 법을 알리는 줄. 화면에서는 전선 그림이 대신하므로 따로 보이지 않는다 */
const LEGEND = /^색은 「바탕\/줄」, 괄호는 (?:배선도의 )?선 번호예요\.?$/;

export function noteBlocks(body: string): NoteBlock[] {
  const out: NoteBlock[] = [];
  const rows = (add: NoteRow[]) => {
    const last = out[out.length - 1];
    if (last?.t === "rows") last.rows.push(...add); else out.push({ t: "rows", rows: add });
  };
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line || LEGEND.test(line)) continue;
    if (line.startsWith("※")) { out.push({ t: "ours", bits: noteBits(line.replace(/^※\s*/, "")) }); continue; }
    const list = listRow(line.replace(/^·\s+/, ""));
    if (list) { rows([list]); continue; }
    if (/^·\s/.test(line)) { rows(rowsOf(line.replace(/^·\s+/, ""))); continue; }
    const step = line.match(/^(\d{1,2})\.\s+(.*)$/);
    if (step) {
      const last = out[out.length - 1], one = { no: step[1], bits: noteBits(step[2]) };
      if (last?.t === "steps") last.steps.push(one); else out.push({ t: "steps", steps: [one] });
      continue;
    }
    const many = manyRows(line);
    if (many) rows(many); else out.push({ t: "text", bits: noteBits(line) });
  }
  return out;
}

/** 목록에서 제목 아래에 보일 한 줄 */
export function notePeek(body: string): Bit[] {
  const line = body.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("※") && !LEGEND.test(l));
  return line ? noteBits(line.replace(/^·\s+/, "")) : [];
}

/** 책 쪽 그림에서 보여 줄 자리 하나. 자리는 바로 세운 그림에서의 % [왼쪽, 위, 너비, 높이] */
export type NoteView = { /** 책의 몇 쪽 (PDF) */ p: number; /** 그림 이름 (회로도, 배선도 …) */ n?: string; /** 옆으로 누운 쪽이면 시계 방향으로 돌릴 각도 */ r?: 90; b: [number, number, number, number]; /** 짚을 곳: 글자(선 번호나 이름)와 그 자리 */ s?: { t: string; b: [number, number, number, number] }[] };

const isBox = (b: unknown): b is [number, number, number, number] => Array.isArray(b) && b.length === 4 && b.every((x) => typeof x === "number" && Number.isFinite(x)) && b[2] > 0 && b[3] > 0;
/** DB의 값에서 쓸 수 있는 것만 */
export function noteViews(raw: unknown): NoteView[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((v): NoteView[] => {
    if (!v || !Number.isInteger(v.p) || v.p < 1 || !isBox(v.b)) return [];
    const s = Array.isArray(v.s) ? v.s.filter((x: { t?: unknown; b?: unknown } | null) => x && typeof x.t === "string" && isBox(x.b)) : [];
    return [{ p: v.p, ...(typeof v.n === "string" && v.n ? { n: v.n } : {}), ...(v.r === 90 ? { r: 90 as const } : {}), b: v.b, s }];
  });
}
/** 이 전선(「J26」, 「K04·K05」)이 짚여 있는 그림과 그 자리들 */
export function spotsOf(views: readonly NoteView[], no: string | null): { view: number; at: number[] } | null {
  const want = new Set((no ?? "").split(/\s?[·,~]\s?/).filter(Boolean));
  if (!want.size) return null;
  const hits = views.map((v, view) => ({ view, at: (v.s ?? []).flatMap((s, i) => (want.has(s.t) ? [i] : [])) })).filter((h) => h.at.length);
  return hits.sort((a, b) => b.at.length - a.at.length || a.view - b.view)[0] ?? null;
}
