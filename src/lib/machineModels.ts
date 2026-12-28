import { canonicalModelName, categoryOf } from "@/lib/diagramModelGroup";
import { planterAttachment } from "@/lib/attachments";

/**
 * 기계 등록에서 고를 모델 목록: 부품 도면에 있는 기종(책)을 기종 하나씩 펼친다.
 * 「YT4105 / YT5115 / YT5125」 → YT4105, YT5115, YT5125. 작업기(로타리·약제살포기 등)와 벨트표 같은 자료는 뺀다.
 */
export type DiagramModelRow = { model_name: string; machine_type: string | null; manufacturer: string | null; figures: number };
export type ModelOption = { model: string; classification: string; group: "트랙터" | "콤바인" | "이앙기" | "기타"; manufacturer: string; book: string; figures: number };

const MODEL_RE = /^[A-Z]{1,4}\d{1,5}[A-Z0-9-]*$/;
const NOT_MACHINE = /로타리|로터리|부속|작업기/;
export const GROUP_ORDER = ["트랙터", "콤바인", "이앙기", "기타"] as const;

/** 기종 버튼 → 기계관리 「기종」 값 */
export function classificationOf(group: ModelOption["group"], machineType?: string | null): string {
  if (group === "트랙터") return "농업용트랙터";
  if (group === "콤바인" || group === "이앙기") return group;
  if ((machineType ?? "").includes("방제")) return "승용방제기";
  return "기타";
}

export function modelOptionsFromDiagrams(rows: DiagramModelRow[]): ModelOption[] {
  const byModel = new Map<string, ModelOption>();
  for (const r of rows) {
    if (NOT_MACHINE.test(r.machine_type ?? "") || !r.machine_type) continue;
    const tokens = canonicalModelName(r.model_name).toUpperCase().split(/\s*\/\s*/).map((t) => t.trim()).filter((t) => MODEL_RE.test(t));
    for (const model of tokens) {
      if (planterAttachment(model)) continue; // PS6D·TS6DH 같은 이앙기 작업기는 기계가 아니다
      const cat = categoryOf(model, r.machine_type);
      const group: ModelOption["group"] = cat === "부속장치" ? "기타" : cat;
      const prev = byModel.get(model);
      if (prev) { prev.figures += r.figures; continue; }
      byModel.set(model, { model, group, classification: classificationOf(group, r.machine_type), manufacturer: r.manufacturer || "얀마", book: r.model_name, figures: r.figures });
    }
  }
  return [...byModel.values()].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.model.localeCompare(b.model, "en", { numeric: true }));
}

/** 「YT5113A」「YH6140-X」 → 비교용 핵심 (YT5113, YH6140) */
export const modelCore = (m: string | null | undefined) => /^[A-Z]{1,4}\d+/.exec((m ?? "").trim().toUpperCase())?.[0] ?? "";

/** 직접 친 모델명이 도면 기종과 같은 계열이면 그 기종 (기종 자동 선택용) */
export function optionFor(typed: string, options: ModelOption[]): ModelOption | null {
  const t = typed.trim().toUpperCase();
  if (!t) return null;
  return options.find((o) => o.model === t)
    ?? [...options].sort((a, b) => b.model.length - a.model.length).find((o) => o.model.length >= 3 && t.startsWith(o.model)) // YR8DZA-F → YR8D
    ?? options.find((o) => modelCore(o.model) === modelCore(t) && modelCore(t).length >= 4)
    ?? null;
}

/** 기계 등록에서 고를 카탈로그 대분류. 작업기·옵션은 기계가 아니라 기계 상세 → 작업기로 단다 */
export const MACHINE_PRODUCT_GROUPS = ["트랙터", "이앙기", "콤바인", "관리기·방제기", "기타"] as const;

/** 기계관리 「기종」 선택지 (기존 값이 목록 밖이면 그 값도 보이게) */
export const CLASSIFICATION_CHOICES = ["농업용트랙터", "콤바인", "이앙기", "관리기", "승용방제기", "이식기", "기타"];
export const classificationChoices = (current?: string | null) =>
  current && !CLASSIFICATION_CHOICES.includes(current) ? [...CLASSIFICATION_CHOICES, current] : CLASSIFICATION_CHOICES;
export const classificationLabel = (c: string) => (c === "농업용트랙터" ? "트랙터" : c);

/** 카탈로그 대분류·소분류 → 기계관리 「기종」 */
export function classificationForProduct(group: string, category?: string | null): string {
  if (group === "트랙터") return "농업용트랙터";
  if (group === "콤바인" || group === "이앙기") return group;
  const c = category ?? "";
  if (group === "관리기·방제기") return /방제/.test(c) ? "승용방제기" : "관리기";
  if (/이식기/.test(c)) return "이식기";
  return "기타";
}

/** 손으로 적은 모델의 앞글자로 「기종」 짐작 (YR·VP 이앙기, YH·AW 콤바인, YT·EG 트랙터). 모르면 null */
export function classificationForTyped(model: string): string | null {
  const c = categoryOf(model, null);
  return c === "부속장치" ? null : classificationForProduct(c);
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** 친 글자와 똑같은 카탈로그 모델 (대소문자·띄어쓰기 무시) */
export function productByName<T extends { name: string }>(typed: string, products: T[]): T | null {
  const t = norm(typed);
  return t ? products.find((p) => norm(p.name) === t) ?? null : null;
}

/** 입력 중인 글자에 맞는 카탈로그 모델: 앞글자 일치 → 판매 중 → 이름 순 */
export function matchProducts<T extends { name: string; discontinued?: boolean | null }>(typed: string, products: T[], limit = 6): T[] {
  const t = norm(typed);
  if (!t) return [];
  return products
    .filter((p) => norm(p.name).includes(t))
    .sort((a, b) => Number(!norm(a.name).startsWith(t)) - Number(!norm(b.name).startsWith(t))
      || Number(!!a.discontinued) - Number(!!b.discontinued)
      || a.name.localeCompare(b.name, "en", { numeric: true }))
    .slice(0, limit);
}
