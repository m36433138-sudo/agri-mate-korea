import { daysTo } from "@/lib/due";

/** 문서함·서명 문서·교육 기록·개인정보 정리의 규칙 (0151~0153). 막는 일은 서버가 하고, 여기서는 보여 줄 말을 정한다 */
export type DocKind = {
  key: string; category: string; title: string; hint: string; who: "office" | "staff" | "pay"; has_expiry: boolean; notify_days: number;
  keep_years: number | null; keep_from: string; keep_basis: string; source_url: string | null; checked: string; first_fill: boolean;
};
export type CompanyDoc = {
  id: string; rev: number; kind: string; title: string; company_id: string | null; branch: string | null; party: string | null; issued_on: string | null; valid_until: string | null; no_expiry: boolean;
  notify_days: number; notify: string[] | null; note: string | null; secret: boolean; pay: boolean; employee_id: string | null; vehicle_id: string | null; legal_hold: boolean; hold_reason: string | null;
  closed_on: string | null; close_reason: string | null; replaces: string | null; created_at: string; created_by_name: string | null;
  category: string; kind_title: string; has_expiry: boolean; keep_until: string | null; keep_reason: string | null; keep_basis: string; keep_checked: string; level: "manage" | "view" | "self";
  employee_name: string | null; vehicle_name: string | null; next_id: string | null; file_count: number; mine_fresh: boolean;
};
export type DocFile = { id: string; path: string; name: string; mime: string; size?: number | null; fresh?: boolean };
export type NewFile = { path: string; name: string; mime: string; size: number };
export type DocsHome = {
  today: string; admin: boolean; pay: boolean; can_manage: boolean; kinds: DocKind[]; rows: CompanyDoc[]; people: { id: string; name: string; admin: boolean }[];
  employees: { id: string; name: string; active: boolean; branch: string | null }[]; vehicles: { id: string; name: string }[];
};

export type Tone = "red" | "amber" | "green" | "gray";
type Dated = Pick<CompanyDoc, "closed_on" | "valid_until" | "no_expiry" | "has_expiry" | "notify_days">;
/** 서류 하나의 형편: 지남 · 곧 끝남 · 날짜 없음 · 쓰는 중 · 끝난 서류 */
export function docState(d: Dated, today: string): { key: "late" | "soon" | "nodate" | "ok" | "closed"; label: string; tone: Tone } {
  if (d.closed_on) return { key: "closed", label: "끝난 서류", tone: "gray" };
  if (!d.valid_until) return d.has_expiry && !d.no_expiry ? { key: "nodate", label: "끝나는 날 없음", tone: "amber" } : { key: "ok", label: "기한 없음", tone: "gray" };
  const n = daysTo(today, d.valid_until);
  if (n < 0) return { key: "late", label: `${-n}일 지남`, tone: "red" };
  if (n <= Math.max(d.notify_days, 7)) return { key: "soon", label: n === 0 ? "오늘 끝남" : `${n}일 남음`, tone: "amber" };
  return { key: "ok", label: `${ymd(d.valid_until)}까지`, tone: "green" };
}
export const ymd = (d: string | null | undefined) => (d ? d.slice(0, 10).replace(/-/g, ".") : "");
/** 시각 → 한국 날짜 */
export const kstYmd = (at: string | null | undefined) => (at ? ymd(new Date(new Date(at).getTime() + 9 * 3600e3).toISOString()) : "");
export const koDay = (d: string) => { const [y, m, n] = d.slice(0, 10).split("-").map(Number); return `${y}년 ${m}월 ${n}일`; };
/** 서명한 시각 (한국) */
export const koTime = (at: string) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));

export const DOC_GROUPS = [
  { key: "late", label: "끝나는 날이 지났어요" }, { key: "soon", label: "곧 끝나요" }, { key: "nodate", label: "끝나는 날을 적어 주세요" }, { key: "ok", label: "쓰는 중" }, { key: "closed", label: "끝난 서류" },
] as const;
export function docGroups(rows: CompanyDoc[], today: string) {
  return DOC_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => docState(r, today).key === g.key) })).filter((g) => g.rows.length);
}
export function findDocs(rows: CompanyDoc[], q: string, category: string): CompanyDoc[] {
  const words = q.trim().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (category === "" || r.category === category) && words.every((w) => [r.title, r.kind_title, r.party, r.employee_name, r.vehicle_name, r.branch, r.note].some((v) => (v ?? "").toLowerCase().includes(w.toLowerCase()))));
}
/** 처음 채울 것: 회사라면 하나씩은 있을 서류 가운데 아직 없는 것 */
export const firstFill = (kinds: DocKind[], rows: Pick<CompanyDoc, "kind" | "closed_on">[]): { left: DocKind[]; total: number } => {
  const need = kinds.filter((k) => k.first_fill && k.who === "office"), have = new Set(rows.filter((r) => !r.closed_on).map((r) => r.kind));
  return { left: need.filter((k) => !have.has(k.key)), total: need.length };
};
export const keepLine = (k: Pick<DocKind, "keep_years" | "keep_basis" | "checked">): string =>
  [k.keep_years ? `${k.keep_basis || `${k.keep_years}년`} 보관` : k.keep_basis || "보관 기간을 아직 안 정했어요", k.checked].filter(Boolean).join(" · ");

/** 주민등록번호처럼 보이는 13자리. 서버도 막지만 누르기 전에 알려 준다 */
export const hasResident = (...texts: (string | null | undefined)[]): boolean => texts.some((t) => /(?<!\d)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[\s-]*[1-8]\d{6}(?!\d)/.test(t ?? ""));

export type DocForm = {
  kind: string; title: string; company_id: string; branch: string; party: string; issued_on: string; valid_until: string; no_expiry: boolean; notify_days: number; notify: string[]; note: string;
  secret: boolean; employee_id: string; vehicle_id: string; legal_hold: boolean; hold_reason: string;
};
export const emptyDoc = (): DocForm => ({ kind: "", title: "", company_id: "", branch: "", party: "", issued_on: "", valid_until: "", no_expiry: false, notify_days: 30, notify: [], note: "", secret: false, employee_id: "", vehicle_id: "", legal_hold: false, hold_reason: "" });
export const docToForm = (d: CompanyDoc): DocForm => ({
  kind: d.kind, title: d.title, company_id: d.company_id ?? "", branch: d.branch ?? "", party: d.party ?? "", issued_on: d.issued_on ?? "", valid_until: d.valid_until ?? "", no_expiry: d.no_expiry, notify_days: d.notify_days, notify: d.notify ?? [],
  note: d.note ?? "", secret: d.secret, employee_id: d.employee_id ?? "", vehicle_id: d.vehicle_id ?? "", legal_hold: d.legal_hold, hold_reason: d.hold_reason ?? "",
});
/** 넣는 순서 네 걸음마다 아직 안 한 것 */
export function docStepProblems(step: number, f: DocForm, k: DocKind | undefined, files: number, safe: boolean): string[] {
  if (step === 0) return [...(files === 0 ? ["사진이나 PDF를 넣어 주세요"] : []), ...(files > 0 && !safe ? ["주민등록번호 뒷자리가 안 보이는지 확인해 주세요"] : [])];
  if (step === 1) return [...(!k ? ["어떤 서류인지 골라 주세요"] : []), ...(k && k.who !== "office" && !f.employee_id ? ["누구 서류인지 골라 주세요"] : []), ...(!f.title.trim() ? ["제목을 적어 주세요"] : []), ...(hasResident(f.title, f.party) ? ["주민등록번호는 적지 마세요"] : [])];
  if (step === 2) return [...(k?.has_expiry && !f.valid_until && !f.no_expiry ? ["끝나는 날을 고르거나 「끝나는 날이 없어요」를 눌러 주세요"] : []), ...(f.valid_until && f.issued_on && f.valid_until < f.issued_on ? ["끝나는 날이 시작한 날보다 빨라요"] : [])];
  return [...(f.legal_hold && f.hold_reason.trim().length < 2 ? ["왜 지우지 않는지 적어 주세요"] : []), ...(hasResident(f.note) ? ["주민등록번호는 적지 마세요"] : [])];
}
/** 누가 볼 수 있는지 한 줄 */
export const whoSees = (k: Pick<DocKind, "who"> | undefined, secret: boolean): string =>
  k?.who === "pay" ? "급여를 볼 수 있는 사람과 본인만 봐요" : k?.who === "staff" ? "관리자와 본인만 봐요" : secret ? "관리자만 봐요" : "문서함 권한이 있는 사람이 봐요";
export const NOTIFY_DAYS = [{ v: 90, l: "석 달 전" }, { v: 60, l: "두 달 전" }, { v: 30, l: "한 달 전" }, { v: 14, l: "2주 전" }, { v: 7, l: "일주일 전" }];

// ───────── 서명 문서
export type TplField = { key: string; label: string; type: "text" | "date" | "money" | "long" | "choice"; required?: boolean; hint?: string; options?: string[] };
export type DocTemplate = {
  id: string; key: string; version: number; title: string; hint: string; who: "customer" | "sale" | "staff"; body: string; fields: TplField[]; paper_only: boolean; law: string | null; source_url: string | null;
  reviewer: string; reviewed_by: string | null; reviewed_on: string | null; is_active: boolean; ok: boolean; keep_basis: string | null;
};
export type SignedRow = {
  id: string; doc_no: string | null; template: string; title: string; party_name: string; customer_id: string | null; employee_id: string | null; status: "작성 중" | "서명함" | "무효"; practice: boolean; signed_how: string | null;
  signed_at: string | null; signer_name: string | null; signer_relation: string | null; created_at: string; created_by_name: string | null; void_reason: string | null;
};
export type SignedDoc = {
  id: string; rev: number; template_key: string; title: string; doc_no: string | null; company_id: string; company: { name: string; ceo: string | null; number: string | null; phone: string | null; address: string | null };
  customer_id: string | null; employee_id: string | null; party_name: string; subject_type: string | null; subject_id: string | null; branch: string | null; data: Record<string, string>; body: string; practice: boolean; status: SignedRow["status"];
  signed_how: string | null; signer_name: string | null; signer_relation: string | null; signature: string | null; signed_at: string | null; signed_by_name: string | null; void_reason: string | null; voided_at: string | null; content_hash: string | null;
  level: "manage" | "view" | "self"; fields: TplField[]; who: DocTemplate["who"]; paper_only: boolean; law: string | null; reviewer: string; version: number; hash_ok: boolean | null; keep_until: string | null; keep_basis: string | null; next_id: string | null; files: DocFile[]; replaces: string | null;
};
export const RELATIONS = ["본인", "배우자", "가족", "직원", "대리인"] as const;
export type BodyLine = { kind: "head" | "item" | "must" | "text"; text: string };
/** 틀의 글: 「## 제목」 「- 줄」 「! 꼭 읽을 줄」 */
export const bodyLines = (body: string): BodyLine[] => body.split("\n").filter((l) => l.trim()).map((l) => {
  const m = /^(##|-|!) (.*)$/.exec(l);
  return m ? { kind: m[1] === "##" ? "head" as const : m[1] === "-" ? "item" as const : "must" as const, text: m[2] } : { kind: "text" as const, text: l };
});
export const mustCount = (body: string) => body.split("\n").filter((l) => l.startsWith("! ")).length;
export const missingFields = (fields: TplField[], data: Record<string, string>) => fields.filter((f) => f.required && !(data[f.key] ?? "").trim()).map((f) => f.label);
/** 기계에서 열었을 때 채워 둘 칸 */
export function prefill(fields: TplField[], v: { machine?: string; serial?: string; today: string }): Record<string, string> {
  const out: Record<string, string> = {}, has = (k: string) => fields.some((f) => f.key === k);
  for (const k of ["기계", "맡은 물건", "넘긴 물건"]) if (v.machine && has(k)) out[k] = v.machine;
  if (v.serial && !v.serial.startsWith("미확인") && has("제조번호")) out["제조번호"] = v.serial;
  for (const k of ["맡은 날", "넘긴 날"]) if (has(k)) out[k] = v.today;
  return out;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const PAGE = `@page{size:A4;margin:16mm 15mm}*{box-sizing:border-box}body{margin:0;font:11pt/1.65 "Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;word-break:keep-all}
h1{font-size:20pt;text-align:center;letter-spacing:.2em;margin:4mm 0 8mm}h2{font-size:12pt;margin:6mm 0 1.5mm;border-bottom:1px solid #999;padding-bottom:1mm}p{margin:1mm 0}.i{padding-left:4mm;text-indent:-3mm}.m{padding:1.5mm 3mm;border:1px solid #bbb;margin:1.5mm 0}
.no{display:flex;justify-content:space-between;font-size:9pt;color:#555}.s{display:grid;grid-template-columns:1fr 1fr;gap:8mm;margin-top:10mm;page-break-inside:avoid}.s b{display:block;border-bottom:1px solid #333;margin-bottom:2mm}.sign{height:24mm;display:flex;align-items:center}.sign img{max-height:22mm;max-width:60mm}.ceo{position:relative}.ceo img{height:18mm;vertical-align:middle;margin-left:2mm}
.f{margin-top:8mm;font-size:8pt;color:#666;border-top:1px solid #ccc;padding-top:2mm}.w{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font-size:90pt;font-weight:800;color:#000;opacity:.07;transform:rotate(-28deg);pointer-events:none}.v{border:2px solid #b00;color:#b00;padding:2mm 3mm;font-weight:700;margin-bottom:4mm}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:2mm 2.5mm;font-size:10pt;text-align:left}td img{height:11mm}`;
const page = (title: string, body: string) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PAGE}</style></head><body>${body}</body></html>`;
/** 서명 문서 인쇄. 전문가가 보기 전의 글은 「연습용」 이 찍힌다. 서명 전이면 서명 자리를 비워 둔다 */
export function signedHtml(d: SignedDoc, stampUrl?: string | null): string {
  const line = (l: BodyLine) => l.kind === "head" ? `<h2>${esc(l.text)}</h2>` : l.kind === "item" ? `<p class="i">· ${esc(l.text)}</p>` : l.kind === "must" ? `<p class="m">${d.signed_how === "화면" ? "☑" : "□"} ${esc(l.text)}</p>` : `<p>${esc(l.text)}</p>`;
  const rel = d.signer_relation && d.signer_relation !== "본인" ? ` (${esc(d.party_name)} 님의 ${esc(d.signer_relation)})` : "";
  const sign = d.signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(d.signature) ? `<img src="${d.signature}" alt="">` : d.signed_how === "종이" ? "종이에 서명함 (사진 보관)" : "";
  const stamp = stampUrl && /^(data:image\/|https:\/\/|\/)/.test(stampUrl) ? `<img src="${esc(stampUrl)}" alt="">` : "";
  return page(d.title, `${d.practice ? '<div class="w">연습용</div>' : ""}<div class="no"><span>${d.doc_no ? `문서번호 ${esc(d.doc_no)}` : "서명 전"}</span><span>${d.practice ? `${esc(d.reviewer)} 확인 전의 연습용 문서예요` : ""}</span></div>
${d.status === "무효" ? `<div class="v">무효 · ${esc(d.void_reason)}</div>` : ""}<h1>${esc(d.title)}</h1>${bodyLines(d.body).map(line).join("")}
<p style="text-align:center;margin-top:8mm">${d.signed_at ? esc(koDay(new Date(new Date(d.signed_at).getTime() + 9 * 3600e3).toISOString())) : "&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;년&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;월&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;일"}</p>
<div class="s"><div><b>${esc(d.company.name)}</b><p>${[d.company.number && `사업자번호 ${d.company.number}`, d.company.address, d.company.phone].filter(Boolean).map(esc).join("<br>")}</p><p class="ceo">대표 ${esc(d.company.ceo)} (인)${stamp}</p></div>
<div><b>${esc(d.signer_name ?? d.party_name)}${rel}</b><div class="sign">${sign || "서명"}</div></div></div>
${d.signed_at ? `<div class="f">${esc(koTime(d.signed_at))} ${esc(d.signed_how)}에 서명 · 받은 사람 ${esc(d.signed_by_name)}${d.content_hash ? ` · 확인값 ${esc(d.content_hash.slice(0, 16))}` : ""}</div>` : ""}`);
}

// ───────── 교육 기록
export const LESSON_KINDS = ["정기 안전교육", "채용 때", "작업 바뀔 때", "특별교육", "관리감독자", "작업 전 회의", "성희롱 예방", "장애인 인식개선", "개인정보", "퇴직연금", "기타"] as const;
export type SafetyTarget = { key: string; kind: string; title: string; minutes: number | null; per: "half" | "year" | "once"; who: "office" | "field" | "all"; basis: string; source_url: string | null; checked: string; confirmed_by: string | null; confirmed_on: string | null; is_active: boolean };
export type SafetyPerson = { id: string; name: string; team: string | null; branch: string | null; done: { kind: string; held_on: string; minutes: number }[] };
export type SafetyRow = { id: string; rev: number; kind: string; held_on: string; minutes: number; branch: string | null; topic: string; closed_at: string | null; people: number; signed: number };
export type SafetyHome = { today: string; year: number; can: boolean; admin: boolean; targets: SafetyTarget[]; people: SafetyPerson[]; rows: SafetyRow[] };
export type SafetySession = SafetyRow & { points: string | null; teacher: string | null; created_by_name: string | null; closed_by_name?: string | null; people: { id: string; name: string; signature: string | null; signed_at: string | null; how: string | null }[] };
const isOffice = (team: string | null) => team === "사무팀";
/** 사무팀은 사무 기준, 나머지는 현장 기준 */
export const targetFor = (p: Pick<SafetyPerson, "team">, t: Pick<SafetyTarget, "who">) => t.who === "all" || (t.who === "office") === isOffice(p.team);
export const minutesText = (m: number) => (m < 60 ? `${m}분` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m / 60}시간`);
export type SafetyLine = { target: SafetyTarget; done: number; state: "있음" | "모자람" | "없음" };
/** 올해(정기 교육은 반년마다) 한 시간. 「있음」은 기록이 있다는 뜻이고 법에 맞다는 뜻이 아니다 */
export function safetyLines(p: SafetyPerson, targets: SafetyTarget[], half: 1 | 2): SafetyLine[] {
  return targets.filter((t) => t.is_active && targetFor(p, t)).map((t) => {
    const done = p.done.filter((d) => d.kind === t.kind && (t.per !== "half" || (Number(d.held_on.slice(5, 7)) <= 6 ? 1 : 2) === half)).reduce((n, d) => n + d.minutes, 0);
    return { target: t, done, state: done === 0 ? "없음" : t.minutes && done < t.minutes ? "모자람" : "있음" };
  });
}
export const halfOf = (d: string): 1 | 2 => (Number(d.slice(5, 7)) <= 6 ? 1 : 2);
export function safetyHtml(s: SafetySession, company: string): string {
  return page(s.topic, `<h1>교육 기록</h1><table><tr><th style="width:26mm">교육</th><td>${esc(s.kind)}</td><th style="width:26mm">날짜</th><td>${esc(koDay(s.held_on))}</td></tr><tr><th>시간</th><td>${esc(minutesText(s.minutes))}</td><th>가르친 사람</th><td>${esc(s.teacher)}</td></tr><tr><th>배운 것</th><td colspan="3">${esc(s.topic)}</td></tr>${s.points ? `<tr><th>내용</th><td colspan="3">${esc(s.points).replace(/\n/g, "<br>")}</td></tr>` : ""}</table>
<h2>교육받은 사람 ${s.people.length}명</h2><table><tr><th style="width:14mm">번호</th><th>이름</th><th>서명</th><th>서명한 때</th></tr>${s.people.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.signature && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.signature) ? `<img src="${p.signature}" alt="">` : ""}</td><td>${p.signed_at ? esc(koTime(p.signed_at)) : ""}</td></tr>`).join("")}</table><p style="text-align:center;margin-top:10mm">${esc(company)}</p>`);
}

// ───────── 입사·퇴사
export type HrTask = { id: string; step: string; key: string; title: string; hint: string; due_on: string | null; basis: string; source_url: string | null; checked: string; required: boolean; status: "할 일" | "끝" | "해당 없음"; done_on: string | null; note: string | null; done_by_name: string | null; done: boolean; auto: boolean | null; more: unknown };
export type HrMove = { id: string; kind: "in" | "out"; employee_id: string; on_date: string; last_day: string | null; reason_kind: string | null; reason: string | null; status: string; name: string; branch: string | null; active: boolean; today: string; run_id: string | null; keep_until: string | null; tasks: HrTask[] };
export type HrPerson = { id: string; name: string; branch: string | null; team: string | null; active: boolean; join_date: string | null; resigned_on: string | null; account: boolean; missing: string[]; has: Record<string, boolean>; waiting: { id: string; title: string }[]; docs: number };
export type HrPapers = { people: HrPerson[]; moves: { id: string; kind: "in" | "out"; name: string; employee_id: string; on_date: string; left: number; total: number }[] };
export const PAPERS = [{ key: "labor", label: "근로계약서" }, { key: "consent_staff", label: "개인정보 동의" }, { key: "consent_finger", label: "지문 동의" }, { key: "consent_location", label: "위치 동의" }, { key: "secrecy", label: "회사 정보 지키기" }] as const;
export const LEAVE_REASONS = ["스스로 그만둠", "계약 기간 끝남", "정년", "회사 사정", "그 밖"];

// ───────── 개인정보 정리
export type PrivacyItem = { key: string; title: string; what: string; place: string; purpose: string; action: "pick" | "show" | "auto"; keep_days: number | null; min_days: number | null; keep_note: string; source_url: string | null; checked: string; decided_by: string | null; decided_on: string | null; url: string | null; n: number; from: string | null; past: number | null };
export type PrivacyRow = { id: string; label: string; sub: string; at: string | null; n: number; ok: boolean };
export type PrivacyProcessor = { id: string; name: string; work: string; data: string; place: string; keep_note: string; contract: boolean | null; checked_on: string | null; checked_by_name: string | null; note: string | null };
export type PrivacyHome = { today: string; items: PrivacyItem[]; runs: { id: number; title: string; removed: number; reason: string; detail: string | null; by: string | null; at: string }[]; processors: PrivacyProcessor[]; no_consent: { finger: number; location: number } };
export const daysText = (n: number) => (n % 365 === 0 ? `${n / 365}년` : `${n}일`);
/** 지우기 단추를 누르기 전에 아직 안 한 것 */
export const purgeProblems = (picked: number, typed: string, reason: string): string[] => [
  ...(picked === 0 ? ["지울 것을 골라 주세요"] : []), ...(picked > 500 ? ["한 번에 500개까지만 지울 수 있어요"] : []), ...(picked > 0 && Number(typed) !== picked ? [`지울 개수 ${picked}을 똑같이 적어 주세요`] : []), ...(reason.trim().length < 2 ? ["왜 지우는지 적어 주세요"] : []),
];
