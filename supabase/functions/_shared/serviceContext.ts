/**
 * AI 어시스턴트가 고장 질문에 답할 때 읽을 전산 자료: 에러코드 매뉴얼(error_code_catalog)과 정비 자료(service_notes).
 * 질문에서 코드·모델·낱말을 뽑고, 찾아온 줄을 골라 글로 묶는 일만 한다 (순수 함수). DB는 chat 함수가 물어본 사람 권한으로 읽는다.
 */
export type ErrorRow = { code: string; series: string; controller: string | null; part: string | null; symptom: string | null; cause: string | null; remedy: string | null; recovery: string | null; part_codes: string[] | null };
export type NoteRow = { id: string; book: string; page_label: string | null; kind: string; title: string; body: string; models: string[]; also: string[]; part_codes: string[] };

const BOOKS: Record<string, string> = { yh6115: "YH6115·YH7115 기술매뉴얼", yh6140: "YH6140·YH7140 기술자료집", yh6140u: "YH6140·YH7140 사용설명서", yh470: "YH460·470·570·590 기술매뉴얼", aw6114: "AW6114·AW7114 기술설명서", yt490: "YT490·YT5101·YT5113 기술 다이제스트", yt490a: "YT490A·YT5101A·YT5113A 전기·유압 자료집", yt490u: "YT490A·5101A·5113A 사용설명서", yt470: "YT470·463 기술 다이제스트" };
const uniq = <T>(list: T[]): T[] => [...new Set(list)];

/** 질문 속 에러코드를 찾을 글자틀 (SQL like). 「84 04610」 → 「84 04610%」, 「04610」 → 「__ 04610%」, 엔진 코드의 앞 0은 뗀다 */
export function codePatterns(text: string): string[] {
  let rest = text.normalize("NFKC").toUpperCase();
  const out: string[] = [];
  const take = (re: RegExp, make: (m: string[]) => string | null) => {
    rest = rest.replace(re, (...m: string[]) => { const p = make(m); if (p) out.push(p); return p ? " " : m[0]; });
  };
  const body = (s: string) => (s.length === 6 && s[0] === "0" ? s.slice(1) : s);
  take(/(?<![0-9A-Z])([0-9A-F]{2})[ -]?([0-9A-F]{5,6})(?![0-9A-Z])/g, (m) => (/\d/.test(m[1] + m[2]) && /\d/.test(m[2]) ? `${m[1]} ${body(m[2])}%` : null));
  take(/(?<![0-9A-Z])C([0-9])[ -]?(\d{2,3})(?!\d)/g, (m) => `C${m[1]}-${m[2]}%`);
  take(/(?<![0-9A-Z-])([0-9A-F]{5})(?![0-9A-Z-]|\s*(?:원|시간|건|개|대|KM))/g, (m) => (/\d/.test(m[1]) && m[1].includes("0") ? `__ ${m[1]}%` : null));
  return uniq(out).slice(0, 4);
}

/** 질문 속 기계 모델의 앞부분 (「YH6140GAJS」 → 「YH6140」) */
export const modelsAsked = (text: string): string[] => uniq((text.normalize("NFKC").toUpperCase().match(/(?<![A-Z])(?:YH|AW|YR|VP|YT|GS|EG)\s?\d{2,4}/g) ?? []).map((m) => m.replace(/\s/g, "")));

const STOP = /^(어디|어떻게|무엇|뭐|왜|언제|누가|그럼|그런데|이거|저거|그거|이게|기계|콤바인|트랙터|이앙기|고장|에러|에러코드|코드|경보|문제|확인|점검|수리|정비|방법|순서|알려줘|알려|주세요|해줘|있어|있나|없어|안돼|안됨|돼요|되나|하나|하면|하는|보면|봐야|떠요|뜨는데|나와요|나오는데|갑자기|계속|자꾸)$/;
const TAIL = /(에서는|에서|으로는|으로|이라는|라는|이랑|까지|부터|에는|에도|처럼|보다|이고|인데|은|는|이|가|을|를|의|에|도|로|와|과|만|요)$/;
/** 정비 자료에서 찾을 낱말 (토씨와 물음말은 뺀다) */
export function wordsAsked(text: string): string[] {
  return uniq((text.normalize("NFKC").match(/[가-힣]{2,}|[A-Za-z][A-Za-z0-9.]{2,}/g) ?? []).flatMap((w) => {
    if (STOP.test(w) || /^(YH|AW|YR|VP|YT|GS|EG)\d/i.test(w)) return [];
    const cut = w.length > 2 ? w.replace(TAIL, "") : w;
    return cut.length >= 2 && !STOP.test(cut) ? [cut] : [];
  })).slice(0, 6);
}

const seriesHas = (series: string, models: string[]) => models.some((m) => series.toUpperCase().replace(/\s/g, "").includes(m));
/** 물어본 기종의 것 먼저. 기종을 말했는데 그 기종 자료가 있으면 그것만 */
export function pickErrors(rows: ErrorRow[], models: string[], most = 6): ErrorRow[] {
  const own = models.length ? rows.filter((r) => seriesHas(r.series, models)) : [];
  return (own.length ? own : rows).slice(0, most);
}

/** 낱말이 많이 맞는 정비 자료부터. 제목에 있으면 더 가깝다. 다른 기종의 책은 뒤로 */
export function pickNotes(rows: NoteRow[], words: string[], models: string[], codes: string[] = [], most = 6): NoteRow[] {
  // 묻는 말은 숫자까지만 뽑으므로 「YT5113」은 YT5113A의 책도 찾는다
  const own = (n: NoteRow) => !models.length || n.models.some((m) => models.includes(m.replace(/(\d)[A-Z]+$/, "$1"))), near = (n: NoteRow) => own(n) || n.also.some((m) => models.includes(m));
  const flat = (s: string) => s.replace(/\s/g, "");
  return rows.map((n) => {
    const hit = n.part_codes.some((c) => codes.includes(c));
    const score = words.reduce((s, w) => s + (flat(n.title).includes(w) ? 3 : flat(n.body).includes(w) ? 1 : 0), 0);
    return { n, s: score && near(n) || hit ? score + (hit ? 4 : 0) + (own(n) ? 1 : 0) : 0 };
  }).filter((x) => x.s >= (words.length > 1 ? 3 : 2)).sort((a, b) => b.s - a.s).slice(0, most).map((x) => x.n);
}

/** AI에게 줄 글. 없으면 빈 글 */
export function serviceContext(errors: ErrorRow[], notes: NoteRow[]): string {
  const line = (label: string, v: string | null) => (v ? `- ${label}: ${v}\n` : "");
  const e = errors.map((r) => `### ${r.code} (${r.series}${r.controller ? `, ${r.controller}` : ""})\n${line("이름", r.part)}${line("현상", r.symptom)}${line("원인", r.cause)}${line("점검 순서", r.remedy)}${line("풀리는 조건", r.recovery)}${line("관련 부품번호", r.part_codes?.slice(0, 8).join(", ") || null)}`.trimEnd());
  const n = notes.map((r) => `### [${r.kind}] ${r.title} (${BOOKS[r.book] ?? r.book}${r.page_label ? ` ${r.page_label.replace(/쪽$/, "")}쪽` : ""})\n${r.body.slice(0, 900)}${r.part_codes.length ? `\n관련 부품번호: ${r.part_codes.slice(0, 8).join(", ")}` : ""}`);
  return [e.length ? `## 에러코드 매뉴얼 (전산 「에러코드」 화면)\n${e.join("\n\n")}` : "", n.length ? `## 정비 자료 (기술매뉴얼에서 옮긴 것, 「※」 줄은 우리가 덧붙인 말)\n${n.join("\n\n")}` : ""].filter(Boolean).join("\n\n");
}
