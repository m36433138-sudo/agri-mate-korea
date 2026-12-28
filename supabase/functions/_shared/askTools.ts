/**
 * AI가 전산에서 찾아볼 수 있는 것 (도구). 모두 읽기만 하고, 물어본 사람의 로그인으로 DB 함수 ask_* 를 부른다.
 * 권한·전화 가리기·주소 줄이기는 DB(0141_ask_ai.sql)가 하고, 여기서는 찾은 줄을 짧은 글과 「누를 수 있는 근거」로 바꾼다.
 * 공급가·원가표, 급여, 주민등록번호, 계좌번호를 찾는 도구는 일부러 만들지 않는다.
 * 순수 파일: DB는 rpc 하나만 쓰는 모양(AskDb)으로 받아 시험에서도 그대로 돌린다.
 */
import { APP_GUIDE, PERMISSION_LABELS } from "./appGuide.ts";
import { FLOWS } from "./flows/index.ts";
import { norm, searchGuides, searchManual } from "./guideSearch.ts";
import type { Json, Source, SourceKind } from "./askShared.ts";
import { codePatterns, modelsAsked, pickErrors, pickNotes, serviceContext, wordsAsked, type ErrorRow, type NoteRow } from "./serviceContext.ts";

export type AskDb = { rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> };

const LAST = 900;
/** 한 대화의 근거 번호표. 같은 주소는 같은 번호, 이어 묻는 질문에서는 지난 번호 다음부터 */
export class Refs {
  list: Source[] = [];
  private fresh: Source[] = [];
  constructor(old: Source[] = []) { this.list = old.filter((s) => s && Number.isInteger(s.n) && s.n > 0 && typeof s.url === "string"); }
  add(s: Omit<Source, "n">): string {
    const had = this.list.find((x) => x.url === s.url && x.kind === s.kind);
    if (had) return `[자료 ${had.n}]`;
    const n = Math.max(0, ...this.list.map((x) => x.n)) + 1;
    if (n > LAST) return "";
    const one = { n, ...s };
    this.list.push(one); this.fresh.push(one);
    return `[자료 ${n}]`;
  }
  find(n: unknown, ...kinds: SourceKind[]): Source | undefined {
    const x = Number(String(n ?? "").replace(/[^0-9]/g, ""));
    return this.list.find((s) => s.n === x && (!kinds.length || kinds.includes(s.kind)));
  }
  /** 새로 생긴 것 (화면에 바로 보낸다) */
  take(): Source[] { const f = this.fresh; this.fresh = []; return f; }
}

export type AskCtx = { db: AskDb; can: (key: string) => boolean; refs: Refs };
type Input = Record<string, unknown>;
type Tool = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  /** 찾는 동안 화면에 보일 말 */
  step: (i: Input) => string;
  run: (c: AskCtx, i: Input) => Promise<string>;
};

/** 직원에게 그대로 전해도 되는 실패 (AI가 다른 방법을 찾게 한다) */
class ToolError extends Error {}

// ───────── 다듬기 ─────────

const str = (v: unknown, max = 80) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");
const day = (v: unknown) => { const s = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null; };
const won = (v: unknown) => `${Math.round(Number(v) || 0).toLocaleString("en-US")}원`;
const md = (v: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? "")); return m ? `${m[1]}.${m[2]}.${m[3]}` : ""; };
const join = (...p: unknown[]) => p.filter((x) => x !== null && x !== undefined && x !== "" && x !== false).join(" · ");
const rowsOf = (d: Json, key = "rows"): Json[] => (Array.isArray(d?.[key]) ? d[key] : []);
const more = (total: unknown, shown: number) => (Number(total) > shown ? `\n(모두 ${total}건 가운데 ${shown}건만 보여요. 더 좁혀서 찾으세요)` : "");
const MAX_TEXT = 9000;
/** 너무 길면 줄 단위로 자른다 */
export function clip(text: string, max = MAX_TEXT): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf("\n", max);
  return `${text.slice(0, cut > max / 2 ? cut : max)}\n(길어서 여기까지만. 더 좁혀서 찾으세요)`;
}

const permission = (key: string) => (key === "staff" ? "직원" : PERMISSION_LABELS[key] ?? key);
const deniedText = (key: string) => (key === "staff" ? "직원 계정만 볼 수 있는 자료예요." : `물어본 사람에게 「${permission(key)}」 권한이 없어 볼 수 없는 자료예요. 관리자에게 「사용자 관리」에서 이 권한을 켜 달라고 하면 돼요.`);
const blocked = (d: Json): string | null => (d && typeof d === "object" && typeof d.denied === "string" ? deniedText(d.denied) : null);

async function call(c: AskCtx, name: string, args: Record<string, unknown> = {}): Promise<Json> {
  const { data, error } = await c.db.rpc(name, args);
  if (error) { console.error(`[ask] ${name}`, error.message); throw new ToolError("지금 이 자료를 읽지 못했어요."); }
  const no = blocked(data);
  if (no) throw new ToolError(no);
  return data;
}

const customerRef = (c: AskCtx, id: unknown, name: unknown) => (id ? c.refs.add({ kind: "customer", label: `${str(name, 30)} 고객`, url: `/customers/${id}`, id: String(id) }) : "");
const machineRef = (c: AskCtx, id: unknown, model: unknown) => (id ? c.refs.add({ kind: "machine", label: `${str(model, 30)} 기계`, url: `/machines/${id}`, id: String(id) }) : "");
const repairRef = (c: AskCtx, r: Json) => (r?.id && r?.machine_id ? c.refs.add({ kind: "repair", label: `${md(r.on)} 수리`, url: `/machines/${r.machine_id}#repair-${r.id}`, id: String(r.id) }) : "");
const partRef = (c: AskCtx, code: string) => (c.can("view_parts") ? c.refs.add({ kind: "part", label: `${code} 재고`, url: `/parts?search=${encodeURIComponent(code)}` }) : "");
const screenRef = (c: AskCtx, kind: SourceKind, label: string, url: string, need?: string) => (!need || c.can(need) ? c.refs.add({ kind, label, url }) : "");

const stockText = (list: Json): string => (Array.isArray(list) && list.length ? list.map((s: Json) => `${s.branch} ${s.qty}개${s.loc ? `(${s.loc})` : "(위치 안 적음)"}${s.min ? ` 적정 ${s.min}` : ""}`).join(", ") : "두 창고에 등록 안 됨");
const repairLine = (c: AskCtx, r: Json) => `- ${repairRef(c, r)} ${join(md(r.on), r.model, r.owner && `손님 ${r.owner}`, r.text && `「${r.text}」`, r.parts && `부품: ${r.parts}`, r.by && `기사 ${r.by}`, r.hours && `${r.hours}시간`, r.free ? "무상" : r.stock ? "재고 기계 정비" : won(r.cost))}`;

// ───────── 도구 ─────────

const text = (description: string) => ({ type: "string", description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false as const });
const NUM = text("찾은 자료 번호. [자료 3] 이면 3");

export const ASK_TOOLS: Tool[] = [
  {
    name: "find_customers",
    description: "고객 찾기. 이름, 사는 읍·면, 전화 끝 네 자리로 찾는다. 낱말을 띄어 쓰면 모두 맞는 사람만 나온다. 전화는 가려져 나온다.",
    input_schema: obj({ q: text("이름·지역·전화 끝자리. 예: 「고객가 장평」, 「1234」") }, ["q"]),
    step: (i) => `고객 「${str(i.q, 20)}」 찾는 중`,
    run: async (c, i) => {
      const d = await call(c, "ask_customers", { p_q: str(i.q) });
      const rows = rowsOf(d);
      if (!rows.length) return "맞는 고객이 없어요. 이름 한 부분이나 지역만으로 다시 찾아보세요.";
      return `고객 ${d.total}명\n${rows.map((r) => `- ${customerRef(c, r.id, r.name)} ${join(r.name, r.area, r.phone, r.machines ? `기계 ${r.machines}대${r.models ? ` (${r.models})` : ""}` : "기계 없음")}`).join("\n")}${more(d.total, rows.length)}`;
    },
  },
  {
    name: "customer_detail",
    description: "고객 한 사람의 가진 기계, 최근 수리, 방문 예정, 받을 돈(권한 있을 때). find_customers 나 다른 자료에 나온 고객 번호로 부른다.",
    input_schema: obj({ ref: NUM }, ["ref"]),
    step: () => "고객 자료 보는 중",
    run: async (c, i) => {
      const s = c.refs.find(i.ref, "customer");
      if (!s?.id) return "그 번호의 고객이 없어요. 먼저 find_customers 로 찾으세요.";
      const d = await call(c, "ask_customer", { p_id: s.id });
      if (d?.missing) return "지워졌거나 합쳐진 고객이에요.";
      const ms = rowsOf(d, "machines"), rep = blocked(d.repairs) ?? "", vis = blocked(d.visits) ?? "", money = blocked(d.money);
      return clip([
        `${customerRef(c, d.id, d.name)} ${join(d.name, d.area, d.phone, d.phone2, d.tax && `부가세 ${d.tax}`)}`,
        `가진 기계 ${d.machine_total}대\n${ms.map((m) => `- ${machineRef(c, m.id, m.model)} ${join(m.model, m.maker, m.serial && `제조번호 ${m.serial}`, m.state, m.sold_on && `판매 ${md(m.sold_on)}`, m.on && `${m.on}에 달림`)}`).join("\n")}`,
        rep || `수리 ${d.repairs?.total ?? 0}건 (최근 것부터)\n${rowsOf(d.repairs).map((r) => repairLine(c, r)).join("\n")}`,
        vis || (d.visits?.length ? `안 끝난 방문수리\n${d.visits.map((v: Json) => `- ${join(md(v.on) || "날짜 안 정함", v.status, v.category, v.text && `「${v.text}」`, v.by)}`).join("\n")}` : ""),
        money ?? `받을 돈(미수금): ${won(d.money?.balance)}${d.money?.billed_to ? ` (「${d.money.billed_to}」 님과 함께 계산)` : ""}${Number(d.money?.balance) < 0 ? " (먼저 받은 돈)" : ""}${d.money?.promises?.length ? `\n입금 약속: ${d.money.promises.map((p: Json) => `${md(p.on)} ${won(p.amount)}`).join(", ")}` : ""}`,
      ].filter(Boolean).join("\n\n"));
    },
  },
  {
    name: "find_machines",
    description: "기계 찾기. 모델명, 제조번호, 키 번호, 주인 이름, 세워 둔 곳으로 찾는다. 재고가 몇 대인지·어디 있는지도 이걸로 본다(where 재고).",
    input_schema: obj({ q: text("모델·제조번호·키 번호·고객 이름. 재고 전체를 보려면 비운다"), where: { type: "string", enum: ["모두", "재고", "중고", "새기계", "손님"], description: "재고 = 우리가 가진 새 기계와 중고, 손님 = 손님 기계" } }),
    step: (i) => (str(i.q, 20) ? `기계 「${str(i.q, 20)}」 찾는 중` : "재고 기계 보는 중"),
    run: async (c, i) => {
      const where = str(i.where, 10);
      const d = await call(c, "ask_machines", { p_q: str(i.q), p_where: where === "모두" ? "" : where });
      const rows = rowsOf(d), g = rowsOf(d, "groups");
      if (!rows.length) return "맞는 기계가 없어요. 모델명 앞부분이나 제조번호 끝자리로 다시 찾아보세요.";
      return clip([
        `기계 ${d.total}대`,
        g.length && d.total > rows.length ? `재고 모델별: ${g.map((x) => `${x.model} ${x.type === "중고기계" ? "중고" : "새 기계"} ${x.n}대`).join(", ")}` : "",
        rows.map((m) => `- ${machineRef(c, m.id, m.model)} ${join(m.model, m.kind, m.state === "재고" ? (m.type === "중고기계" ? "중고 재고" : "새 기계 재고") : m.state, m.serial && `제조번호 ${m.serial}`, m.key && `키 ${m.key}`,
          m.state === "재고" && (m.place ? `위치 ${m.place}` : "위치 안 적음"), m.owner && `손님 ${m.owner}`, m.sold_on && `판매 ${md(m.sold_on)}`, m.state === "재고" && m.entered && `입고 ${md(m.entered)}`, m.on && `${m.on}에 달림`,
          m.listing && join(m.listing.status, m.listing.year && `${m.listing.year}년식`, m.listing.hours && `${m.listing.hours}시간`, m.listing.asking && `파는 값 ${won(m.listing.asking)}`))}`).join("\n") + more(d.total, rows.length),
      ].filter(Boolean).join("\n"));
    },
  },
  {
    name: "machine_detail",
    description: "기계 한 대의 주인, 달린 작업기, 수리 이력(쓴 부품까지), 50시간 A/S, 작업현황판 상태.",
    input_schema: obj({ ref: NUM }, ["ref"]),
    step: () => "기계 자료 보는 중",
    run: async (c, i) => {
      const s = c.refs.find(i.ref, "machine");
      if (!s?.id) return "그 번호의 기계가 없어요. 먼저 find_machines 로 찾으세요.";
      const d = await call(c, "ask_machine", { p_id: s.id });
      if (d?.missing) return "지워졌거나 합쳐진 기계예요.";
      const s5 = d.service50, b = d.board;
      return clip([
        `${machineRef(c, d.id, d.model)} ${join(d.model, d.maker, d.kind, d.state, d.serial ? `제조번호 ${d.serial}` : "제조번호 모름", d.engine && `엔진 ${d.engine}`, d.key && `키 ${d.key}`, d.place && `위치 ${d.place}`, d.entered && `입고 ${md(d.entered)}`, d.sold_on && `판매 ${md(d.sold_on)}`,
          d.sale_price && `판매가 ${won(d.sale_price)}`, d.purchase_price && `매입가 ${won(d.purchase_price)}`, d.on && `${d.on}에 달림`)}`,
        d.owner ? `주인: ${customerRef(c, d.owner.id, d.owner.name)} ${d.owner.name}` : "",
        d.units?.length ? `달린 작업기: ${d.units.join(", ")}` : "",
        s5 ? `50시간 A/S: ${s5.skipped ? "안 함으로 정리" : `${md(s5.done_on)} 했음${s5.hours ? ` (${s5.hours}시간)` : ""}`}` : "",
        b && !b.denied ? `작업현황판: ${join(b.branch, b.stage, b.text && `「${b.text}」`)}` : "",
        blocked(d.repairs) ?? `수리 ${d.repairs?.total ?? 0}건 (최근 것부터)\n${rowsOf(d.repairs).map((r) => repairLine(c, { ...r, machine_id: d.id })).join("\n")}`,
      ].filter(Boolean).join("\n"));
    },
  },
  {
    name: "find_parts",
    description: "부품 재고 찾기. 부품번호나 이름, 창고 위치(예: JF1-3)로 찾아 장흥·강진 수량, 위치, 판매가, 바뀐 번호를 준다. 어느 기계에 맞는지는 모르니 그건 find_in_diagrams 로 찾는다.",
    input_schema: obj({ q: text("부품번호·이름·위치. 예: 「129150-35170」, 「오일 필터」"), low: { type: "boolean", description: "true 면 적정 재고보다 모자란 부품만" } }),
    step: (i) => (i.low === true ? "모자란 부품 보는 중" : `부품 재고 「${str(i.q, 24)}」 찾는 중`),
    run: async (c, i) => {
      const d = await call(c, "ask_parts", { p_q: str(i.q), p_low: i.low === true });
      const rows = rowsOf(d);
      if (!rows.length) return "두 창고에 맞는 부품이 없어요. 이름은 책마다 달라서(예: 필터/여과기) 다른 말로도 찾아보고, 기종을 알면 find_in_diagrams 로 번호부터 찾으세요.";
      return clip(`부품 ${d.total}가지\n${rows.map((p) => `- ${partRef(c, p.code)} ${join(p.code, p.name, stockText(p.stock), p.price ? `판매가 ${won(p.price)}` : "판매가 안 적음", p.purchase_price && `매입가 ${won(p.purchase_price)}`, p.alt && `설계변경 ${p.alt}`, p.linked, p.held && `빼놓음 ${p.held}개`)}`).join("\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "find_in_diagrams",
    description: "부품 도면(부품책)에서 부품 찾기. 기종과 부품 이름으로 정확한 부품번호·도면·창고 재고를 찾는다. 「YT5113 오일 필터 번호」 같은 질문은 이걸 먼저 쓴다. 이름은 얀마 책의 말(예: 필터(오일), 브이벨트, 베어링, 오일실)이라 안 나오면 짧게 바꿔 다시 찾는다.",
    input_schema: obj({ q: text("부품 이름이나 번호. 낱말을 띄어 쓰면 모두 든 것만"), model: text("기종. 예: YT5113, YH6115. 모르면 비운다") }, ["q"]),
    step: (i) => `도면에서 「${str(i.q, 20)}」 찾는 중${str(i.model) ? ` (${str(i.model, 12)})` : ""}`,
    run: async (c, i) => {
      const d = await call(c, "ask_diagram_parts", { p_q: str(i.q), p_model: str(i.model, 30) });
      if (d?.no_model) return `「${str(i.model, 30)}」 부품책이 전산에 없어요.${d.near?.length ? ` 비슷한 책: ${d.near.join(", ")}` : ""}`;
      const rows = rowsOf(d);
      if (!rows.length) return "도면에 그런 부품이 없어요. 이름을 더 짧게(예: 「엔진오일필터」 → 「필터」) 하거나 기종을 바꿔 다시 찾아보세요.";
      return clip(`부품번호 ${d.total}가지\n${rows.map((p) => `- ${partRef(c, p.code)} ${join(p.code, p.name, stockText(p.stock))}\n  도면: ${(p.sheets ?? []).map((s: Json) => `${c.refs.add({ kind: "diagram", label: str(s.title, 40), url: `/diagrams?d=${s.id}&p=${encodeURIComponent(p.code)}` })} ${s.model ?? ""} ${s.title}${s.no ? ` ${s.no}번` : ""}`).join(", ")}${p.sheet_count > (p.sheets?.length ?? 0) ? ` 등 ${p.sheet_count}장` : ""}`).join("\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "find_repairs",
    description: "수리 이력 찾기. 증상·부품·기종·손님 이름으로 찾고 기간과 기사로 좁힌다. 비슷한 고장을 전에 어떻게 고쳤는지도 이걸로 본다.",
    input_schema: obj({ q: text("증상·부품·기종·손님. 비우면 모두"), from: text("이날부터 YYYY-MM-DD"), to: text("이날까지 YYYY-MM-DD"), technician: text("기사 이름") }),
    step: (i) => `수리 이력${str(i.q, 20) ? ` 「${str(i.q, 20)}」` : ""} 찾는 중`,
    run: async (c, i) => {
      const d = await call(c, "ask_repairs", { p_q: str(i.q), p_from: day(i.from), p_to: day(i.to), p_by: str(i.technician, 20) });
      const rows = rowsOf(d);
      if (!rows.length) return "맞는 수리 이력이 없어요. 낱말을 줄이거나 기간을 넓혀 다시 찾아보세요.";
      return clip(`수리 ${d.total}건, 금액 합계 ${won(d.sum)}\n${rows.map((r) => repairLine(c, r)).join("\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "work_board",
    description: "작업현황판에 지금 올라 있는 일. 지점·단계마다 몇 건인지와 어떤 일인지, 기다리는 부품.",
    input_schema: obj({ branch: { type: "string", enum: ["모두", "장흥", "강진"] }, stage: { type: "string", enum: ["모두", "입고대기", "수리대기", "수리중", "수리완료", "출고대기", "보류"] }, q: text("손님·기종·기사 이름·내용") }),
    step: () => "작업현황판 보는 중",
    run: async (c, i) => {
      const pick = (v: unknown) => (str(v, 10) === "모두" ? "" : str(v, 10));
      const d = await call(c, "ask_board", { p_branch: pick(i.branch), p_stage: pick(i.stage), p_q: str(i.q) });
      const rows = rowsOf(d), counts = rowsOf(d, "counts");
      const ref = screenRef(c, "board", "작업현황판", "/dashboard/operations", "view_operations");
      return clip(`${ref} 지금 ${counts.length ? counts.map((x) => `${x.branch} ${x.stage} ${x.n}`).join(", ") : "올라 있는 일이 없어요"}\n맞는 일 ${d.total}건\n${rows.map((r) => `- ${join(`${r.branch} ${r.stage}`, r.owner, join(r.machine, r.model).replace(" · ", " "), r.text && `「${r.text}」`, r.by && `기사 ${r.by}`, r.entered && `입고 ${md(r.entered) || r.entered}`, r.waiting && `기다리는 부품: ${r.waiting}`, r.insurance && "보험", r.machine_id && machineRef(c, r.machine_id, r.model))}`).join("\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "visits",
    description: "방문수리(출장) 일정. 기간을 안 주면 아직 안 끝난 것을 모두 준다.",
    input_schema: obj({ from: text("이날부터 YYYY-MM-DD"), to: text("이날까지 YYYY-MM-DD"), technician: text("기사 이름"), q: text("손님·기종·내용·지역") }),
    step: () => "방문수리 일정 보는 중",
    run: async (c, i) => {
      const d = await call(c, "ask_onsite", { p_from: day(i.from), p_to: day(i.to), p_by: str(i.technician, 20), p_q: str(i.q) });
      const rows = rowsOf(d);
      const ref = screenRef(c, "visits", "방문수리", "/onsite-repairs", "view_onsite");
      if (!rows.length) return `${ref} 맞는 방문수리가 없어요.`;
      return clip(`${ref} 방문수리 ${d.total}건${d.undated ? ` (날짜 안 정한 것 ${d.undated}건)` : ""}\n${rows.map((v) => `- ${join(md(v.on) || "날짜 안 정함", v.status, v.category, v.branch, v.owner && `${v.owner} ${customerRef(c, v.customer_id, v.owner)}`.trim(), v.area, v.machine, v.text && `「${v.text}」`, v.by && `기사 ${v.by}`, v.no_record && "수리 기록 없음")}`).join("\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "trouble",
    description: "고장 자료 찾기: 에러코드 매뉴얼(원인·점검 순서), 기술매뉴얼에서 옮긴 정비 자료(정상값·배선 색·조임), 우리가 고친 기록. 고장·경보·압력·배선·정상값을 물으면 이걸 먼저 쓴다.",
    input_schema: obj({ q: text("증상이나 부품. 예: 「유압 압력」, 「시동 안 걸림 연료」"), code: text("화면에 뜬 에러코드 그대로. 예: 「84 04610」"), model: text("기종. 예: YH6115") }),
    step: (i) => (str(i.code) ? `에러코드 ${str(i.code, 16)} 찾는 중` : `정비 자료 「${str(i.q, 20)}」 찾는 중`),
    run: async (c, i) => {
      const code = str(i.code, 40), q = str(i.q, 200), all = `${code} ${str(i.model, 40)} ${q}`;
      // 표에 적힌 모양 그대로인 짧은 코드(E01)도 찾는다
      const plain = code.normalize("NFKC").toUpperCase().trim();
      const patterns = [...new Set([...codePatterns(code || q), ...(/^[0-9A-Z][0-9A-Z -]{1,11}$/.test(plain) && /\d/.test(plain) ? [`${plain}%`] : [])])].slice(0, 4);
      const models = modelsAsked(all), words = wordsAsked(q).length ? wordsAsked(q) : q.split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
      const codes = (all.match(/[0-9A-Z]{6}-[0-9A-Z]{5,6}/gi) ?? []).map((x) => x.toUpperCase());
      const d = await call(c, "ask_service", { p_patterns: patterns, p_words: words, p_codes: codes });
      const errors = pickErrors(rowsOf(d, "errors") as ErrorRow[], models), notes = pickNotes(rowsOf(d, "notes") as NoteRow[], words, models, [...codes, ...errors.flatMap((e) => e.part_codes ?? [])]);
      const refs = [
        ...errors.map((e: Json) => c.can("view_error_codes") && `${c.refs.add({ kind: "error", label: `에러코드 ${e.code}`, url: `/error-codes?code=${e.id}`, id: e.id })} ${e.code} (${e.series})`),
        ...notes.map((n: Json) => c.can("view_diagrams") && `${c.refs.add({ kind: "note", label: `정비 자료: ${str(n.title, 40)}`, url: `/diagrams?notes=${encodeURIComponent(n.book)}&n=${n.id}`, id: n.id })} ${n.title}${n.page_label ? ` (${n.page_label})` : ""}, 적용 기종 ${n.models.join("·")}`),
      ].filter(Boolean);
      const recs = rowsOf(d, "records").map((r) => `- ${r.machine_id ? machineRef(c, r.machine_id, r.model) : ""} ${join(md(r.on), r.model, r.code, r.symptom && `증상 「${r.symptom}」`, r.cause && `원인 「${r.cause}」`, r.action && `해결 「${r.action}」`, r.parts && `부품 「${r.parts}」`, r.fixed ? "해결됨" : "아직")}`);
      const body = serviceContext(errors, notes);
      if (!body && !recs.length) return "에러코드 매뉴얼과 정비 자료에 맞는 것이 없어요. find_book_pages 로 책에서 찾거나 find_repairs 로 전에 고친 기록을 찾아보세요.";
      return clip([body, refs.length ? `근거 번호\n${refs.join("\n")}` : "", recs.length ? `## 우리가 고친 기록\n${recs.join("\n")}` : ""].filter(Boolean).join("\n\n"));
    },
  },
  {
    name: "find_book_pages",
    description: "지식베이스 책(정비서·사용설명서·카탈로그)에서 쪽 찾기. 뜻이 아니라 글자로 찾으니 책에 나올 낱말 2~4개로 찾고, 없으면 다른 말로 두세 번 더 찾는다(예: 「엔진오일 교환」, 「윤활유 교체 주기」).",
    input_schema: obj({ q: text("책에 나올 낱말. 띄어 쓴다"), book: text("책 이름의 한 부분이나 기종. 모르면 비운다") }, ["q"]),
    step: (i) => `책에서 「${str(i.q, 24)}」 찾는 중`,
    run: async (c, i) => {
      const d = await call(c, "ask_book_pages", { p_q: str(i.q, 120), p_book: str(i.book, 60) });
      const rows = rowsOf(d);
      if (!rows.length) return `책에 그 낱말이 없어요.${d.books?.length ? ` 있는 책: ${d.books.join(" / ")}` : ""}`;
      return clip(`맞는 쪽 ${d.total}곳\n${rows.map((p) => `${bookRef(c, p.doc, p.title, p.page)} 「${p.title}」 ${p.page}쪽 (낱말 ${p.hit}/${d.words}개 맞음)\n${p.text}`).join("\n\n")}${more(d.total, rows.length)}`);
    },
  },
  {
    name: "read_book_page",
    description: "찾은 책의 한 쪽을 통째로 읽기. 앞뒤 쪽을 보려면 page 를 준다. 표나 순서를 답할 때는 꼭 이걸로 끝까지 읽는다.",
    input_schema: obj({ ref: NUM, page: { type: "integer", description: "같은 책의 다른 쪽을 볼 때만" } }, ["ref"]),
    step: () => "책 읽는 중",
    run: async (c, i) => {
      const s = c.refs.find(i.ref, "book");
      if (!s?.id) return "그 번호의 책이 없어요. 먼저 find_book_pages 로 찾으세요.";
      const page = Number.isInteger(i.page) && Number(i.page) > 0 ? Number(i.page) : s.page ?? 1;
      const d = await call(c, "ask_book_page", { p_doc: s.id, p_page: page });
      if (d?.missing) return "그런 쪽이 없어요.";
      return `${bookRef(c, d.doc, d.title, d.page)} 「${d.title}」 ${d.page}쪽 (모두 ${d.pages ?? "?"}쪽)\n${d.text || "(글자가 없는 그림 쪽이에요. 「자료」를 눌러 눈으로 보라고 하세요)"}`;
    },
  },
  {
    name: "company_calendar",
    description: "회사 달력: 교육·회사 일정, 직원 휴가, 공휴일. 날짜를 안 주면 오늘부터 2주.",
    input_schema: obj({ from: text("YYYY-MM-DD"), to: text("YYYY-MM-DD") }),
    step: () => "회사 달력 보는 중",
    run: async (c, i) => {
      const d = await call(c, "ask_calendar", { p_from: day(i.from), p_to: day(i.to) });
      const ev = rowsOf(d, "events"), lv = rowsOf(d, "leave"), span = (a: string, b: string) => (a === b ? md(a) : `${md(a)}~${md(b)}`);
      return clip(`${screenRef(c, "calendar", "회사 달력", `/calendar?d=${d.from}`)} ${span(d.from, d.to)}\n일정 ${ev.length}건\n${ev.map((e) => `- ${join(span(e.from, e.to), e.time, e.kind, e.title, e.place, e.people || "전 직원", e.branch)}`).join("\n")}\n휴가 ${lv.length}건\n${lv.map((l) => `- ${join(span(l.from, l.to), l.name, l.kind, l.status === "신청" && "아직 승인 전")}`).join("\n")}\n쉬는 날(평일): ${rowsOf(d, "holidays").map(md).join(", ") || "없음"}`);
    },
  },
  {
    name: "my_work",
    description: "물어본 사람의 할 일: 2주 안 기한, 하던 업무 순서, 내 이름으로 된 작업현황판 일과 방문수리.",
    input_schema: obj({}),
    step: () => "내 할 일 보는 중",
    run: async (c) => {
      const d = await call(c, "ask_my_work");
      const due = rowsOf(d, "due"), flows = rowsOf(d, "flows"), b = blocked(d.board) ? [] : rowsOf(d, "board"), v = blocked(d.visits) ? [] : rowsOf(d, "visits");
      if (!due.length && !flows.length && !b.length && !v.length) return `${d.name ?? "이름 없음"} 님 이름으로 잡힌 일이 없어요.`;
      return clip([
        due.length ? `다가오는 기한\n${due.map((x) => `- ${screenRef(c, "work", str(x.title, 40), str(x.url, 200) || "/")} ${join(md(x.on), x.days < 0 ? `${-x.days}일 지남` : x.days === 0 ? "오늘" : `${x.days}일 남음`, x.area, x.title)}`).join("\n")}` : "",
        flows.length ? `하던 업무 순서\n${flows.map((f) => `- ${screenRef(c, "work", str(f.title, 40), `/flow/run/${f.id}`)} ${join(f.title, `${f.done}/${f.total}`, f.on && `${md(f.on)}까지`)}`).join("\n")}` : "",
        b.length ? `작업현황판 ${screenRef(c, "board", "작업현황판", "/dashboard/operations", "view_operations")}\n${b.map((x) => `- ${join(`${x.branch} ${x.stage}`, x.owner, x.machine, x.text && `「${x.text}」`)}`).join("\n")}` : "",
        v.length ? `방문수리 ${screenRef(c, "visits", "방문수리", "/onsite-repairs", "view_onsite")}\n${v.map((x) => `- ${join(md(x.on) || "날짜 안 정함", x.status, x.owner, x.area, x.machine, x.text && `「${x.text}」`)}`).join("\n")}` : "",
      ].filter(Boolean).join("\n\n"));
    },
  },
  {
    name: "sales_totals",
    description: "기간의 매출(수리·부품 판매·기계 판매)과 매입 합계. 권한이 있는 쪽만 나온다. 두 기간을 견주려면 두 번 부른다.",
    input_schema: obj({ from: text("YYYY-MM-DD"), to: text("YYYY-MM-DD") }, ["from", "to"]),
    step: () => "매출·매입 합계 보는 중",
    run: async (c, i) => {
      const from = day(i.from), to = day(i.to);
      if (!from || !to) return "날짜를 YYYY-MM-DD 로 주세요.";
      const d = await call(c, "ask_sales", { p_from: from, p_to: to });
      if (d?.bad_range) return "기간이 거꾸로이거나 2년보다 길어요.";
      const s = d.sales, b = d.purchases, noS = blocked(s), noB = blocked(b);
      const part = (label: string, x: Json, unit: string, extra = "") => (blocked(x) ? `- ${label}: 볼 권한(${permission(x.denied)})이 없어 빠졌어요` : `- ${label} ${x.n}${unit} ${won(x.sum)}${extra}`);
      const shown = noS ? [] : [s.machines, s.repairs, s.part_sales].filter((x) => !blocked(x));
      const total = shown.reduce((a: number, x: Json) => a + (Number(x.sum) || 0), 0);
      return [
        `${md(from)}~${md(to)}`,
        noS ?? [
          `${screenRef(c, "sales", "실적 현황", "/dashboard/stats", "view_stats")} 매출 합계 ${won(total)}${shown.length < 3 ? " (빠진 것이 있음)" : ""}`,
          part("기계 판매", s.machines, "대", s.by_kind?.length ? ` (${s.by_kind.map((k: Json) => `${k.kind} ${k.n}대 ${won(k.sum)}`).join(", ")})` : ""),
          part("수리", s.repairs, "건", s.repairs?.free ? ` (무상 ${s.repairs.free}건)` : ""),
          part("부품 판매", s.part_sales, "건"),
          blocked(s.visits) ? "" : `- 끝난 방문수리 ${s.visits}건`,
        ].filter(Boolean).join("\n"),
        noB ?? `${screenRef(c, "sales", "매입 관리", "/purchases", "view_purchases")} 매입 ${b.n}건 ${won(b.sum)} (반품은 뺌)${b.by_vendor?.length ? `\n${b.by_vendor.map((v: Json) => `- ${v.vendor} ${v.n}건 ${won(v.sum)}`).join("\n")}` : ""}`,
      ].join("\n\n");
    },
  },
  {
    name: "receivables",
    description: "미수금(받을 돈) 모두 얼마인지, 많은 손님 순서, 밀린 입금 약속과 다가오는 약속. 한 사람 것은 customer_detail 로 본다.",
    input_schema: obj({}),
    step: () => "미수금 보는 중",
    run: async (c) => {
      const d = await call(c, "ask_receivables");
      return clip(`${screenRef(c, "receivables", "미수금 관리", "/receivables", "view_receivables")} 받을 돈 모두 ${won(d.total)}, ${d.people}명\n많은 순서\n${rowsOf(d).map((r) => `- ${customerRef(c, r.id, r.name)} ${r.name} ${won(r.left)}`).join("\n")}\n입금 약속\n${rowsOf(d, "promises").map((p) => `- ${customerRef(c, p.id, p.name)} ${join(md(p.on), p.late ? "지남" : "예정", p.name, won(p.amount))}`).join("\n") || "없음"}`);
    },
  },
  {
    name: "how_to",
    description: "전산 쓰는 법 찾기: 어디서 하는지, 순서, 저장하면 저절로 되는 일, 필요한 권한, 안 될 때 이유. 화면·버튼·저장·권한을 물으면 꼭 이걸 먼저 쓴다. 찾은 시작 버튼 번호를 답에 붙이면 직원이 눌러 바로 연다.",
    input_schema: obj({ q: text("하려는 일이나 화면 이름. 예: 「입금 넣기」, 「판매 취소」, 「수리 이력 추가 저장이 안 됨」") }, ["q"]),
    step: (i) => `쓰는 법 「${str(i.q, 24)}」 찾는 중`,
    run: async (c, i) => howTo(c, str(i.q, 200)),
  },
];

function bookRef(c: AskCtx, id: string, title: string, page: number) {
  return c.refs.add({ kind: "book", label: `${title} ${page}쪽`, url: `/knowledge?d=${id}&p=${page}`, id, title, page });
}

/** 업무 길잡이 일감(순서·시작 단추)과 사용 설명서 대목 */
export function howTo(c: Pick<AskCtx, "can" | "refs">, q: string): string {
  if (!q) return "무엇을 찾을지 적어 주세요.";
  const ok = (need?: string[]) => !need?.length || need.some(c.can);
  const guides = searchGuides(q, 3, 4).map((g) => {
    const starts = (g.starts ?? []).filter((s) => ok(s.need)).slice(0, 2).map((s) => `${c.refs.add({ kind: "start", label: s.label, url: s.to })} ${s.label}`);
    return [
      `### ${c.refs.add({ kind: "guide", label: `순서 보기: ${g.title}`, url: `/guide?g=${g.id}`, id: g.id })} 「${g.title}」${ok(g.need) ? "" : ` (이 사람은 권한이 없음: ${g.need.map(permission).join(" 또는 ")})`}`,
      g.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"),
      `저절로 되는 일: ${g.auto.join(" / ")}`,
      g.careful && `주의: ${g.careful}`, g.undo && `잘못 넣었으면: ${g.undo}`,
      starts.length && `시작 단추: ${starts.join(", ")}`,
    ].filter(Boolean).join("\n");
  });
  const nq = norm(q);
  const flows = FLOWS.filter((f) => ok(f.need) && (norm(f.title).includes(nq) || nq.includes(norm(f.title)))).slice(0, 2).map((f) => `- ${c.refs.add({ kind: "start", label: `${f.title} 순서대로 하기`, url: `/flow/${f.key}` })} 「${f.title}」: ${f.hint}`);
  const manual = searchManual(APP_GUIDE, q).map((p) => `- (${p.head}) ${p.text}`);
  const out = [guides.length ? `## 일감별 순서\n${guides.join("\n\n")}` : "", flows.length ? `## 순서대로 하기\n${flows.join("\n")}` : "", manual.length ? `## 사용 설명서\n${manual.join("\n")}` : ""].filter(Boolean).join("\n\n");
  return out ? clip(out) : "설명서에 맞는 대목이 없어요. 화면 이름이나 버튼 이름으로 다시 찾아보세요.";
}

export const askToolDefs = () => ASK_TOOLS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
export const stepLabel = (name: string, input: unknown): string => {
  try { return ASK_TOOLS.find((t) => t.name === name)?.step((input ?? {}) as Input) ?? "찾는 중"; } catch { return "찾는 중"; }
};

/** 도구 하나를 돌린다. 실패해도 던지지 않고 AI가 읽을 말로 돌려준다 */
export async function runAskTool(c: AskCtx, name: string, input: unknown): Promise<{ text: string; failed?: boolean }> {
  const tool = ASK_TOOLS.find((t) => t.name === name);
  if (!tool) return { text: "그런 도구는 없어요.", failed: true };
  try {
    return { text: await tool.run(c, input && typeof input === "object" && !Array.isArray(input) ? input as Input : {}) };
  } catch (e) {
    if (!(e instanceof ToolError)) console.error(`[ask] ${name}`, e);
    return { text: e instanceof ToolError ? e.message : "지금 이 자료를 읽지 못했어요.", failed: true };
  }
}

