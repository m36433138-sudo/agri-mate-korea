/**
 * 쓰는 법 찾기: 업무 길잡이(workGuide)와 사용 설명서(appGuide)에서 물어본 말에 맞는 대목만 고른다.
 * 화면(src/lib/workGuide.ts)과 AI(askTools.ts)가 같은 찾기를 쓴다. 순수 파일.
 */
import { WORK_GUIDES, type WorkGuide } from "./workGuide.ts";

export const norm = (s: string) => s.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/** 묻는 말에 붙는 낱말은 뺀다 */
const FILLER = /^(어디|어디서|어디로|어디에|어디에서|어떻게|어떡해|어떡하지|무엇|뭐|뭘|왜|좀|하나요|해요|하나|하면|하는|할까요|하는지|하려면|하려고|되나요|돼요|되나|있나요|있어요|나요|법|방법|방법은|화면|메뉴|버튼|에서|에|로|을|를|이|가|은|는|요)$/;
const TAIL = /(에서는|에서|으로|부터|까지|에게|한테|하려면|하려고|하나요|할까요|해야|하면|하는|했어요|했는데|해요|하기|은|는|이|가|을|를|로|에|도|만|의|요)$/;

export function tokens(q: string): string[] {
  return [...new Set(q.split(/[\s,.?!·/]+/).map(norm).filter((t) => t && !FILLER.test(t)).map((t) => {
    const cut = t.replace(TAIL, "");
    return cut.length >= 2 ? cut : t;
  }))].filter((t) => t.length >= 2 || /[가-힣]/.test(t));
}

const INDEX = WORK_GUIDES.map((g) => ({ g, title: norm(g.title), say: g.say.split(/\s+/).map(norm).filter(Boolean), all: norm(`${g.say}${g.hint}`), body: norm(g.steps.join("")) }));

/** 많이 맞는 일감부터. 제목·직원이 쓰는 말에 맞으면 앞, 순서 설명에만 있으면 뒤 (min: 이 점수부터) */
export function searchGuides(q: string, limit = WORK_GUIDES.length, min = 1): WorkGuide[] {
  const ts = tokens(q);
  if (!ts.length) return [];
  return INDEX.map(({ g, title, say, all, body }) => {
    let score = 0;
    for (const t of ts) {
      if (say.includes(t)) score += 5;
      else if (title.includes(t)) score += 4;
      else if (all.includes(t)) score += 3;
      else if (t.length >= 2 && body.includes(t)) score += 1;
    }
    return { g, score };
  }).filter((x) => x.score >= min).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.g);
}

// ───────── 사용 설명서 ─────────

export type ManualPart = { head: string; text: string };
type Indexed = ManualPart & { h: string; t: string };

/** 설명서를 「큰 제목 › 작은 제목」 아래 한 줄씩으로 나눈다 */
export function splitManual(text: string): ManualPart[] {
  const out: ManualPart[] = [];
  let big = "", small = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("### ")) { small = line.slice(4).trim(); if (/[:.]/.test(small) && small.length > 60) out.push({ head: big, text: small }); continue; }
    if (line.startsWith("## ")) { big = line.slice(3).trim(); small = ""; continue; }
    if (line.startsWith("# ") || !line.trim()) continue;
    if (/^\s+\S/.test(line) && out.length) { out[out.length - 1].text += `\n${line}`; continue; }
    out.push({ head: small ? `${big} › ${small.slice(0, 80)}` : big, text: line.replace(/^- /, "").trim() });
  }
  return out;
}

/** 긴 대목은 맞은 낱말 둘레만 */
function around(text: string, ts: string[], max: number): string {
  if (text.length <= max) return text;
  const at = Math.max(0, Math.min(...ts.map((t) => text.toLowerCase().indexOf(t)).filter((i) => i >= 0), text.length) - 300);
  const from = at + max > text.length ? text.length - max : at;
  return `${from > 0 ? "…" : ""}${text.slice(from, from + max)}${from + max < text.length ? "…" : ""}`;
}

let cache: { from: string; list: Indexed[] } | null = null;
/** 드문 낱말에 맞은 대목일수록 앞. 모두 합쳐 max 글자까지 */
export function searchManual(manual: string, q: string, max = 5000, each = 1500): ManualPart[] {
  const ts = tokens(q).slice(0, 8);
  if (!ts.length) return [];
  if (cache?.from !== manual) cache = { from: manual, list: splitManual(manual).map((p) => ({ ...p, h: norm(p.head), t: norm(p.text) })) };
  const list = cache.list;
  const weight = ts.map((t) => { const n = list.filter((p) => p.t.includes(t) || p.h.includes(t)).length; return n ? Math.log(1 + list.length / n) : 0; });
  const best = list.map((p) => ({ p, s: ts.reduce((s, t, i) => s + (p.t.includes(t) ? weight[i] : 0) + (p.h.includes(t) ? weight[i] * 0.5 : 0), 0) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const out: ManualPart[] = [];
  let used = 0;
  for (const { p, s } of best) {
    if (out.length >= 7 || s < best[0].s * 0.4) break;
    const text = around(p.text, ts, each);
    if (used + text.length > max && out.length) break;
    out.push({ head: p.head, text });
    used += text.length;
  }
  return out;
}
