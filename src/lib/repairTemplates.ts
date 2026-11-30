/**
 * 수리 템플릿: 자주 하는 수리의 부품 묶음에 「맞는 기종·모델」과 「부위」를 붙여, 찾고 고르기 쉽게 한다.
 * 모델은 계열(YT5113, YR6D 등)로 적고, 기계 모델이 그 계열로 시작하면 맞는 것으로 본다 (YT5113A-G → YT5113).
 */
import { modelCore, type ModelOption } from "@/lib/machineModels";

export const TEMPLATE_MACHINE_TYPES = ["트랙터", "콤바인", "이앙기", "관리기·방제기", "기타"] as const;
export const TEMPLATE_CATEGORIES = ["오일·필터", "엔진", "유압", "미션·차축", "브레이크·클러치", "전기·배선", "예취부", "탈곡·선별", "식부부", "기타"] as const;

export type TemplateFitFields = { machine_types?: string[] | null; models?: string[] | null };
export type SeriesOption = { series: string; group: string };

const norm = (v: string | null | undefined) => (v ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** 모델이 계열에 맞나: 같은 이름, 계열로 시작하고 바로 뒤가 숫자가 아님(VP6 ≠ VP60), 또는 핵심 번호가 같음 */
export function fitsSeries(series: string, model: string): boolean {
  const s = norm(series), m = norm(model);
  if (!s || !m) return false;
  if (m === s) return true;
  if (s.length >= 3 && m.startsWith(s) && !/\d/.test(m[s.length] ?? "")) return true;
  const c = modelCore(s);
  return c.length >= 4 && c === s && c === modelCore(m);
}

/** 모델 이름 → 기종 (계열 목록에서 먼저 찾고, 없으면 앞 글자로) */
export function typeOfModel(model: string | null | undefined, series: SeriesOption[] = []): string | null {
  const m = norm(model);
  if (!m) return null;
  const hit = series.find((o) => fitsSeries(o.series, m));
  if (hit) return hit.group;
  if (/^(YT|YM|EG|FK)\d/.test(m)) return "트랙터";
  if (/^(YH|AW|HV)\d/.test(m)) return "콤바인";
  if (/^(YR|VP)\d/.test(m)) return "이앙기";
  if (/^(YK|RVHC|MD)\d/.test(m)) return "관리기·방제기";
  return null;
}

const GROUP_OF_OPTION: Record<string, string> = { 트랙터: "트랙터", 콤바인: "콤바인", 이앙기: "이앙기", 기타: "관리기·방제기" };

/**
 * 템플릿에 체크할 모델 계열 목록: 부품 도면 기종(책) + 도면 없는 카탈로그 모델(이름에서 「-」 뒤는 뗀다).
 */
export function seriesOptions(diagram: ModelOption[], products: { name: string; machine_group?: string | null }[]): SeriesOption[] {
  const out: SeriesOption[] = diagram.map((o) => ({ series: o.model, group: GROUP_OF_OPTION[o.group] ?? "기타" }));
  for (const p of products) {
    const base = norm(p.name).split(/[-(]/)[0];
    if (!/^[A-Z]{1,5}\d/.test(base)) continue; // CHCNAV 같은 건 모델이 아니다
    if (out.some((o) => fitsSeries(o.series, base))) continue;
    out.push({ series: base, group: (TEMPLATE_MACHINE_TYPES as readonly string[]).includes(p.machine_group ?? "") ? (p.machine_group as string) : "기타" });
  }
  const gi = (g: string) => (TEMPLATE_MACHINE_TYPES as readonly string[]).indexOf(g);
  return out.sort((a, b) => gi(a.group) - gi(b.group) || a.series.localeCompare(b.series, "en", { numeric: true }));
}

/**
 * 이 기계에 맞는 정도: 3 모델이 맞음 · 2 같은 기종 공통 · 1 아무 기계나 · 0 안 맞음.
 * 모델을 골라 둔 템플릿은 그 모델들에만 맞는다.
 */
export function templateFit(t: TemplateFitFields, model: string | null | undefined, series: SeriesOption[] = []): 0 | 1 | 2 | 3 {
  const models = (t.models ?? []).filter(Boolean);
  const types = (t.machine_types ?? []).filter(Boolean);
  if (!norm(model)) return 1;
  if (models.length) return models.some((s) => fitsSeries(s, model as string)) ? 3 : 0;
  if (types.length) return types.includes(typeOfModel(model, series) ?? "") ? 2 : 0;
  return 1;
}

export type SearchableTemplate = TemplateFitFields & {
  template_name: string; description?: string | null; category?: string | null;
  repair_template_items?: { parts?: { part_name?: string | null; part_number?: string | null } | null }[] | null;
};

/** 이름·설명·부위·기종·모델·부품 이름·품번으로 찾기. 모델처럼 생긴 글자면 그 모델에 맞는 템플릿도 찾는다 */
export function matchesTemplate(t: SearchableTemplate, q: string, series: SeriesOption[] = []): boolean {
  const k = norm(q);
  if (!k) return true;
  const hay = [t.template_name, t.description, t.category, ...(t.machine_types ?? []), ...(t.models ?? []),
    ...(t.repair_template_items ?? []).flatMap((i) => [i.parts?.part_name, i.parts?.part_number])].map(norm).join(" ");
  if (k.split(/[,·]/).every((w) => !w || hay.includes(w))) return true;
  return /^[A-Z]{1,5}\d/.test(k) && templateFit(t, k, series) >= 2;
}

/** 맞는 모델 표시: 「YT470 · YT490 외 3」 */
export function modelsLabel(models: string[] | null | undefined, max = 6): string {
  const m = (models ?? []).filter(Boolean);
  return m.length <= max ? m.join(" · ") : `${m.slice(0, max).join(" · ")} 외 ${m.length - max}`;
}
