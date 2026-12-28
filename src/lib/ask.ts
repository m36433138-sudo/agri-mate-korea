/**
 * 물어보기(AI) 화면 쪽 규칙: 흘러오는 줄 읽기, 답 글 모양 나누기, 예시 질문, 지난 대화 묶기, 관리자용 질문 목록.
 * 화면·저장소(askStore)와 나눈 순수 함수라 ask.test.ts 로 확인한다.
 */
import { citeNumbers, type Source } from "../../supabase/functions/_shared/askShared";
import { addDaysKst, todayKst } from "@/lib/kstDate";

export type { Source };
export type AskStep = { id: string; label: string; state: "run" | "done" | "none" };
export type AskStatus = "running" | "done" | "stopped" | "error";
export type AskMsg = {
  /** 저장된 글 번호 (아직 못 받았으면 화면이 정한 번호) */
  id: string;
  role: "user" | "assistant";
  content: string;
  status: AskStatus;
  /** 서버에 저장된 글인가 (표시·멈추기·다시 묻기에 쓴다) */
  saved: boolean;
  steps: AskStep[];
  sources: Source[];
  notice?: string;
  error?: string;
  helpful?: boolean | null;
  careful?: boolean;
  /** 연결이 끊겨 서버에 저장되는 답을 이어 받는 중 */
  resuming?: boolean;
  /** 질문에 붙인 작은 그림 */
  photos?: string[];
};

export const userMsg = (id: string, content: string, photos: string[] = []): AskMsg => ({ id, role: "user", content, status: "done", saved: false, steps: [], sources: [], photos });
export const waitingMsg = (id: string, careful = false): AskMsg => ({ id, role: "assistant", content: "", status: "running", saved: false, steps: [], sources: [], careful });

// ───────── 흘러오는 줄 ─────────

export type AskEvent = {
  chat?: { id: string; answer: string; title: string }; notice?: string; step?: AskStep; sources?: Source[]; error?: string; clear?: boolean;
  choices?: { delta?: { content?: string } }[];
};

/** 「data: {…}」 줄을 잘린 조각에서도 이어 읽는다. [DONE] 이 오면 ended = true */
export function askParser(onEvent: (e: AskEvent) => void) {
  let buf = "", ended = false;
  const line = (raw: string) => {
    const l = raw.replace(/\r$/, "");
    if (!l.startsWith("data:")) return;
    const data = l.slice(5).trim();
    if (data === "[DONE]") { ended = true; return; }
    try { const e = JSON.parse(data); if (e && typeof e === "object") onEvent(e as AskEvent); } catch { /* 반쪽 줄 */ }
  };
  return {
    push(chunk: string) { buf += chunk; for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } },
    end() { if (buf) line(buf); buf = ""; return ended; },
  };
}

/** 근거를 번호로 합친다. 예전 서버 함수는 종류·주소 없이 책(id·page)만 보낸다 */
export function mergeSources(old: Source[], add: unknown): Source[] {
  const list = (Array.isArray(add) ? add : []).filter((s) => s && typeof s.n === "number").map((s): Source => (s.url && s.kind ? s : {
    n: s.n, kind: "book", id: s.id, title: s.title, page: s.page ?? undefined, label: `${s.title ?? "책"}${s.page ? ` ${s.page}쪽` : ""}`, url: `/knowledge?d=${s.id}${s.page ? `&p=${s.page}` : ""}`,
  }));
  return list.length ? [...old.filter((o) => !list.some((s) => s.n === o.n)), ...list].sort((a, b) => a.n - b.n) : old;
}

/** 답 하나에 온 소식을 더한다 */
export function applyEvent(m: AskMsg, e: AskEvent): AskMsg {
  if (e.chat) return { ...m, id: e.chat.answer, saved: true };
  if (e.clear) return { ...m, content: "" };
  if (e.notice) return { ...m, notice: e.notice };
  if (e.error) return { ...m, status: "error", error: e.error };
  if (e.sources) return { ...m, sources: mergeSources(m.sources, e.sources) };
  if (e.step) { const s = e.step; return { ...m, steps: m.steps.some((x) => x.id === s.id) ? m.steps.map((x) => (x.id === s.id ? s : x)) : [...m.steps, s] }; }
  const t = e.choices?.[0]?.delta?.content;
  return t ? { ...m, content: m.content + t } : m;
}

// ───────── 저장된 대화 ─────────

export type AskRow = { id: string; role: string; content: string; status: string; meta: Record<string, unknown> | null; helpful: boolean | null; created_at: string };
export const RUN_LIMIT_MS = 3 * 60_000;

export function rowToMsg(r: AskRow, now = Date.now()): AskMsg {
  const meta = r.meta ?? {}, dead = r.status === "running" && now - Date.parse(r.created_at) > RUN_LIMIT_MS;
  return {
    id: r.id, role: r.role === "user" ? "user" : "assistant", content: r.content, saved: true, helpful: r.helpful,
    status: dead ? "error" : (r.status as AskStatus),
    steps: (Array.isArray(meta.steps) ? meta.steps : []).map((label, i) => ({ id: String(i), label: String(label), state: "done" as const })),
    sources: mergeSources([], meta.sources),
    ...(dead ? { error: "답이 끝까지 만들어지지 않았어요. 「다시 묻기」를 눌러 주세요." } : typeof meta.error === "string" ? { error: meta.error } : {}),
    ...(meta.degraded ? { notice: "빠른 AI로 답했어요. 중요한 것은 화면에서 한 번 더 확인해 주세요." } : {}),
    ...(meta.careful ? { careful: true } : {}),
    ...(Array.isArray(meta.photos) && meta.photos.length ? { photos: meta.photos.filter((p): p is string => typeof p === "string" && p.startsWith("data:image/")) } : {}),
  };
}

/** 서버가 새 답을 끊긴 동안 어디까지 만들었나 물을 간격: 처음엔 자주, 길어지면 천천히 */
export const pollWait = (tries: number) => (tries < 5 ? 1500 : tries < 20 ? 3000 : 5000);

// ───────── 답 글 모양 ─────────

export type Inline = { t: "text" | "b" | "code"; s: string } | { t: "ref"; source: Source };
export type Block =
  | { t: "p" | "h"; line: Inline[] }
  | { t: "ul" | "ol"; items: { line: Inline[]; depth: number; n?: number }[] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] };

/** 굵게, 코드, [자료 N] 단추. 모르는 번호는 지우고, 주소는 글자로만 둔다 */
export function inline(text: string, sources: Source[]): Inline[] {
  const out: Inline[] = [];
  const plain = text.replace(/!?\[([^\]\n]+)\]\((?:https?:|\/)[^)\s]*\)/g, "$1");
  for (const part of plain.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\[자료[^\]\n]*\])/)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      // 굵은 글 안의 근거 단추도 살린다
      for (const x of inline(part.slice(2, -2), sources)) out.push(x.t === "text" ? { t: "b", s: x.s } : x);
    } else if (part.startsWith("`") && part.length > 2) out.push({ t: "code", s: part.slice(1, -1) });
    else if (part.startsWith("[자료")) {
      const hit = citeNumbers(part).map((n) => sources.find((s) => s.n === n)).filter((s): s is Source => !!s);
      const last = out.at(-1);
      if (last?.t === "text") last.s = last.s.replace(/\s+$/, "");
      for (const source of hit) if (!out.some((x) => x.t === "ref" && x.source.n === source.n)) out.push({ t: "ref", source });
    } else out.push({ t: "text", s: part });
  }
  return out;
}

const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isRule = (l: string) => /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/.test(l) && l.includes("-");

/** 답을 문단·목록·표로 나눈다. 흘러오는 중이면(live) 덜 온 꼬리([자료 …, 표의 첫 줄)는 감춘다 */
export function answerBlocks(text: string, sources: Source[], live = false): Block[] {
  const lines = (live ? text.replace(/\[(?:자(?:료[^\]\n]*)?)?$/, "") : text).split("\n"), out: Block[] = [];
  const tail = lines.length - 1;
  // 굵게가 아직 닫히지 않았으면 별표를 보이지 않는다
  if (live && (lines[tail].match(/\*\*/g) ?? []).length % 2) lines[tail] = lines[tail].replace(/\*\*(?!.*\*\*)/, "");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { out.push({ t: "p", line: [] }); continue; }
    if (l.trim().startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(lines[i++]);
      i -= 1;
      if (rows.length >= 2 && isRule(rows[1])) {
        const head = cells(rows[0]).map((c) => inline(c, sources));
        out.push({ t: "table", head, rows: rows.slice(2).filter((r) => !isRule(r)).map((r) => { const c = cells(r).map((x) => inline(x, sources)); return head.map((_, k) => c[k] ?? []); }) });
      } else if (!live) for (const r of rows) out.push({ t: "p", line: inline(cells(r).join(" · "), sources) });
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) continue;
    const h = /^\s*#{1,6}\s+(.*)$/.exec(l);
    if (h) { out.push({ t: "h", line: inline(h[1].replace(/\*\*/g, ""), sources) }); continue; }
    const li = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(l);
    if (li) {
      const t = li[3] ? "ol" : "ul", depth = Math.min(2, Math.floor(li[1].replace(/\t/g, "  ").length / 2)), prev = out.at(-1);
      const item = { line: inline(li[4], sources), depth, ...(li[3] ? { n: Number(li[3]) } : {}) };
      // 번호 목록 안에 들여 쓴 점은 같은 목록에 넣어 번호가 끊기지 않는다
      if (prev && (prev.t === "ul" || prev.t === "ol") && ((prev.t === t && !(depth === 0 && item.n === 1)) || depth > 0)) prev.items.push(item);
      else out.push({ t, items: [item] });
      continue;
    }
    out.push({ t: "p", line: inline(l, sources) });
  }
  // 빈 줄은 문단을 나누기만 한다. 번호 목록 사이의 빈 줄은 이어 붙인다
  return out.filter((b) => b.t !== "p" || b.line.length).reduce<Block[]>((a, b) => {
    const p = a.at(-1);
    if (b.t === "ol" && p?.t === "ol" && b.items[0].n === (p.items.filter((x) => x.depth === 0).at(-1)?.n ?? 0) + 1) p.items.push(...b.items); else a.push(b);
    return a;
  }, []);
}

/** 답을 글자로만 (복사): 근거 번호와 꾸밈을 뺀다 */
export const plainAnswer = (text: string) => text.replace(/ ?\[자료[^\]\n]*\]/g, "").replace(/\*\*/g, "").trim();

// ───────── 예시 질문 ─────────

type Example = { q: string; need?: string; for?: "tech" | "office" | "admin" };
const EXAMPLES: Example[] = [
  { q: "오늘 내가 할 일 뭐 있어요?" },
  { q: "YH6115 엔진오일 필터 재고 있어요?", need: "view_parts", for: "tech" },
  { q: "트랙터 시동이 안 걸려요. 어디부터 봐요?", for: "tech" },
  { q: "지금 수리 중인 기계 알려 줘요", need: "view_operations", for: "tech" },
  { q: "이번 주 방문수리 일정은?", need: "view_onsite", for: "tech" },
  { q: "기계를 팔았는데 어디에 적어요?", for: "office" },
  { q: "미수금 많은 고객부터 알려 줘요", need: "view_receivables", for: "office" },
  { q: "부품 명세서가 왔는데 어떻게 넣어요?", need: "manage_purchases", for: "office" },
  { q: "이번 달 매출 얼마예요?", need: "view_stats", for: "admin" },
  { q: "재고에 있는 중고 트랙터 보여 줘요", need: "view_machines", for: "admin" },
  { q: "잘못 넣은 거래는 어떻게 지워요?", for: "office" },
  { q: "이번 주 회사 일정 알려 줘요" },
];
/** 그 사람 팀에 맞는 것부터, 볼 수 있는 것만 */
export function exampleQuestions(team: string | null | undefined, isAdmin: boolean, can: (key: string) => boolean, max = 4): string[] {
  const t = team ?? "", mine = /기사|정비|현장/.test(t) ? "tech" : /사무|경리|영업/.test(t) ? "office" : isAdmin ? "admin" : "tech";
  const rank = (e: Example) => (!e.for ? 1 : e.for === mine ? 0 : 2);
  const ok = EXAMPLES.filter((e) => !e.need || can(e.need));
  const first = ok.filter((e) => e === EXAMPLES[0]);
  return [...first, ...ok.filter((e) => e !== EXAMPLES[0]).map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map((x) => x.e)].slice(0, max).map((e) => e.q);
}

// ───────── 지난 대화 ─────────

export type ChatRow = { id: string; title: string; last_at: string; snippet: string | null };
/** 오늘 / 어제 / 최근 7일 / 달별 */
export function historyGroups<T extends { last_at: string }>(rows: T[], now = Date.now()): { label: string; rows: T[] }[] {
  const today = todayKst(now), yesterday = addDaysKst(-1, now), week = addDaysKst(-7, now), out: { label: string; rows: T[] }[] = [];
  for (const r of rows) {
    const d = todayKst(Date.parse(r.last_at));
    const label = d >= today ? "오늘" : d === yesterday ? "어제" : d > week ? "최근 7일" : `${d.slice(0, 4) === today.slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${Number(d.slice(5, 7))}월`;
    const g = out.at(-1);
    if (g?.label === label) g.rows.push(r); else out.push({ label, rows: [r] });
  }
  return out;
}

// ───────── 관리자: 직원 질문 ─────────

export type LogEntry = { id: string; at: string; who: string; where: string; question: string; answer: string; helpful: boolean | null; problems: string[]; failed: boolean; sources: Source[]; old?: boolean };
export type LogMsg = AskRow & { seq: number; chat_id: string; replaced: boolean; chat: { user_name: string | null } | null };

/** 대화 줄들을 질문·답 한 쌍으로. 다시 물은 질문은 마지막 답을 보인다 */
export function pairLog(rows: LogMsg[]): LogEntry[] {
  const out: LogEntry[] = [], open = new Map<string, LogEntry>();
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    const meta = r.meta ?? {};
    if (r.role === "user") {
      const e: LogEntry = { id: r.id, at: r.created_at, who: r.chat?.user_name ?? "?", where: String(meta.screen ?? meta.route ?? "물어보기"), question: r.content, answer: "", helpful: null, problems: Array.isArray(meta.problems) ? meta.problems.map(String) : [], failed: false, sources: [] };
      open.set(r.chat_id, e); out.push(e);
      continue;
    }
    const e = open.get(r.chat_id);
    if (!e) continue;
    Object.assign(e, { answer: r.content || String(meta.error ?? ""), failed: r.status === "error", sources: mergeSources([], meta.sources) });
    // 처음 답이 별로였다는 표시는 다시 물은 뒤에도 남긴다
    e.helpful = r.helpful ?? e.helpful;
  }
  return out.reverse();
}
