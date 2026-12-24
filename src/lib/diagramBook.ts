import { sameEdition, type Catalog } from "./diagramCatalog";
import { brandOf, canonicalModelName } from "./diagramModelGroup";
import { figNumberOf } from "./diagramSearch";
import { splitFiles } from "./diagramSeries";

/** 한 권(같은 기종 책)으로 묶는 데 필요한 칸 */
export type BookDiagram = Catalog & {
  id: string;
  title: string;
  model_name: string | null;
  kind: "photo" | "diagram";
  sort_order: number;
  created_at: string;
  manufacturer?: string | null;
};

/**
 * 이 도면과 같은 책의 도면들(책 순서): 같은 사진/도면 구분, 같은 기종명(쓰는 방식만 다른 이름은 같게), 같은 제조사.
 * 순서는 목록과 같다 — 본체 책 다음에 엔진·커터 책(splitFiles), 책 안에서는 sort_order(PDF 쪽 순서) → 나중에 올린 것 → id.
 * 기종이 없는 도면은 따로 올린 낱장이라 책으로 묶지 않는다(빈 배열).
 */
export function bookOf<T extends BookDiagram>(all: readonly T[], d: Pick<T, "model_name" | "kind" | "manufacturer"> & Catalog): T[] {
  const key = canonicalModelName(d.model_name);
  if (!key) return [];
  const brand = brandOf(d.manufacturer);
  const rows = all
    .filter((x) => x.kind === d.kind && sameEdition(x, d) && brandOf(x.manufacturer) === brand && canonicalModelName(x.model_name) === key)
    .sort((a, b) => a.sort_order - b.sort_order || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return d.kind === "photo" ? rows : splitFiles(rows).flat();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 목록에 보일 짧은 이름: 제목 앞의 기종명, 끝의 「(기종)」, 그림 번호 표시(Fig.12. / Fig 4 . / p.4 / WLZ 1.)를 걷어낸다.
 * 「AW6114 / AW7114 Fig.5. 연료탱크(2) (계속)」 → { no: "5", name: "연료탱크(2) (계속)" }
 */
export function figLabel(title: string, modelName: string | null | undefined): { no: string | null; name: string } {
  const no = figNumberOf(title);
  let t = title.replace(/\s+/g, " ").trim();
  const m = (modelName ?? "").trim();
  if (m) {
    const variants = Array.from(new Set([m, canonicalModelName(m), canonicalModelName(m).replace(/ \/ /g, "·"), m.replace(/\s*\/\s*/g, "·")])).filter(Boolean);
    for (const v of variants) {
      if (t.toUpperCase().startsWith(v.toUpperCase())) { t = t.slice(v.length).trim(); break; }
    }
    t = t.replace(new RegExp(`\\(\\s*${escapeRe(m)}\\s*\\)\\s*$`, "i"), "").trim();
  }
  t = t
    .replace(/fig\s*\.?\s*\d{1,4}\s*\.?/i, " ")
    .replace(/(?:^|\s)p\.\s*\d{1,4}(?=\s|$)/i, " ")
    .replace(/^[A-Za-z]{2,4}\s+\d{1,3}\.\s/, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.·:-]+|[\s.·:-]+$/g, "");
  return { no, name: t };
}

/** 도면 이름만 깔끔하게. 책에서 영어를 빼고 옮긴 제목이라 빈 괄호나 짝 없는 괄호가 남아 있다: 「식부암조합 좌 (」 → 「식부암조합 좌」, 「리어데크 (F 사양제외」 → 「리어데크 (F 사양제외)」 */
export function sheetName(d: { title: string; model_name?: string | null }): string {
  const t = figLabel(d.title, d.model_name).name.replace(/\([\s-]*\)/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\(?[\s-]*$/, "").replace(/\s+/g, " ").trim();
  return t.split("(").length > t.split(")").length ? `${t})` : t;
}

/** 목록 검색: 숫자만 적으면 그림 번호(정확히 같은 것 먼저, 그다음 그 숫자로 시작, 그런 번호가 없으면 이름), 글자는 이름에서 찾는다 */
export function filterFigs<T extends { title: string }>(rows: { d: T; no: string | null; name: string }[], q: string) {
  const s = q.trim().toLowerCase().replace(/^(fig\.?|f|그림|p\.?)\s*(?=\d)/, "");
  if (!s) return rows;
  if (/^\d{1,4}$/.test(s)) {
    const n = String(Number(s));
    const exact = rows.filter((r) => r.no === n);
    const starts = rows.filter((r) => r.no !== n && r.no?.startsWith(n));
    // 그림 번호가 없는 책(존디어 「1103 Valve Cover」)은 이름에서 찾는다
    if (exact.length || starts.length) return [...exact, ...starts];
  }
  return rows.filter((r) => r.name.toLowerCase().includes(s) || r.d.title.toLowerCase().includes(s));
}
