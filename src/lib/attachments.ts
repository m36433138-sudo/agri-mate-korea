/**
 * 이앙기 작업기: 약제살포기(PS6D·PS8D)와 묘매트살포기(TS6DH·TS8DH)는 기계가 아니라
 * 같은 조수의 이앙기(6조 YR6D, 8조 YR8D)에 다는 작업기예요.
 * 26년 신형: 묘매트살포기(상자처리제) TS06 → YR06, TS08 → YR08 전용(옛 YR6D·YR8D에는 안 맞음), 약제살포기 PS01 → YR06·YR08 공용.
 * TS06·TS08 명판에는 「승용이앙기용약제살포기」로 적혀 있지만 직원들은 PS만 약제살포기라고 부른다.
 */
export type PlanterAttachment = { name: "약제살포기" | "묘매트살포기"; rows: string; hosts: string[] };

const clean = (model: string | null | undefined) => (model ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** PS6D·PS8D·TS6DH·TS8DH(뒤에 붙는 글자 포함)와 신형 TS06·TS08·PS01이면 작업기 종류·조수·다는 이앙기, 아니면 null */
export function planterAttachment(model: string | null | undefined): PlanterAttachment | null {
  const m = clean(model);
  if (/^PS01(?!\d)/.test(m)) return { name: "약제살포기", rows: "6·8", hosts: ["YR06", "YR08"] };
  const now = m.match(/^TS0([68])(?!\d)/);
  if (now) return { name: "묘매트살포기", rows: now[1], hosts: [`YR0${now[1]}`] };
  const old = m.match(/^(PS|TS)([68])D/);
  return old ? { name: old[1] === "PS" ? "약제살포기" : "묘매트살포기", rows: old[2], hosts: [`YR${old[2]}D`] } : null;
}

/** 살포기를 다는 이앙기로 본 모델: YR6D… → "YR6D", YR08G-F → "YR08" (YR60D 같은 다른 이앙기는 null) */
export function planterSeries(model: string | null | undefined): string | null {
  return clean(model).match(/^YR(?:[68]D|0[68](?!\d))/)?.[0] ?? null;
}

/** 이 이앙기에 이 작업기를 달면 안 맞을 때 안내 문구 */
export function attachmentFitWarning(hostModel: string | null | undefined, attachmentModel: string | null | undefined): string | null {
  const att = planterAttachment(attachmentModel);
  if (!att) return null;
  const host = planterSeries(hostModel);
  if (host && att.hosts.includes(host)) return null;
  const want = `${att.hosts.join("·")} (${att.rows}조 이앙기)`;
  if (!host) return `${clean(attachmentModel)}는 ${want}에 다는 작업기예요.`;
  if (att.hosts.length > 1) return `${clean(attachmentModel)}는 신형 ${want}용으로 나온 ${att.name}예요. 이 기계(${host})에 맞는지 확인해 주세요.`;
  const rows = planterRowCount(host);
  return rows === att.rows
    ? `${clean(attachmentModel)}는 ${att.hosts[0]} 전용이에요. 이 기계(${host})와는 안 맞아요.`
    : `${clean(attachmentModel)}는 ${att.rows}조용이에요. 이 기계는 ${rows}조 이앙기라 ${want}에 다는 게 맞아요.`;
}

// ───────── 재고 작업기를 기계에 달기 (측조시비기 FT06·FT08 등) ─────────

/** 이앙기 조수: YR6D·YR8D, YR06·YR08(-F 포함) → "6"·"8" (그 밖은 null) */
export function planterRowCount(model: string | null | undefined): string | null {
  const m = clean(model).match(/^YR0?([4-9])(?!\d)/);
  return m ? m[1] : null;
}

/** 측조시비기 조수: FT06·FT08… → "6"·"8" */
export function fertilizerRows(model: string | null | undefined): string | null {
  const m = clean(model).match(/^FT0?([4-9])(?!\d)/);
  return m ? m[1] : null;
}

/**
 * 이앙기 제조번호 끝에 같이 적힌 측조시비기 번호.
 * 얀마 명세서는 측조시비기 달린 이앙기(-F)를 「YMJN0012KTF600061/TFT08500150」처럼 적는다.
 */
export function fertilizerFromSerial(serial: string | null | undefined): { serial: string; model: string; rows: string } | null {
  const m = (serial ?? "").trim().toUpperCase().match(/\/\s*(T?FT0([4-9])\d{3,})\s*$/);
  return m ? { serial: m[1], model: `FT0${m[2]}`, rows: m[2] } : null;
}

export type FitHost = { model_name: string | null; serial_number: string | null; purchaseIds?: string[] };
export type FitUnit = { model_name: string | null; serial_number: string | null; catalogModel?: string | null; purchaseIds?: string[] };

const upper = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

/**
 * 재고 작업기를 이 기계에 달 만한 정도와 까닭 (높을수록 먼저 보여 준다).
 * 3 = 기계 제조번호에 이 작업기 번호가 적혀 있거나 같은 명세서로 들어옴, 2 = 이앙기에 맞는 측조시비기·살포기, 0 = 그 밖.
 * 조수나 이앙기가 안 맞는 측조시비기·살포기는 -1 (맨 뒤).
 */
export function stockFitScore(host: FitHost, unit: FitUnit): { score: number; reason: string | null } {
  // 살포기는 다는 이앙기가 정해져 있다: 같은 명세서로 같이 들어왔어도 안 맞는 이앙기에는 권하지 않는다
  const sprayer = planterAttachment(unit.catalogModel) ?? planterAttachment(unit.model_name);
  const series = planterSeries(host.model_name);
  const fits = !!sprayer && !!series && sprayer.hosts.includes(series);
  if (sprayer && series && !fits) {
    return { score: -1, reason: sprayer.hosts.length > 1 ? `${sprayer.hosts.join("·")}용이라 이 이앙기(${series})에 맞는지 확인하세요` : `${sprayer.hosts[0]} 전용이라 이 이앙기(${series})와 안 맞아요` };
  }
  const us = upper(unit.serial_number);
  if (us && !us.startsWith("미확인-") && upper(host.serial_number).includes(us)) return { score: 3, reason: "이 기계 제조번호에 적힌 번호예요" };
  if (host.purchaseIds?.length && unit.purchaseIds?.some((p) => host.purchaseIds!.includes(p))) return { score: 3, reason: "같은 명세서로 들어왔어요" };
  if (sprayer && fits) return { score: 2, reason: `${series}용 ${sprayer.name}예요` };
  const fr = fertilizerRows(unit.catalogModel) ?? fertilizerRows(unit.model_name);
  const hr = planterRowCount(host.model_name);
  if (fr && hr) return fr === hr ? { score: 2, reason: `${hr}조 이앙기용이에요` } : { score: -1, reason: `${fr}조용이라 이 이앙기(${hr}조)와 안 맞아요` };
  return { score: 0, reason: null };
}
