/**
 * 이앙기 작업기: 약제살포기(PS6D·PS8D)와 묘매트살포기(TS6DH·TS8DH)는 기계가 아니라
 * 같은 조수의 이앙기(6조 YR6D, 8조 YR8D)에 다는 작업기예요.
 */
export type PlanterAttachment = { name: "약제살포기" | "묘매트살포기"; rows: "6" | "8" };

const clean = (model: string | null | undefined) => (model ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** PS6D·PS8D·TS6DH·TS8DH(뒤에 붙는 글자 포함)면 작업기 종류와 조수, 아니면 null */
export function planterAttachment(model: string | null | undefined): PlanterAttachment | null {
  const m = clean(model).match(/^(PS|TS)([68])D/);
  if (!m) return null;
  return { name: m[1] === "PS" ? "약제살포기" : "묘매트살포기", rows: m[2] as "6" | "8" };
}

/** 이앙기 모델의 조수: YR6D… → "6", YR8D… → "8" */
export function planterRows(model: string | null | undefined): "6" | "8" | null {
  const m = clean(model).match(/^YR([68])D/);
  return m ? (m[1] as "6" | "8") : null;
}

/** 이 이앙기에 이 작업기를 달면 조수가 안 맞을 때 안내 문구 */
export function attachmentFitWarning(hostModel: string | null | undefined, attachmentModel: string | null | undefined): string | null {
  const att = planterAttachment(attachmentModel);
  if (!att) return null;
  const rows = planterRows(hostModel);
  if (rows === att.rows) return null;
  const want = `YR${att.rows}D (${att.rows}조 이앙기)`;
  return rows
    ? `${clean(attachmentModel)}는 ${att.rows}조용이에요. 이 기계는 ${rows}조 이앙기라 ${want}에 다는 게 맞아요.`
    : `${clean(attachmentModel)}는 ${want}에 다는 작업기예요.`;
}
