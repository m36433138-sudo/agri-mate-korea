/**
 * 작업현황판 「작업 챙기기」: 한 줄에 더한 약속한 날 · 하는 날 · 진단 · 부품 기다림 · 나가기 전 확인 · 손님께 알림.
 * 모두 전산 전용 칸이다(시트로 안 나간다). 카드에는 지금 가장 급한 말 한 줄(jobLine)만 보이고, 나머지는 눌러서 본다.
 */
import { workKinds } from "@/lib/boardInsurance";
import { WORK_KINDS, hoursText, kindOf, waitingText, type WorkKind } from "@/lib/boardKind";
import { prepProgress } from "@/lib/boardPrep";
import { splitNames } from "@/hooks/useTechnicians";
import { todayKst } from "@/lib/kstDate";
import { getStatus, type SheetRow } from "@/types/operations";

export type Consent = "동의" | "안 함";
export type ConsentHow = "전화" | "만나서" | "문자";
export type ToldWhat = "접수" | "예상 금액" | "부품" | "약속 변경" | "다 됨";
/** save_board_job 이 받는 칸. 보낸 칸만 바뀐다 */
export type JobPatch = Partial<{ promised_on: string | null; plan_on: string | null; technician: string | null; diagnosis: string | null; quote_amount: number | null; consent: Consent | null; consent_how: ConsentHow | null; told: ToldWhat | null; machine_hours: number | null; work_kind: WorkKind | null; waiting_for: string | null }>;
export type WaitNote = { is_done: boolean; ordered_on?: string | null; expected_on?: string | null };

const DAY = 86_400_000;
const at = (d: string) => new Date(`${d}T00:00:00Z`);
export const daysTo = (d: string, today: string) => Math.round((at(d).getTime() - at(today).getTime()) / DAY);
export const plusDays = (d: string, n: number) => new Date(at(d).getTime() + n * DAY).toISOString().slice(0, 10);
/** 12/30(수) */
export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${"일월화수목금토"[at(d).getUTCDay()]})`;
export const dayWord = (d: string, today: string) => ({ "-1": "어제", 0: "오늘", 1: "내일" } as Record<string, string>)[daysTo(d, today)] ?? md(d);

/** 부품 기다림 요약: 아직 안 온 것, 시킨 것, 가장 늦게 오는 날(다 와야 고친다), 온다던 날이 지난 것 */
export function partsWait(notes: WaitNote[], today: string) {
  const left = notes.filter((n) => !n.is_done);
  const days = left.map((n) => n.expected_on).filter((d): d is string => !!d).sort();
  return {
    left: left.length, came: notes.length - left.length,
    toOrder: left.filter((n) => !n.ordered_on).length,
    late: days.filter((d) => d < today).length,
    /** 안 시켰거나 날짜를 모르는 것이 있으면 다 오는 날은 아직 모른다 */
    readyOn: left.length > 0 && days.length === left.length ? days[days.length - 1] : null,
  };
}

/** 손님께 금액을 여쭤 볼 일인지: 재고 기계와 보험만 하는 일은 아니다 */
export const asksPrice = (row: SheetRow) => !row._machineId && workKinds(row).general;
/** 아직 손이 남은 단계 (고치기 전·고치는 중) */
export const isOpenWork = (row: SheetRow) => ["입고대기", "수리대기", "수리중"].includes(getStatus(row));
const isReady = (row: SheetRow) => ["수리완료", "출고대기"].includes(getStatus(row));
const techsOf = (row: SheetRow) => splitNames(row.수리기사);

export type JobTone = "late" | "ask" | "wait" | "calm" | "quiet" | "good";
export type JobLine = { tone: JobTone; text: string; /** 오른쪽에 붙는 약속한 날 */ due: string | null; step: JobStepKey };
export type JobStepKey = "machine" | "plan" | "diag" | "parts" | "check" | "tell";

/** 카드 한 줄: 지금 가장 먼저 볼 것 하나 */
export function jobLine(row: SheetRow, notes: WaitNote[], today = todayKst()): JobLine {
  const p = row._promisedOn ?? null, w = partsWait(notes, today);
  const due = p ? `${dayWord(p, today)}까지` : null;
  const line = (tone: JobTone, step: JobStepKey, text: string, d: string | null = due): JobLine => ({ tone, step, text, due: d });
  const wait = waitingText(row), waiting = () => line("wait", "parts", wait ? `부품 대기 · ${wait}` : "부품 대기");
  if (isReady(row)) {
    if (wait !== null) return waiting();
    if (!row._machineId) {
      const c = prepProgress(row._prepChecks);
      if (!c.all) return line("ask", "check", c.done ? `나가기 전 확인 ${c.done}/${c.total}` : "나가기 전에 확인해 주세요");
    }
    if (row._machineId && !row._buyerPhone) return line("quiet", "plan", "작업 챙기기");
    if (row._toldWhat !== "다 됨") return line("ask", "tell", "다 됐다고 손님께 알려 주세요");
    return line("good", "tell", `손님께 알렸어요 · ${dayWord(todayKst(new Date(row._toldAt!)), today)}`, null);
  }
  if (p && p < today && isOpenWork(row)) return line("late", "plan", `약속한 날이 ${-daysTo(p, today)}일 지났어요`, md(p));
  if (row._consent === "안 함") return line("ask", "diag", "손님이 안 고치신대요");
  if (w.late) return line("late", "parts", `부품이 안 왔어요 · ${w.late}개 늦음`);
  if (p && w.readyOn && w.readyOn > p && isOpenWork(row)) return line("ask", "plan", "부품이 약속한 날보다 늦게 와요");
  if (row._quoteAmount && !row._consent && asksPrice(row)) return line("ask", "diag", "예상 금액, 손님 답 기다려요");
  if (wait !== null) return waiting();
  if (w.left) return line("wait", "parts", w.readyOn ? `부품 ${w.left}개 · ${dayWord(w.readyOn, today)} 와요` : w.toOrder ? `부품 ${w.toOrder}개 시켜야 해요` : `부품 ${w.left}개 기다려요`);
  if (getStatus(row) === "보류") return line("quiet", "plan", "보류 중");
  if (!techsOf(row).length) return line("quiet", "plan", "누가 할지 정해 주세요");
  if (!p) return line("quiet", "plan", "언제까지 할지 정해 주세요");
  if (row._planOn && row._planOn !== p) return line("calm", "plan", `${dayWord(row._planOn, today)} 고쳐요`);
  return line("calm", "plan", "약속한 날");
}

export type JobStep = { key: JobStepKey; title: string; done: boolean; text: string };

/** 「작업 챙기기」 창의 걸음들. 순서를 막지는 않는다: 지금 할 것(jobLine.step)만 펼쳐 둔다 */
export function jobSteps(row: SheetRow, notes: WaitNote[], today = todayKst()): JobStep[] {
  const w = partsWait(notes, today), wait = waitingText(row), c = prepProgress(row._prepChecks);
  const won = row._quoteAmount ? `${row._quoteAmount.toLocaleString("ko-KR")}원` : "";
  const price = !asksPrice(row) || !won ? "" : row._consent === "동의" ? `${won} 동의함` : row._consent === "안 함" ? `${won} 안 고치신대요` : `${won} 답 기다림`;
  return [
    { key: "machine", title: "기계 시간 · 하는 일", done: !!row._hours,
      text: [row._hours ? hoursText(row._hours) : "시간 안 적음", WORK_KINDS.find((k) => k.key === kindOf(row))!.label].join(" · ") },
    { key: "plan", title: "누가 · 언제까지", done: !!techsOf(row).length && !!row._promisedOn,
      text: [row.수리기사 || "기사 안 정함", row._promisedOn ? `${dayWord(row._promisedOn, today)}까지` : "날짜 안 정함"].join(" · ") },
    { key: "diag", title: "어디가 고장이에요?", done: !!row._diagnosis && (!asksPrice(row) || !row._quoteAmount || row._consent === "동의"),
      text: [row._diagnosis?.replace(/\s+/g, " "), price].filter(Boolean).join(" · ") || "아직 안 적음" },
    { key: "parts", title: "필요한 부품", done: w.left === 0 && wait === null,
      text: wait !== null ? `기다리는 중${wait ? ` · ${wait}` : ""}` : w.left ? [`${w.left}개 기다림`, w.toOrder ? `${w.toOrder}개는 아직 안 시킴` : w.readyOn ? `${dayWord(w.readyOn, today)} 다 와요` : ""].filter(Boolean).join(" · ") : w.came ? `${w.came}개 다 왔어요` : "기다리는 부품 없음" },
    ...(row._machineId ? [] : [{ key: "check" as const, title: "나가기 전 확인", done: c.all, text: c.total ? (c.all ? "다 확인했어요" : `${c.done}/${c.total} 확인`) : "수리가 끝나면 해요" }]),
    ...(row._machineId && !row._buyerPhone ? [] : [{ key: "tell" as const, title: "손님께 알리기", done: row._toldWhat === "다 됨", text: row._toldAt && row._toldWhat ? `${dayWord(todayKst(new Date(row._toldAt)), today)} 「${row._toldWhat}」 알림${row._toldBy ? ` · ${row._toldBy}` : ""}` : "아직 안 알림" }]),
  ];
}

/** 다음 단계로 넘기기 전 확인 창에 붙는 말 (막지는 않는다) */
export function transitionHint(row: SheetRow, next: string): { text: string; step: JobStepKey } | null {
  const wait = waitingText(row);
  if (wait !== null && (next === "출고대기" || next === "완료")) return { step: "parts", text: `아직 기다리는 부품이 있다고 적혀 있어요${wait ? `: ${wait}` : ""}.` };
  if (row._machineId) return null;
  if (next === "수리중" && asksPrice(row) && row._quoteAmount && row._consent !== "동의")
    return { step: "diag", text: row._consent === "안 함" ? "손님이 안 고치신다고 적혀 있어요." : "예상 금액에 손님 답을 아직 못 받았어요." };
  if (next === "완료") {
    const c = prepProgress(row._prepChecks);
    if (!c.all) return { step: "check", text: c.total ? `나가기 전 확인이 ${c.left.length}개 남았어요: ${c.left.map((i) => i.label).join(", ")}` : "나가기 전 확인을 아직 안 했어요." };
  }
  return null;
}

/** 하루 일감에 나오는 줄인지: 그날 하기로 한 것. 오늘에는 밀린 것과, 날짜 없이 고치는 중인 것도 */
export function inDay(row: SheetRow, day: string, today: string): boolean {
  if (!isOpenWork(row)) return false;
  if (day !== today) return row._planOn === day;
  return row._planOn ? row._planOn <= today : getStatus(row) === "수리중";
}

export type DayVisit = { id: string; technician: string | null; scheduled_on: string | null; status: string };
export type DayGroup<V> = { name: string; rows: SheetRow[]; visits: V[] };

/** 하루 일감: 사람마다 묶는다(둘이 하는 일은 둘 다에게). 약속이 급한 것부터, 기사를 안 정한 것은 맨 아래 */
export function dayPlan<V extends DayVisit>(rows: SheetRow[], visits: V[], day: string, today: string): { groups: DayGroup<V>[]; undated: SheetRow[] } {
  const by = new Map<string, DayGroup<V>>();
  const of = (name: string) => { if (!by.has(name)) by.set(name, { name, rows: [], visits: [] }); return by.get(name)!; };
  const urgent = (a: SheetRow, b: SheetRow) => (a._promisedOn ?? "9").localeCompare(b._promisedOn ?? "9") || (a._planOn ?? "9").localeCompare(b._planOn ?? "9");
  for (const r of rows.filter((x) => inDay(x, day, today)).sort(urgent)) for (const n of techsOf(r).length ? techsOf(r) : [""]) of(n).rows.push(r);
  for (const v of visits) {
    if (v.status === "완료" || v.status === "보류" || !v.scheduled_on || (day === today ? v.scheduled_on > today : v.scheduled_on !== day)) continue;
    for (const n of splitNames(v.technician).length ? splitNames(v.technician) : [""]) of(n).visits.push(v);
  }
  const groups = [...by.values()].sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, "ko"));
  return { groups, undated: rows.filter((r) => isOpenWork(r) && !r._planOn && !inDay(r, today, today)).sort(urgent) };
}
