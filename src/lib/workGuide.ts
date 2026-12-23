/** 업무 길잡이 화면 쪽 도우미: 찾기, 권한, 홈에 보일 일감 (내용은 supabase/functions/_shared/workGuide.ts 하나) */
import { GLOSSARY, WORK_GUIDES, type GuideStart, type WorkGuide } from "../../supabase/functions/_shared/workGuide";

export * from "../../supabase/functions/_shared/workGuide";

type Can = (key: string) => boolean;

export const guideOf = (id: string | null | undefined): WorkGuide | undefined => WORK_GUIDES.find((g) => g.id === id);
export const allowed = (need: string[] | undefined, can: Can) => !need?.length || need.some(can);
export const canDo = (g: WorkGuide, can: Can) => allowed(g.need, can);
/** 바로 열 수 있는 화면 (권한 있는 것만, 앞이 큰 버튼) */
export const startsFor = (g: WorkGuide, can: Can): GuideStart[] => (g.starts ?? []).filter((s) => allowed(s.need, can));

// ───────── 찾기: 「기계매출은 어디서 하나요」처럼 물어도 찾는다 ─────────

const norm = (s: string) => s.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/** 묻는 말에 붙는 낱말은 뺀다 */
const FILLER = /^(어디|어디서|어디로|어디에|어디에서|어떻게|어떡해|어떡하지|무엇|뭐|뭘|왜|좀|하나요|해요|하나|하면|하는|할까요|하는지|하려면|하려고|되나요|돼요|되나|있나요|있어요|나요|법|방법|방법은|화면|메뉴|버튼|에서|에|로|을|를|이|가|은|는|요)$/;
const TAIL = /(에서는|에서|으로|부터|까지|에게|한테|하려면|하려고|하나요|할까요|해야|하면|하는|했어요|했는데|해요|하기|은|는|이|가|을|를|로|에|도|만|의|요)$/;

function tokens(q: string): string[] {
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

export function searchWords(q: string) {
  const n = norm(q);
  if (!n) return GLOSSARY;
  return GLOSSARY.filter((w) => norm(`${w.word}${w.say ?? ""}`).includes(n) || (n.length >= 2 && norm(w.mean).includes(n)));
}

// ───────── 홈에 보일 일감 ─────────

const TECH = ["repair-done", "visit-done", "repair-in", "parts-wait", "part-find", "visit-in"];
const OFFICE = ["repair-in", "part-sell", "money-in", "part-in", "ledger", "undo"];
const SALES = ["sell", "sell-trade", "quote", "customer-machine", "used-in", "ledger"];
const ADMIN = ["sell", "machine-in", "repair-done", "part-sell", "money-in", "undo"];
const REST = ["ledger", "part-find", "undo", "leave", "schedule", "restore"];
export const HOME_GUIDES = 6;

/** 팀마다 자주 하는 일 6가지 (권한이 없는 일은 빼고 다른 일로 채운다) */
export function homeGuides(team: string | null | undefined, isAdmin: boolean, can: Can): WorkGuide[] {
  const t = (team ?? "").replace(/\s+/g, "");
  const first = /기사|정비|현장/.test(t) ? TECH : /영업/.test(t) ? SALES : /사무|경리/.test(t) ? OFFICE : isAdmin ? ADMIN : TECH;
  const out: WorkGuide[] = [];
  for (const id of [...first, ...REST]) {
    const g = guideOf(id);
    if (g && canDo(g, can) && !out.includes(g)) out.push(g);
    if (out.length >= HOME_GUIDES) break;
  }
  return out;
}

/** 지금 열린 창·화면 이름에 맞는 일감 (도우미가 순서를 먼저 보여 준다) */
export function guideForScreen(name: string | null | undefined): WorkGuide | undefined {
  const n = norm(name ?? "");
  if (!n) return undefined;
  return WORK_GUIDES.find((g) => g.screens?.some((s) => norm(s) === n)) ?? WORK_GUIDES.find((g) => g.screens?.some((s) => n.startsWith(norm(s))));
}

/** 손님을 고른 뒤 갈 곳 */
export const pickPath = (pick: NonNullable<WorkGuide["pick"]>, customerId: string) =>
  `/customers/${customerId}#${pick === "ledger" ? "customer-ledger" : "customer-machines"}`;
