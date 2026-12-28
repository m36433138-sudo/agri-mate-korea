import { canonicalModelName } from "./diagramModelGroup";
import { markWords, type BookDoc } from "./knowledge";
import { normCode, splitVariant } from "./partCodes";

/**
 * 정비 자료(service_notes): 기술매뉴얼에서 짧게 옮긴 배선·유압·주의점·점검값.
 * 부품번호(part_codes)와 전체 3D의 자리(places: 묶음 'wheels' 또는 묶음:조각 'wheels:284')에 붙어 있다. 콤바인은 YH6115(YH470·YH570도), 트랙터는 YT490 표의 자리 이름이다.
 * 내용은 DB에만 있다. 여기는 어느 것을 어디에 보여 줄지만 정한다. 도면 → 자리는 servicePlaces.ts (3D 표가 필요해 따로 둔다).
 */
export const NOTE_KINDS = ["주의", "점검", "유압", "배선", "조임", "분해"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export type ServiceNote = {
  id: string;
  book: string;
  page_label: string | null;
  page_no: number | null;
  kind: NoteKind;
  title: string;
  body: string;
  places: string[];
  models: string[];
  also: string[];
  part_codes: string[];
  sort: number;
  updated_by_name: string | null;
  /** 책 쪽 그림에서 보여 줄 자리들 (noteText.ts NoteView). 정하지 않았으면 null */
  views?: unknown;
};

/**
 * 어느 책인가. file = 지식베이스에 올린 책을 알아보는 이름 (올리면 저절로 「책 N쪽」 단추가 생긴다).
 * of = 같은 기계의 딸린 책(사용설명서): 「배선·정비」 탭에서는 본책과 한 목록으로 나온다.
 */
export const NOTE_BOOKS: Record<string, { name: string; models: string; file: RegExp; of?: string }> = {
  yh6115: { name: "YH6115·YH7115 기술매뉴얼", models: "YH6115·YH7115", file: /6115(?!.*사용)(.*(service|기술|매뉴얼))/i },
  yh470: { name: "YH460·470·570·590 기술매뉴얼", models: "YH470·YH570", file: /YH\s?(?:460|470|570|590)(?!.*사용)(.*(service|기술|매뉴얼))/i },
  aw6114: { name: "AW6114·AW7114 기술설명서", models: "AW6114·AW7114", file: /AW\s?(?:6114|7114)(?!.*사용)(.*(service|기술|매뉴얼))/i },
  yh6140: { name: "YH6140·YH7140 기술자료집", models: "YH6140·YH7140", file: /6140(?!.*사용)(.*(service|기술|자료))/i },
  yh6140u: { name: "YH6140·YH7140 사용설명서", models: "YH6140·YH7140", file: /6140.*사용/i, of: "yh6140" },
  yt490: { name: "YT490·5101·5113 기술 다이제스트", models: "YT490·YT5101·YT5113", file: /YT\s?(?:490|5101|5113)(?!\s*A)(?!.*사용)(.*(service|기술|다이제스트|매뉴얼))/i },
  yt490a: { name: "YT490A·5101A·5113A 전기·유압 자료집", models: "YT490A·YT5101A·YT5113A", file: /YT\s?(?:490|5101|5113)A(?!.*(사용|service))/i },
  yt490u: { name: "YT490A·5101A·5113A 사용설명서", models: "YT490A·YT5101A·YT5113A", file: /YT\s?(?:490|5101|5113).*사용/i, of: "yt490a" },
  yt470: { name: "YT470·463 기술 다이제스트", models: "YT470·YT463", file: /YT\s?(?:470|463)(?!.*사용)(.*(service|기술|다이제스트|매뉴얼))/i },
};
export const bookName = (book: string): string => NOTE_BOOKS[book]?.name ?? book;
/** 탭에서 고르는 책: 딸린 책이면 그 본책 */
export const mainBook = (book: string): string => NOTE_BOOKS[book]?.of ?? book;
/** 본책과 그 딸린 책들 */
export const booksWith = (book: string): string[] => [book, ...Object.keys(NOTE_BOOKS).filter((b) => NOTE_BOOKS[b].of === book)];

/** 이 기종들(「AW6114 / AW7114」처럼 묶인 이름도)을 다루는 정비 책. AR 트랙터는 A 모델 책을 본다 */
export function bookOfModels(models: readonly string[]): string | null {
  const asked = new Set(models.flatMap(modelsIn).map((m) => m.replace(/^(YT\d+A)R$/, "$1")));
  return Object.keys(NOTE_BOOKS).find((b) => !NOTE_BOOKS[b].of && NOTE_BOOKS[b].models.split("·").some((m) => asked.has(m))) ?? null;
}

/** 지식베이스에 올라와 있는 그 책 (다 올라온 것만) */
export const docOfBook = (book: string, docs: readonly BookDoc[] | undefined): BookDoc | null =>
  docs?.find((d) => d.format === "book" && d.status === "ready" && NOTE_BOOKS[book]?.file.test(`${d.title} ${d.source_name ?? ""}`)) ?? null;

/** 책 이름(「YH6140 / YH7140」, 「YH6140/7140」)이 다루는 모델들 */
export const modelsIn = (modelName: string | null | undefined): string[] => canonicalModelName(modelName ?? "").toUpperCase().split(" / ").map((x) => x.trim()).filter(Boolean);

/** 찾을 때 쓰는 번호: 대문자, 얀마코리아(-YNK) · 사제(-GM) 표시를 뗀 것까지 */
export const noteCodes = (codes: readonly (string | null | undefined)[]): string[] =>
  [...new Set(codes.flatMap((c) => (c ? [normCode(c), splitVariant(c).base] : [])))].filter(Boolean);

export type NoteSpot = {
  /** 보고 있는 자리: 묶음과 조각 */
  places?: readonly string[];
  /** 보고 있는 도면이나 부품의 번호 */
  codes?: readonly string[];
  /** 보고 있는 기계의 모델. 비우면 모델을 가리지 않는다 */
  models?: readonly string[];
  /** 보고 있는 부품 이름: 글에 이 이름이 나오는 것을 먼저 */
  name?: string | null;
};
/** part = 그 부품번호의 자료, named = 이 자리 자료 중 그 부품 이름이 나오는 것, piece = 그 도면 자리, unit = 그 묶음 전체 */
export type NoteWhy = "part" | "named" | "piece" | "unit";
export type ShownNote = ServiceNote & { why: NoteWhy; code: string | null; /** 다른 모델의 책이면 그 책의 모델 */ from: string | null };

const WHY: NoteWhy[] = ["part", "named", "piece", "unit"];
const flat = (s: string) => s.replace(/[\s()·,.\-_/]/g, "").toUpperCase();
/** 어느 자리에나 있는 이름은 이름으로 고르지 않는다 */
const COMMON = /^(볼트|너트|와셔|패킹|브래킷|브라켓|커버|플레이트|스프링|가스켓|칼라|부시|핀|축|키|밴드|조합|어셈블리)+$/;
export function nameKey(name: string | null | undefined): string | null {
  const key = flat((name ?? "").replace(/\([^)]*\)/g, ""));
  return key.length >= 3 && !COMMON.test(key) ? key : null;
}

/**
 * 이 자리에 보여 줄 자료를 가까운 것부터. 자리로 찾은 것은 배치가 같은 모델에만, 부품번호로 찾은 것은 어느 기종에서든.
 * 도면 전체를 볼 때(번호 여러 개)는 이 기계의 책이 먼저, 부품 하나를 볼 때는 어느 책이든 그 부품 이야기가 먼저다.
 */
export function notesFor(notes: readonly ServiceNote[], spot: NoteSpot): ShownNote[] {
  const codes = new Set(noteCodes(spot.codes ?? [])), places = new Set(spot.places ?? []), models = spot.models ?? [];
  const onePart = !!spot.name || codes.size === 1 || spot.codes?.length === 1;
  const word = nameKey(spot.name), hits = (list: readonly string[]) => list.some((m) => models.includes(m));
  return notes.flatMap((n): ShownNote[] => {
    const code = n.part_codes.find((c) => codes.has(c)) ?? null, own = !models.length || hits(n.models);
    const at = own || hits(n.also) ? n.places.filter((p) => places.has(p)) : [];
    if (!code && !at.length) return [];
    const why: NoteWhy = code ? "part" : word && flat(`${n.title}${n.body}`).includes(word) ? "named" : at.some((p) => p.includes(":")) ? "piece" : "unit";
    return [{ ...n, why, code, from: own ? null : NOTE_BOOKS[n.book]?.models ?? n.models.join("·") }];
  }).sort((a, b) => {
    const why = WHY.indexOf(a.why) - WHY.indexOf(b.why), own = Number(!!a.from) - Number(!!b.from);
    return (onePart ? why || own : own || why) || a.sort - b.sort;
  });
}

/** 갈래마다 몇 개인지 (있는 갈래만, 정해진 차례로) */
export const kindCounts = (notes: readonly { kind: NoteKind }[]): { kind: NoteKind; n: number }[] =>
  NOTE_KINDS.map((kind) => ({ kind, n: notes.filter((x) => x.kind === kind).length })).filter((x) => x.n > 0);

/** 「※」로 시작하는 줄은 책에 없는, 우리가 덧붙인 말이다. 화면에서 다르게 보이도록 줄마다 나눈다 */
export const bodyLines = (body: string): { text: string; ours: boolean }[] =>
  body.split("\n").map((l) => l.trimEnd()).filter(Boolean).map((l) => ({ text: l.replace(/^※\s*/, ""), ours: l.startsWith("※") }));

const plain = (s: string) => s.toLowerCase().replace(/\s*([/·~-])\s*/g, "$1");

/**
 * 자료가 많은 도면(배선)에서 찾기: 띄어 쓴 낱말이 모두 든 자료만. 선 색(「주황/빨강」), 선 번호(「F45」), 부품 이름 아무거나.
 * line = 낱말이 한 줄에 다 있는 첫 줄. 제목에 다 있는 것, 한 줄에 다 있는 것, 여기저기 흩어진 것 차례로 나온다.
 */
export function findNotes<T extends Pick<ServiceNote, "title" | "body" | "part_codes">>(notes: readonly T[], query: string): { note: T; line: string | null }[] {
  const words = plain(query).split(/\s+/).filter(Boolean), has = (s: string) => words.every((w) => s.includes(w));
  if (!words.length) return [];
  const hits = notes.flatMap((note) => {
    if (!has(plain([note.title, note.body, ...note.part_codes].join("\n")))) return [];
    const line = bodyLines(note.body).find((l) => has(plain(l.text)))?.text.replace(/^[·\s]+/, "") ?? null;
    return [{ note, line, far: has(plain(note.title)) ? 0 : line ? 1 : 2 }];
  });
  return hits.sort((a, b) => a.far - b.far).map(({ note, line }) => ({ note, line }));
}

/** 줄에서 찾은 낱말만 따로 나눈다 (화면에서 굵게) */
export function splitHits(line: string, query: string): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const [a, b] of markWords(line, plain(query))) {
    out.push({ text: line.slice(last, a), hit: false }, { text: line.slice(a, b), hit: true });
    last = b;
  }
  return [...out, { text: line.slice(last), hit: false }].filter((x) => x.text);
}

/** 화면에 보일 제목: 같은 제목이 겹치지 않게 끝에 붙여 둔 모델 이름은 뺀다 (어느 책인지는 따로 적힌다) */
export const noteTitle = (n: Pick<ServiceNote, "title" | "models">): string => n.title.replace(` (${n.models.join(" · ")})`, "");
