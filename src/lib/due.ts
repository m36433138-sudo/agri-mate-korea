/**
 * 다가오는 기한: 홈 카드(「이번 주에 할 일」), 전체 목록(/due), 직접 적기, 회사 기한 켜고 끄기의 규칙.
 * 자료는 DB 함수 due_feed(홈) · due_list(목록) · due_rules_list 가 주고, 여기서는 나누고 말로 바꾸기만 한다.
 */
import { inspectionStatus } from "@/lib/vehicleInspection";
import { maturityStatus } from "@/lib/loans";

export type DueArea = "사내" | "세금" | "4대보험" | "노무" | "등기·허가" | "보험·계약" | "거래처" | "차량" | "대출" | "얀마" | "미수금";
/** 홈 카드 한 줄 (due_feed) */
export type DueFeedRow = { source: string; source_id: string; area: string; title: string; due_on: string; days: number; url: string };
export type DueRepeat = "monthly" | "yearly";
/** 목록 한 줄 (due_list). kind: own 직접 적은 것, rule 회사 기한, auto 다른 화면에서 저절로 모인 것 */
export type DueItem = {
  source: string; id: string; area: string; title: string; due_on: string; days: number; url: string | null; kind: "own" | "rule" | "auto";
  legal_on?: string; status?: "todo" | "done" | "skip"; done_on?: string | null; done_by?: string | null; done_note?: string | null; note?: string | null;
  audience?: string; people?: string[] | null; who?: string | null; repeat?: DueRepeat | null; notify_days?: number; shift?: boolean;
  moved?: number; moved_from?: string | null; by?: string | null; can_edit?: boolean; can_move?: boolean; law?: string | null; source_url?: string | null; hint?: string | null;
};
export type DueList = { today: string; admin: boolean; items: DueItem[]; done: DueItem[]; digest: boolean; to_pick: number };
export type DueRule = {
  key: string; title: string; area: string; months: number[]; day: number; audience: string; law: string | null; source_url: string | null; checked_on: string | null; hint: string | null;
  on: boolean; pick_one: string | null; notify_days: number; entity: string[] | null; starts_on: string | null; ends_on: string | null; covered: boolean; by: string | null; next_on: string | null;
};

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);
export const daysTo = (today: string, d: string) => Math.round((at(d) - at(today)) / DAY);
const WEEK = "일월화수목금토";
export const weekday = (d: string) => WEEK[new Date(at(d)).getUTCDay()];
/** 「1월 11일(월)」, 해가 다르면 「2027년 1월 11일(월)」 */
export function dayLabel(d: string, today?: string): string {
  const y = today && d.slice(0, 4) !== today.slice(0, 4) && daysTo(today, d) > 120 ? `${d.slice(0, 4)}년 ` : "";
  return `${y}${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일(${weekday(d)})`;
}
/** 「3일 지남」「오늘」「내일」「5일 뒤」 */
export const whenLabel = (days: number) => (days < 0 ? `${-days}일 지남` : days === 0 ? "오늘" : days === 1 ? "내일" : `${days}일 뒤`);
export type DueTone = "late" | "today" | "soon" | "later";
export const dueTone = (days: number): DueTone => (days < 0 ? "late" : days === 0 ? "today" : days <= 3 ? "soon" : "later");
export const DUE_TONE_STYLE: Record<DueTone, string> = {
  late: "bg-red-500/15 text-red-700 dark:text-red-300",
  today: "bg-red-500/15 text-red-700 dark:text-red-300",
  soon: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  later: "bg-muted text-muted-foreground",
};

// ── 홈 카드 ───────────────────────────────────────────────
/** 며칠 앞부터 홈에 보일지: 차량 검사와 대출 만기는 한 달, 이자는 이틀, 나머지는 일주일 */
const HOME_DAYS: Record<string, number> = { vehicle: 30, loan: 30, loan_interest: 2 };
export const HOME_LOOK = 30;
/** 급한 순: 오늘까지인 것 → 막 지난 것부터 → 다가오는 것 (오래 지난 약속이 오늘 할 일을 가리지 않게) */
export const homeRows = <T extends Pick<DueFeedRow, "source" | "days">>(rows: T[]): T[] => {
  const rank = (d: number) => (d === 0 ? 0 : d < 0 ? 1 : 2);
  return rows.filter((r) => r.days <= (HOME_DAYS[r.source] ?? 7)).sort((a, b) => rank(a.days) - rank(b.days) || Math.abs(a.days) - Math.abs(b.days));
};

/** 한 줄 아래에 붙일 말: 차량·대출은 무엇을 해야 하는지까지 */
export function dueDetail(r: Pick<DueFeedRow, "source" | "due_on" | "area">, today: string): string {
  if (r.source === "vehicle") return inspectionStatus(r.due_on, today).detail;
  if (r.source === "loan") return maturityStatus({ status: "active", maturity_date: r.due_on, repaid_on: null }, today).detail;
  if (r.source === "loan_interest") return `${dayLabel(r.due_on)} · 통장 잔액을 확인해 주세요`;
  return `${dayLabel(r.due_on)} · ${areaOf(r.area)}`;
}
/** 누르면 갈 곳: 직접 적은 것은 「끝냄」을 누를 수 있는 곳, 차량 검사는 그 차의 「검사 받음」 창, 나머지는 그 화면 */
export const dueLink = (source: string, id: string, url: string | null | undefined): string =>
  source === "item" ? `/due?id=${id}` : source === "vehicle" ? `/assets?tab=vehicles&done=${id}` : url ?? "/";
/** 카드 제목 옆 한마디 */
export function homeSummary(rows: Pick<DueFeedRow, "days">[]): string {
  const late = rows.filter((r) => r.days < 0).length, now = rows.filter((r) => r.days === 0).length;
  return [late && `지난 것 ${late}`, now && `오늘 ${now}`].filter(Boolean).join(" · ") || `${rows.length}가지`;
}

// ── 전체 목록 ─────────────────────────────────────────────
export type DueGroup = { key: "late" | "week" | "month" | "later"; label: string; items: DueItem[] };
/** 지난 것 / 이번 주(오늘부터 7일) / 이번 달 / 그 뒤. 달이 일주일도 안 남았으면 셋째 칸은 다음 달 */
export function dueGroups(items: DueItem[], today: string): DueGroup[] {
  const m = addDays(today, 8).slice(0, 7);
  const g: Record<DueGroup["key"], DueItem[]> = { late: [], week: [], month: [], later: [] };
  for (const i of items) g[i.days < 0 ? "late" : i.days <= 7 ? "week" : i.due_on.slice(0, 7) === m ? "month" : "later"].push(i);
  const label = { late: "지난 것", week: "이번 주", month: m === today.slice(0, 7) ? "이번 달" : "다음 달", later: "그 뒤" };
  return (["late", "week", "month", "later"] as const).map((key) => ({ key, label: label[key], items: g[key] }));
}
/** 다른 화면이 넣는 분야 이름이 조금 달라도 거르기에서는 한 칸으로 */
export const areaOf = (area: string) => (area === "세무" ? "세금" : area);
const AREA_ORDER = ["세금", "4대보험", "급여", "노무", "거래처", "얀마", "대출", "미수금", "차량", "등기·허가", "보험·계약", "사내"];
export function areaCounts(items: Pick<DueItem, "area">[]): { value: string; count: number }[] {
  const n = new Map<string, number>();
  for (const i of items) n.set(areaOf(i.area), (n.get(areaOf(i.area)) ?? 0) + 1);
  const at = (a: string) => (AREA_ORDER.indexOf(a) + 1 || 99);
  return [...n].map(([value, count]) => ({ value, count })).sort((a, b) => at(a.value) - at(b.value));
}
export const repeatLabel = (r: DueRepeat | null | undefined, legalOn?: string): string =>
  !r ? "" : r === "monthly" ? `매달${legalOn ? ` ${Number(legalOn.slice(8, 10))}일` : ""}` : `매년${legalOn ? ` ${Number(legalOn.slice(5, 7))}월 ${Number(legalOn.slice(8, 10))}일` : ""}`;
/** 법으로 정한 날이 쉬는 날이라 밀렸을 때 */
export const shiftedNote = (i: Pick<DueItem, "legal_on" | "due_on" | "moved">): string | null =>
  i.legal_on && i.legal_on < i.due_on && !i.moved ? `${dayLabel(i.legal_on)}이 쉬는 날이라 ${dayLabel(i.due_on)}까지` : null;
export const AUDIENCE_LABEL: Record<string, string> = { staff: "직원 모두", admin: "관리자", view_accounting: "세무·마감 보는 사람" };
export const whoLabel = (i: Pick<DueItem, "who" | "audience" | "kind">): string => (i.kind === "auto" ? "" : i.who ? i.who : AUDIENCE_LABEL[i.audience ?? "staff"] ?? "");

/** 미루기 빠른 날짜 (지금 기한과 오늘 중 늦은 날에서) */
export function moveChoices(dueOn: string, today: string): { label: string; date: string }[] {
  const from = dueOn > today ? dueOn : today;
  const [y, m, d] = from.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const month = new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
  return [{ label: "하루", date: addDays(from, 1) }, { label: "사흘", date: addDays(from, 3) }, { label: "일주일", date: addDays(from, 7) }, { label: "한 달", date: month }];
}

// ── 직접 적기 ─────────────────────────────────────────────
export type DueWho = "me" | "pick" | "staff" | "admin";
export type DueForm = { id: string; title: string; area: string; due_on: string; repeat: "" | DueRepeat; shift: boolean; who: DueWho; people: string; notify_days: number; note: string; url: string };
export const FORM_AREAS = ["사내", "보험·계약", "등기·허가", "거래처", "세금", "4대보험", "노무"];
export const NOTIFY_CHOICES = [{ v: 0, l: "그날" }, { v: 1, l: "하루 전" }, { v: 3, l: "3일 전" }, { v: 7, l: "일주일 전" }, { v: 14, l: "2주 전" }, { v: 30, l: "한 달 전" }];
export const emptyDue = (id: string, dueOn: string): DueForm => ({ id, title: "", area: "사내", due_on: dueOn, repeat: "", shift: false, who: "me", people: "", notify_days: 3, note: "", url: "" });
/** 처음이라 무엇을 적을지 모를 때: 누르면 제목·분야·되풀이·알림이 채워진다 (날짜는 꼭 사람이 고른다) */
export const DUE_EXAMPLES: { label: string; set: Partial<DueForm> }[] = [
  { label: "자동차 보험", set: { title: "자동차 보험 다시 들기", area: "보험·계약", repeat: "yearly", notify_days: 30 } },
  { label: "화재 보험", set: { title: "화재 보험 다시 들기", area: "보험·계약", repeat: "yearly", notify_days: 30 } },
  { label: "임대차 계약", set: { title: "임대차 계약 끝나는 날", area: "보험·계약", notify_days: 60 } },
  { label: "임원 임기 등기", set: { title: "법인 임원 임기 끝나는 날(등기)", area: "등기·허가", notify_days: 60 } },
  { label: "소방·전기 점검", set: { title: "소방·전기 점검", area: "등기·허가", repeat: "yearly", notify_days: 14 } },
  { label: "월세 내기", set: { title: "월세 내기", area: "거래처", repeat: "monthly", notify_days: 3, shift: true } },
];
type Person = { name: string; user_id: string | null };
const names = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);
export function dueProblems(f: DueForm, today: string, staff: Person[]): string[] {
  const out: string[] = [];
  if (!f.title.trim()) out.push("무엇을 해야 하는지 적어 주세요");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.due_on)) out.push("날짜를 골라 주세요");
  else if (f.due_on < today) out.push("날짜가 이미 지났어요. 오늘이나 그 뒤로 골라 주세요");
  if (f.who === "pick") {
    const list = names(f.people);
    if (!list.length) out.push("누가 할 일인지 골라 주세요");
    const lost = list.filter((n) => !staff.some((s) => s.name === n && s.user_id));
    if (lost.length) out.push(`${lost.join(", ")} 님은 전산 계정이 없어 알림을 받을 수 없어요`);
  }
  return out;
}
export function duePayload(f: DueForm, me: string, staff: Person[]) {
  const people = f.who === "me" ? [me] : f.who === "pick" ? names(f.people).map((n) => staff.find((s) => s.name === n && s.user_id)?.user_id).filter((x): x is string => !!x) : null;
  return {
    id: f.id, title: f.title.trim(), area: f.area, due_on: f.due_on, repeat: f.repeat || null, shift: f.shift, audience: f.who === "admin" ? "admin" : "staff",
    people, notify_days: f.notify_days, note: f.note.trim() || null, url: f.url || null,
  };
}
export function dueToForm(i: DueItem, me: string, staff: Person[]): DueForm {
  const people = i.people ?? null;
  const who: DueWho = people ? (people.length === 1 && people[0] === me ? "me" : "pick") : i.audience === "admin" ? "admin" : "staff";
  return {
    id: i.id, title: i.title, area: i.area, due_on: i.due_on, repeat: i.repeat ?? "", shift: !!i.shift, who, notify_days: i.notify_days ?? 3, note: i.note ?? "", url: i.url ?? "",
    people: who === "pick" ? (people ?? []).map((u) => staff.find((s) => s.user_id === u)?.name).filter(Boolean).join(", ") : "",
  };
}

// ── 회사 기한 켜고 끄기 ───────────────────────────────────
/** 「매달 10일」「1월·7월 25일」「매달 말일」 */
export function ruleWhen(r: Pick<DueRule, "months" | "day">): string {
  const day = r.day >= 31 || (r.day === 30 && r.months.every((m) => [4, 6, 9, 11].includes(m))) ? "말일" : `${r.day}일`;
  return r.months.length === 12 ? `매달 ${day}` : `${r.months.map((m) => `${m}월`).join("·")} ${day}`;
}
export const entityLabel = (e: string[] | null): string | null => (!e ? null : e.length > 1 ? "사업자마다" : e[0] === "corp" ? "법인만" : "개인사업자만");
/** 아직 고르지 않은 것(매달/반기)은 맨 위로 */
export function ruleGroups(rules: DueRule[]): { pick: DueRule[]; on: DueRule[]; off: DueRule[] } {
  const live = rules.filter((r) => !r.covered);
  const picks = new Set(live.map((r) => r.pick_one).filter((p): p is string => !!p && !live.some((r) => r.pick_one === p && r.on)));
  const pick = live.filter((r) => r.pick_one && picks.has(r.pick_one));
  return { pick, on: live.filter((r) => r.on), off: live.filter((r) => !r.on && !pick.includes(r)) };
}
