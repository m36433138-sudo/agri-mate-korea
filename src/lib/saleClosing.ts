/** 기계 판매 마무리 (0154): 화면·인쇄가 같이 쓰는 글과 규칙 (순수 함수). 기한과 근거 숫자는 DB의 machine_filing_rules 에서 온다. */
import { dayDiff } from "@/lib/companyCalendar";
import { dayText, esc, paperHtml, rows, sealLine, signBox, type PaperCompany } from "@/lib/paperHtml";

export type FilingKind = "신품 판매" | "중고 매입" | "중고 판매";
export type FilingStatus = "할 일" | "신고함" | "본사가 신고" | "대상 아님";
export type FilingWho = "모름" | "우리" | "본사" | "안 함";
export type Person = { id: string; name: string; phone: string | null; address: string | null };
export type Filing = {
  id: string; machine_id: string; history_id: string | null; kind: FilingKind; event_on: string; due_on: string; status: FilingStatus;
  filed_on: string | null; receipt_no: string | null; reason: string | null; done_by_name: string | null; done_at: string | null;
  who: FilingWho; law: string; source_url: string | null; days: number; gone: boolean; returned: boolean | null; price: number | null; person: Person | null;
  machine: { model: string; maker: string | null; class: string | null; type: string; serial: string | null; engine: string | null; built_on: string | null };
};
export type FilingRule = { kind: FilingKind; days: number; who: FilingWho; law: string; source_url: string | null; checked_on: string | null; updated_by_name: string | null };
export type Fuel = { machine_id: string; model: string; status: "pending" | "done" | "na"; sold: boolean; owner: string | null };
export type Hint = { on: string; text: string };
export type SaleClosing = {
  id: string; machine_id: string; sold_on: string; price: number | null; returned: boolean;
  machine: { model: string; maker: string | null; class: string | null; type: string; key: string | null; serial: string | null; engine: string | null };
  buyer: Person | null; units: { model: string; serial: string | null }[]; hints: { repairs: Hint[]; returns: Hint[] }; filings: Filing[]; fuel: Fuel[];
  closing: null | {
    flaws: string | null; flaws_none: boolean; flaws_by_name: string | null; flaws_at: string | null; delivered_on: string | null; receiver_name: string | null; receiver_rel: string | null;
    place: string | null; items: string | null; paper_place: string | null; handover_by_name: string | null; handover_at: string | null;
  };
  run: { id: string; status: string } | null;
};
export const RELATIONS = ["본인", "배우자", "가족", "직원", "대리인"] as const;
/** 신품 신고는 이날부터 만들거나 들여온 기계만 (legal.md 2-2). 중고에도 같은 날짜인지는 확인 전이라 신품에만 쓴다 */
export const NEW_FILING_FROM = "2022-06-15";

const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
/** 「5일 남았어요」 */
export function leftText(due: string, today: string): { text: string; tone: "late" | "soon" | "ok" } {
  const n = dayDiff(today, due);
  if (n < 0) return { text: `${md(due)}까지였어요 (${-n}일 지남)`, tone: "late" };
  if (n === 0) return { text: "오늘까지예요", tone: "late" };
  return { text: `${md(due)}까지 · ${n}일 남았어요`, tone: n <= 3 ? "soon" : "ok" };
}
export const WHO_TEXT: Record<FilingWho, string> = { 모름: "아직 안 정했어요", 우리: "우리가 신고해요", 본사: "본사가 신고해요", "안 함": "우리는 대상이 아니에요" };
export const filingDoneText = (f: Filing) =>
  f.status === "신고함" ? `${md(f.filed_on!)}에 신고했어요${f.receipt_no ? ` · 접수번호 ${f.receipt_no}` : ""}` : f.status === "본사가 신고" ? "본사가 신고해요" : f.status === "대상 아님" ? `대상 아님 · ${f.reason ?? ""}` : "";

/** 신고 화면에 옮겨 적을 값 (이름표, 값). 모르는 것은 null */
export function filingValues(f: Filing): [string, string | null][] {
  const m = f.machine, buy = f.kind === "중고 매입";
  return [
    ["기종", m.class === "농업용트랙터" ? "트랙터" : m.class], ["제조사", m.maker], ["모델명", m.model], ["제조번호", m.serial], ["엔진번호", m.engine], ["만든 날", m.built_on],
    [buy ? "산 날" : "판 날", f.event_on], ["금액", f.price ? `${f.price.toLocaleString("ko-KR")}원` : null],
    [buy ? "판 사람" : "산 사람", f.person?.name ?? null], ["전화", f.person?.phone || null], ["주소", f.person?.address || null],
  ];
}
export const filingSheet = (f: Filing) => [`농업기계 신고 (${f.kind})`, ...filingValues(f).map(([k, v]) => `${k}: ${v ?? "(확인)"}`)].join("\n");
/** 신품인데 신고 대상이 되기 전에 만든 기계인가 */
export const beforeNewFiling = (f: Filing, builtOn: string | null) => f.kind === "신품 판매" && !!builtOn && builtOn < NEW_FILING_FROM;

/** 「알릴 흠」 칸에 미리 채울 글 */
export const flawDraft = (h: SaleClosing["hints"]) =>
  [...h.returns.map((x) => `${md(x.on)}에 돌아왔던 기계예요. 이유: ${x.text}`), ...h.repairs.map((x) => `${md(x.on)} 수리: ${x.text}`)].join("\n");
/** 인수증에 적을 「같이 넘긴 것」 */
export const itemsDraft = (s: SaleClosing) => [s.machine.key ? `키 (${s.machine.key})` : "키", ...s.units.map((u) => `${u.model}${u.serial ? ` (${u.serial})` : ""}`)].join(", ");

export type Handover = { delivered_on: string; receiver_name: string; receiver_rel: string; place: string; items: string; paper_place: string };
export function handoverProblems(v: Handover, today: string): string[] {
  return [!v.delivered_on || v.delivered_on > today ? "넘겨준 날을 오늘까지로 적어 주세요" : "", !v.receiver_name.trim() ? "받은 분 이름을 적어 주세요" : "", !v.receiver_rel ? "받은 분이 누구인지 골라 주세요" : ""].filter(Boolean);
}

/** 인수증 (A4 한 장). 서명은 종이에 받는다. 서명 문서 틀(docs)이 생기면 이 본문을 그대로 넘기면 된다 */
export function handoverHtml(s: SaleClosing, v: Handover, company: PaperCompany) {
  const c = s.closing, told = c?.flaws ?? (c?.flaws_none ? "알릴 고장·흠집이 없다고 설명 들음" : "");
  return paperHtml({
    title: "인수증", company, draft: true,
    body: rows([["모델", [s.machine.maker, s.machine.model].filter(Boolean).join(" ")], ["제조번호", s.machine.serial], ["판매일", dayText(s.sold_on)], ["넘겨받은 날", v.delivered_on ? dayText(v.delivered_on) : ""], ["넘겨받은 곳", v.place], ["같이 받은 것", v.items]])
      + `<h2>넘겨받기 전에 들은 것</h2><table class="kv"><tr><th>고장·흠집, 고친 것</th><td style="min-height:60px;height:60px;white-space:pre-wrap">${esc(told)}</td></tr><tr><th>사용·안전 설명</th><td>□ 시동과 정지 &nbsp; □ 비상 정지 &nbsp; □ 덮개·회전부 주의 &nbsp; □ 도로 주행 &nbsp; □ 정비 주기</td></tr></table>`
      + `<p>위 기계와 같이 받은 것을 확인하고 넘겨받았습니다.</p><div class="day">${v.delivered_on ? dayText(v.delivered_on) : "&emsp;&emsp;년&emsp;&emsp;월&emsp;&emsp;일"}</div>`
      + signBox(`받은 분 (${v.receiver_rel || "관계"})`, v.receiver_name) + sealLine(company, "넘겨준 곳"),
  });
}
/** 마무리 다섯 가지 가운데 이 표로 알 수 있는 것 */
export function closingLeft(s: SaleClosing): string[] {
  return [!s.closing?.flaws_at && "알릴 흠", !s.closing?.handover_at && "인수증", s.filings.some((f) => f.status === "할 일") && "농기계 신고", s.fuel.some((f) => f.status === "pending") && "면세유 카드"].filter(Boolean) as string[];
}
