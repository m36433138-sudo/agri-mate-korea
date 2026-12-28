/** 업무 길잡이 화면 쪽 도우미: 찾기, 권한, 홈에 보일 일감 (내용은 supabase/functions/_shared/workGuide.ts 하나) */
import { GLOSSARY, WORK_GUIDES, type GuideStart, type WorkGuide } from "../../supabase/functions/_shared/workGuide";
import { norm } from "../../supabase/functions/_shared/guideSearch";

export * from "../../supabase/functions/_shared/workGuide";

type Can = (key: string) => boolean;

export const guideOf = (id: string | null | undefined): WorkGuide | undefined => WORK_GUIDES.find((g) => g.id === id);
export const allowed = (need: string[] | undefined, can: Can) => !need?.length || need.some(can);
export const canDo = (g: WorkGuide, can: Can) => allowed(g.need, can);
/** 바로 열 수 있는 화면 (권한 있는 것만, 앞이 큰 버튼) */
export const startsFor = (g: WorkGuide, can: Can): GuideStart[] => (g.starts ?? []).filter((s) => allowed(s.need, can));

// ───────── 찾기: 「기계매출은 어디서 하나요」처럼 물어도 찾는다 (AI도 같은 찾기를 쓴다) ─────────

export { searchGuides } from "../../supabase/functions/_shared/guideSearch";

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
