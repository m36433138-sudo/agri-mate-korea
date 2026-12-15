/** 명판(제조번호판) 사진을 읽은 결과 → 기계 등록 칸 (read-machine-plate 함수 결과를 화면 형식에 맞춘다) */
import { categoryOf } from "@/lib/diagramModelGroup";

export type PlateRead = {
  is_plate: boolean;
  manufacturer: string | null;
  model_name: string | null;
  serial_number: string | null;
  engine_model: string | null;
  engine_serial: string | null;
  made: string | null;
  horsepower: number | null;
  kind: "트랙터" | "콤바인" | "이앙기" | "기타" | null;
  other_lines: string[];
};

export type PlateExisting = { id: string; model_name: string; serial_number: string; status: string | null; machine_type: string | null; customer: string | null };

/** 기계 등록·중고 입고 창에 미리 채울 값 (빈 값은 그 칸을 그대로 둔다) */
export type MachinePrefill = {
  model_name?: string;
  serial_number?: string;
  manufacturer?: string;
  classification?: string;
  notes?: string;
};

const MAKERS: [RegExp, string][] = [
  [/얀마|yanmar/i, "얀마"],
  [/구보다|kubota/i, "구보다"],
  [/존\s*디어|john\s*deere|deere/i, "존디어"],
  [/\bls\b|ls\s*엠트론|엘에스|mtron/i, "LS"],
  [/tym|동양|티와이엠/i, "TYM"],
  [/대동|daedong|kioti/i, "대동"],
  [/국제|kukje/i, "국제"],
];

/** 명판에 적힌 제조사 → 앱의 제조사 이름 (모르면 null) */
export function makerOf(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  for (const [re, name] of MAKERS) if (re.test(s)) return name;
  return "기타";
}

/** 형식: 대문자, 띄어쓰기 하나로 */
export const plateModel = (raw: string | null | undefined) => (raw ?? "").trim().replace(/\s+/g, " ").toUpperCase();

/** 제조번호: 앞뒤 공백과 '/' 둘레 공백을 없앤다 (얀마 승용 이앙기의 「본체/측조시비기」는 그대로 둔다) */
export const plateSerial = (raw: string | null | undefined) => (raw ?? "").trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").toUpperCase();

/** 기종: 명판에서 본 종류 → 앱 기종. 모르면 형식 앞글자(YT·YH·YR…)로 */
export function classificationOf(kind: PlateRead["kind"], model: string): string | null {
  if (kind === "트랙터") return "농업용트랙터";
  if (kind === "콤바인") return "콤바인";
  if (kind === "이앙기") return "이앙기";
  const c = categoryOf(model);
  if (c === "트랙터") return "농업용트랙터";
  if (c === "콤바인" || c === "이앙기") return c;
  return null;
}

/** 명판 결과 → 등록 창 미리 채우기. 엔진·제조년월·마력은 비고에 한 줄로 남긴다 */
export function plateToPrefill(p: PlateRead): MachinePrefill {
  const model = plateModel(p.model_name);
  const serial = plateSerial(p.serial_number);
  const maker = makerOf(p.manufacturer) ?? (/^(YT|YH|YR|EF|AW|VP|YM)\d/.test(model) ? "얀마" : null);
  const extra = [
    p.engine_model || p.engine_serial ? `엔진 ${[p.engine_model, p.engine_serial && `(${p.engine_serial})`].filter(Boolean).join(" ")}` : null,
    p.made ? `제조 ${p.made}` : null,
    p.horsepower ? `${p.horsepower}마력` : null,
  ].filter(Boolean);
  const out: MachinePrefill = {};
  if (model) out.model_name = model;
  if (serial) out.serial_number = serial;
  if (maker) out.manufacturer = maker;
  const cls = classificationOf(p.kind, model);
  if (cls) out.classification = cls;
  if (extra.length) out.notes = `명판: ${extra.join(", ")}`;
  return out;
}

/** 창에 넣을 값만 (빈 값 빼고, 목록에 없는 제조사는 「기타」) */
export function cleanPrefill(p: MachinePrefill | null | undefined, makers: string[]): MachinePrefill {
  const out: MachinePrefill = {};
  for (const [k, v] of Object.entries(p ?? {}) as [keyof MachinePrefill, string | undefined][]) if (v) out[k] = v;
  if (out.manufacturer && !makers.includes(out.manufacturer)) out.manufacturer = makers.includes("기타") ? "기타" : undefined;
  return out;
}

/** 이미 있는 기계 안내 문구 */
export function existingText(m: PlateExisting): string {
  const who = m.customer ? `${m.customer} 님 기계` : m.status === "재고중" ? "재고" : (m.status ?? "");
  return `${m.model_name} ${m.serial_number}${who ? ` · ${who}` : ""}`;
}
