import type { BuyRow, VatDetail, VatReady } from "@/lib/vatPrep";

/**
 * 부가세 서식 (/books 부가세): 일반과세자 부가가치세 신고서, 세금계산서합계표, 신용카드매출전표등 수령명세서, 공제받지 못할 매입세액 명세서.
 * 숫자는 새로 세지 않는다. 부가세 준비(vat_ready · vat_detail, 0144)가 센 것을 법 서식의 칸에 옮겨 놓기만 하므로 두 화면이 늘 같다:
 *   (9) 세액 = out_vat, (18) 세액 = in_vat, ㉰ = diff  (vatForm.test.ts · vatFormSql.test.ts)
 * 칸 번호와 줄 이름의 출처 (국가법령정보센터에서 받은 서식 글):
 *   신고서 = 부가가치세법 시행규칙 별지 제21호서식 <개정 2025. 7. 4.> 제1쪽 (1)~(35), 제4쪽 (44)~(56)·(88)(89)
 *   공제받지 못할 매입세액 명세서 = 별지 제22호서식 <개정 2026. 3. 20.> ①~⑨ (이 글이 신고서의 「(17) … (53)」을 가리켜 위 번호와 맞는다)
 *   신용카드매출전표등 수령명세서(갑) = 별지 제16호서식(1) ④~⑧, 매입처별 세금계산서합계표(갑) = 별지 제39호서식(1)
 * 서식이 바뀌면 번호가 밀린다(2024년 서식은 공제받지 못할 매입세액이 (16)·(48)). 고칠 때는 서식을 다시 받아 보고 FORM_BASIS 도 고친다.
 * 모두 「예상」이다. 신고는 세무사나 홈택스에서 한다.
 */
export const FORM_BASIS = "부가가치세법 시행규칙 별지 제21호서식(2025. 7. 4. 개정)";
export const FORM_WARN = "전산이 아는 거래로 채운 예상이에요. 신고는 세무사나 홈택스에서 해요.";

/** ok = 자료에서 옴, rough = 값은 있지만 나눌 수 없거나 짐작이 섞임, ask = 전산이 모름(확인 필요), none = 전산에 없는 칸(해당하면 신고할 때 직접), sum = 위 칸의 셈 */
export type BoxState = "ok" | "rough" | "ask" | "none" | "sum";
export type FormBox = {
  id: string; no: string; part: "sale" | "buy" | "pay" | "extra"; group?: string; label: string;
  /** 금액(공급가액)과 세액. null = 모름(0 아님). 서식에 그 칸이 없으면 undefined */
  amount?: number | null; tax?: number | null; rate?: string; mark?: string;
  state: BoxState; note?: string; kind?: "sub" | "total"; depth?: number;
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const inv = (b: BuyRow) => b.src === "계산서";
const cardLike = (b: BuyRow) => b.src === "카드" || b.src === "현금영수증";
/** 신고서에 공제로 들어가는 카드·현금영수증 줄 (수령명세서에 적는 것) */
export const cardDeducted = (d: VatDetail) => d.buys.filter((b) => cardLike(b) && b.state === "공제");
/** 받은 세금계산서 가운데 공제하지 않는 몫: 안 되는 것과 아직 안 정한 것(부가세 준비도 정할 때까지 공제하지 않는다) */
export const invoiceNoDeduct = (d: VatDetail) => d.buys.filter((b) => inv(b) && b.state !== "공제");
const amt = (rows: { supply: number; vat: number }[]) => ({ amount: sum(rows.map((x) => x.supply)), tax: sum(rows.map((x) => x.vat)) });

/** 신고서의 칸들. r 만 있으면 세액은 다 나오고, 금액(공급가액) 몇 칸은 d(자세한 줄)가 있어야 나온다 */
export function buildForm(r: VatReady, d: VatDetail | null | undefined): FormBox[] {
  const s = r.sales, b = r.buys;
  const invAll: { amount: number | null; tax: number } = d ? amt(d.buys.filter(inv)) : { amount: null, tax: b.invoice.vat };
  const card = d ? amt(cardDeducted(d)) : { amount: null, tax: null };
  const no = d ? amt(invoiceNoDeduct(d)) : { amount: null, tax: null };
  const cardTax = card.tax, noTax = no.tax;
  const zeroOther = r.zero_book - s.zero.supply;
  const saleAmount = s.tax.supply + r.loose.supply + s.zero.supply + Math.max(zeroOther, 0);
  const buyAmount = invAll.amount === null || card.amount === null ? null : invAll.amount + card.amount;
  const ask = d ? invoiceNoDeduct(d).filter((x) => x.state === "확인 필요").length : 0;
  const NONE = "전산에 없는 칸이에요. 해당하면 신고할 때 직접 적어요.";
  const box = (id: string, no_: string, part: FormBox["part"], label: string, o: Partial<FormBox> = {}): FormBox => ({ id, no: no_, part, label, state: "ok", ...o });
  return [
    box("1", "(1)", "sale", "세금계산서 발급분", { group: "과세", amount: s.tax.supply, tax: s.tax.vat, rate: "10/100", note: `홈택스에서 올린 과세 매출 계산서 ${s.tax.n.toLocaleString("ko-KR")}장이에요.` }),
    box("2", "(2)", "sale", "매입자발행 세금계산서", { group: "과세", amount: null, tax: null, rate: "10/100", state: "none", note: NONE }),
    box("3", "(3)", "sale", "신용카드·현금영수증 발행분", { group: "과세", amount: null, tax: null, rate: "10/100", state: "ask", note: "카드나 현금영수증으로 받은 것인지 전산이 나누지 못해요. 아래 「(3)+(4)」에 함께 들어 있어요." }),
    box("4", "(4)", "sale", "기타(정규영수증 외 매출분)", { group: "과세", amount: null, tax: null, rate: "10/100", state: "ask", note: "아래 「(3)+(4)」에 함께 들어 있어요." }),
    box("3+4", "(3)+(4)", "sale", "계산서 없이 판 과세 매출", { group: "과세", amount: r.loose.supply, tax: r.loose.vat, state: "rough", depth: 1,
      note: `거래 원장의 과세 매출이 끊은 계산서보다 많은 고객 ${r.loose.n.toLocaleString("ko-KR")}명의 차이예요. 카드 매출전표와 현금영수증을 보고 (3)과 (4)로 나눠야 해요.` }),
    box("5", "(5)", "sale", "세금계산서 발급분", { group: "영세율", amount: s.zero.supply, tax: undefined, rate: "0/100", note: `홈택스에서 올린 영세율 매출 계산서 ${s.zero.n.toLocaleString("ko-KR")}장이에요.` }),
    box("6", "(6)", "sale", "기타", { group: "영세율", amount: zeroOther >= 0 ? zeroOther : null, tax: undefined, rate: "0/100", state: zeroOther >= 0 ? "rough" : "ask",
      note: zeroOther >= 0 ? "거래 원장의 영세율 매출에서 영세율 계산서를 뺀 값이에요. 농민 확인 서류가 있는지 봐야 해요." : "영세율 계산서가 거래 원장의 영세율 매출보다 많아요. 원장을 확인해 주세요." }),
    box("7", "(7)", "sale", "예정신고 누락분", { amount: null, tax: null, state: "none", note: NONE }),
    box("8", "(8)", "sale", "대손세액 가감", { amount: undefined, tax: null, state: "none", note: NONE }),
    box("9", "(9)", "sale", "합계", { amount: saleAmount, tax: r.out_vat, mark: "㉮", state: "sum", kind: "total", note: "(1)과 「(3)+(4)」, (5), (6)을 더했어요. 세액은 부가세 준비의 매출세액과 같아요." }),

    box("10", "(10)", "buy", "일반매입", { group: "세금계산서 수취분", amount: invAll.amount, tax: invAll.tax, state: "rough", note: "홈택스에서 올린 매입 계산서 전부예요(면세 계산서는 빼고). 고정자산을 산 것도 여기에 들어 있어요." }),
    box("11", "(11)", "buy", "수출기업 수입분 납부유예", { group: "세금계산서 수취분", amount: undefined, tax: null, state: "none", note: NONE }),
    box("12", "(12)", "buy", "고정자산매입", { group: "세금계산서 수취분", amount: null, tax: null, state: "ask", note: "어느 계산서가 고정자산(차·기계·건물)인지 전산이 몰라요. (10)에 함께 들어 있으니 세무사가 나눠요." }),
    box("13", "(13)", "buy", "예정신고 누락분", { amount: null, tax: null, state: "none", note: NONE }),
    box("14", "(14)", "buy", "매입자발행 세금계산서", { amount: null, tax: null, state: "none", note: NONE }),
    box("15", "(15)", "buy", "그 밖의 공제매입세액", { amount: card.amount, tax: cardTax, note: "아래 (52)와 같아요. 공제되는 카드·현금영수증이에요." }),
    box("16", "(16)", "buy", "합계 (10)-(11)+(12)+(13)+(14)+(15)", { amount: buyAmount, tax: card.tax === null ? null : invAll.tax + card.tax, state: "sum", kind: "sub" }),
    box("17", "(17)", "buy", "공제받지 못할 매입세액", { amount: no.amount, tax: noTax, note: "아래 (56)과 같아요." }),
    box("18", "(18)", "buy", "차감계 (16)-(17)", { amount: buyAmount === null || no.amount === null ? null : buyAmount - no.amount, tax: r.in_vat, mark: "㉯", state: "sum", kind: "total", note: "세액은 부가세 준비의 매입세액과 같아요." }),

    box("tax", "", "pay", "납부(환급)세액 (매출세액㉮-매입세액㉯)", { tax: r.diff, mark: "㉰", state: "sum", kind: "total", note: "부가세 준비의 「낼 돈(예상)」과 같은 값이에요." }),
    box("19", "(19)", "pay", "그 밖의 경감·공제세액", { group: "경감·공제세액", tax: null, state: "none", note: NONE }),
    box("20", "(20)", "pay", "신용카드매출전표등 발행공제 등", { group: "경감·공제세액", amount: null, tax: null, state: "none", note: NONE }),
    box("21", "(21)", "pay", "합계", { group: "경감·공제세액", tax: null, mark: "㉱", state: "none", kind: "sub", note: NONE }),
    box("22", "(22)", "pay", "소규모 개인사업자 부가가치세 감면세액", { tax: null, mark: "㉲", state: "none", note: NONE }),
    box("23", "(23)", "pay", "예정신고 미환급세액", { tax: null, mark: "㉳", state: "none", note: NONE }),
    box("24", "(24)", "pay", "예정고지세액", { tax: r.prepaid, mark: "㉴", state: r.prepaid ? "ok" : "rough", note: r.prepaid ? "세무 달력에 「냄」으로 적은 예정고지 금액이에요." : "세무 달력에 예정고지를 낸 기록이 없어요. 냈다면 거기에 금액을 적어 주세요." }),
    box("25", "(25)", "pay", "수시부과세액", { tax: null, mark: "㉵", state: "none", note: NONE }),
    box("26", "(26)", "pay", "사업양수자가 대리납부한 세액", { tax: null, mark: "㉶", state: "none", note: NONE }),
    box("27", "(27)", "pay", "매입자 납부특례에 따라 납부한 세액", { tax: null, mark: "㉷", state: "none", note: NONE }),
    box("28", "(28)", "pay", "신용카드업자가 대리납부한 세액", { tax: null, mark: "㉸", state: "none", note: NONE }),
    box("29", "(29)", "pay", "가산세액 계", { tax: null, mark: "㉹", state: "none", note: NONE }),
    box("30", "(30)", "pay", "차감·가감하여 납부할 세액(환급받을 세액)", { tax: r.diff - r.prepaid, state: "sum", kind: "total", note: "㉰에서 (24) 예정고지세액만 뺐어요. 전산에 없는 칸(경감·공제, 가산세 등)은 셈에 넣지 못했어요." }),

    box("44", "(44)", "extra", "신용카드매출전표등 수령명세서 제출분 · 일반매입", { group: "(15) 그 밖의 공제매입세액 명세", amount: card.amount, tax: cardTax, state: "rough", note: "공제되는 카드·현금영수증 전부예요. 고정자산을 산 것도 여기에 들어 있어요." }),
    box("45", "(45)", "extra", "신용카드매출전표등 수령명세서 제출분 · 고정자산매입", { group: "(15) 그 밖의 공제매입세액 명세", amount: null, tax: null, state: "ask", note: "(44)에 함께 들어 있어요." }),
    box("46", "(46)", "extra", "의제매입세액", { group: "(15) 그 밖의 공제매입세액 명세", amount: null, tax: null, state: "none", note: NONE }),
    box("47", "(47)", "extra", "재활용폐자원등 매입세액", { group: "(15) 그 밖의 공제매입세액 명세", amount: null, tax: null, state: "none", note: NONE }),
    box("48", "(48)", "extra", "과세사업전환 매입세액", { group: "(15) 그 밖의 공제매입세액 명세", tax: null, state: "none", note: NONE }),
    box("49", "(49)", "extra", "재고매입세액", { group: "(15) 그 밖의 공제매입세액 명세", tax: null, state: "none", note: NONE }),
    box("50", "(50)", "extra", "변제대손세액", { group: "(15) 그 밖의 공제매입세액 명세", tax: null, state: "none", note: NONE }),
    box("51", "(51)", "extra", "외국인 관광객에 대한 환급세액", { group: "(15) 그 밖의 공제매입세액 명세", tax: null, state: "none", note: NONE }),
    box("52", "(52)", "extra", "합계", { group: "(15) 그 밖의 공제매입세액 명세", amount: card.amount, tax: cardTax, state: "sum", kind: "sub" }),
    box("53", "(53)", "extra", "공제받지 못할 매입세액", { group: "(17) 공제받지 못할 매입세액 명세", amount: no.amount, tax: noTax, state: ask ? "rough" : "ok",
      note: ask ? `공제되는지 아직 안 정한 ${ask.toLocaleString("ko-KR")}건이 들어 있어요. 정할 때까지는 공제하지 않아요.` : "받은 세금계산서 가운데 접대·승용차처럼 공제 안 되는 몫이에요." }),
    box("54", "(54)", "extra", "공통매입세액 중 면세사업등 해당 세액", { group: "(17) 공제받지 못할 매입세액 명세", amount: null, tax: null, state: "none", note: NONE }),
    box("55", "(55)", "extra", "대손처분받은 세액", { group: "(17) 공제받지 못할 매입세액 명세", tax: null, state: "none", note: NONE }),
    box("56", "(56)", "extra", "합계", { group: "(17) 공제받지 못할 매입세액 명세", amount: no.amount, tax: noTax, state: "sum", kind: "sub" }),
    box("35", "(35)", "extra", "과세표준 합계", { group: "과세표준명세", amount: saleAmount, state: "sum", note: "(9)의 금액과 같아야 해요. 업태·종목별로 나누는 (31)~(33)과 수입금액 제외 (34)는 전산이 나누지 못해요." }),
    box("88", "(88)", "extra", "계산서 발급금액", { group: "계산서 발급 및 수취 명세", amount: s.free.supply, note: `면세 매출 계산서 ${s.free.n.toLocaleString("ko-KR")}장이에요.` }),
    box("89", "(89)", "extra", "계산서 수취금액", { group: "계산서 발급 및 수취 명세", amount: d ? sum(d.free_buys.map((x) => x.supply)) : null, note: "홈택스에서 올린 면세 매입 계산서예요." }),
  ];
}
export const boxOf = (form: FormBox[], id: string) => form.find((x) => x.id === id);

/** 과세유형 번호와 이름 (매입매출전표입력의 유형과 같은 번호). 서식 칸을 이룬 거래에 붙이는 이름표다 */
export const TYPE_NAME: Record<string, string> = { "11": "과세", "12": "영세", "13": "면세", "14": "건별", "16": "수출", "17": "카과", "19": "카영", "22": "현과", "24": "현영", "51": "과세", "52": "영세", "53": "면세", "54": "불공", "55": "수입", "57": "카과", "61": "현과" };
/** 어느 유형이 어느 칸으로 가는지 (더존 방식 그대로: 11 → (1), 17·22 → (3), 14 → (4), 12 → (5), 16·19·24 → (6), 51·52·54·55 → (10), 57·61 → (44), 54 → (53), 13 → (88), 53 → (89)) */
export const BOX_TYPES: Record<string, string[]> = { "1": ["11"], "3": ["17", "22"], "4": ["14"], "5": ["12"], "6": ["16", "19", "24"], "10": ["51", "52", "54", "55"], "44": ["57", "61"], "53": ["54"], "88": ["13"], "89": ["53"] };
/** 손으로 적은 매입매출전표(승인된 것)를 유형대로 칸에 나눈 것. 부가세 준비(vat_ready)는 이 전표를 세지 않으므로 신고서 칸에 더하지 않고 따로 보인다 */
export type HandRow = { box: string; no: string; label: string; n: number; supply: number; vat: number };
export function handTrades(rows: { kind: string; code: string; supply: number; vat: number }[], form: FormBox[]): { rows: HandRow[]; n: number; vat: number } {
  const m = new Map<string, HandRow>(), hand = rows.filter((x) => x.kind === "manual");
  for (const x of hand) {
    // 54 불공은 (10)에도 (53)에도 들어가지만 여기서는 한 번만 센다: 앞에서 먼저 맞는 칸
    const box = Object.keys(BOX_TYPES).find((k) => BOX_TYPES[k].includes(x.code)) ?? "?", b = form.find((f) => f.id === box);
    const o = m.get(box) ?? { box, no: b?.no ?? "", label: b ? `${b.group && b.part !== "extra" ? `${b.group} ` : ""}${b.label}` : `유형 ${x.code}: 어느 칸인지 모름`, n: 0, supply: 0, vat: 0 };
    o.n += 1; o.supply += x.supply; o.vat += x.vat; m.set(box, o);
  }
  return { rows: [...m.values()], n: hand.length, vat: hand.reduce((a, x) => a + (x.code === "54" ? 0 : ["1", "3", "4"].some((k) => BOX_TYPES[k].includes(x.code)) ? x.vat : -x.vat), 0) };
}
export type BoxTrade = { id: string; d: string | null; party: string; biz_no: string | null; type: string; item: string | null; supply: number; vat: number | null; memo: string };
const buyTrade = (b: BuyRow, type: string): BoxTrade => ({ id: `${b.src}|${b.id}|${b.state}`, d: b.d, party: b.party ?? "", biz_no: b.biz_no, type, item: b.item ?? b.category, supply: b.supply, vat: b.vat, memo: b.state === "공제" ? "" : b.state === "확인 필요" ? "공제되는지 안 정함" : b.reason ? `공제 안 됨 · ${b.reason}` : "공제 안 됨" });
/** 그 칸을 이룬 거래. 셈으로 나온 칸은 그 칸을 이룬 칸들의 거래를 모은다. 거래가 없는 칸(전산에 없는 칸)은 빈 목록 */
export function boxTrades(id: string, d: VatDetail): BoxTrade[] {
  const sale = (tax: string, type: string) => d.sales.filter((x) => x.tax_type === tax).map((x, i): BoxTrade => ({ id: `s${type}|${i}`, d: x.d, party: x.party, biz_no: x.biz_no, type, item: null, supply: x.supply, vat: tax === "과세" ? x.vat : null, memo: x.inter ? "우리 사업자끼리" : "" }));
  const loose = () => d.diffs.filter((x) => x.book_vat > x.inv_vat).map((x): BoxTrade => ({ id: `l|${x.customer_id}`, d: null, party: x.name ?? "이름 없음", biz_no: null, type: "", item: "원장 과세 매출 − 끊은 계산서", supply: Math.max(x.book_supply - x.inv_supply, 0), vat: x.book_vat - x.inv_vat, memo: x.reason ?? "" }));
  const invoices = () => d.buys.filter(inv).map((b) => buyTrade(b, b.state === "공제" ? "51" : "54"));
  const cards = () => cardDeducted(d).map((b) => buyTrade(b, b.src === "카드" ? "57" : "61"));
  const noDeduct = () => invoiceNoDeduct(d).map((b) => buyTrade(b, "54"));
  switch (id) {
    case "1": return sale("과세", "11");
    case "3+4": case "3": case "4": return loose();
    case "5": return sale("영세", "12");
    case "9": case "35": return [...sale("과세", "11"), ...loose(), ...sale("영세", "12")];
    case "10": return invoices();
    case "15": case "44": case "52": return cards();
    case "16": return [...invoices(), ...cards()];
    case "17": case "53": case "56": return noDeduct();
    case "18": return [...invoices().filter((x) => x.type === "51"), ...cards()];
    case "88": return sale("면세", "13");
    case "89": return d.free_buys.map((x, i): BoxTrade => ({ id: `f|${i}`, d: x.d, party: x.party, biz_no: x.biz_no, type: "53", item: null, supply: x.supply, vat: null, memo: "" }));
    default: return [];
  }
}
/** 오른쪽 위 「전표내역」: 유형마다 건수·금액·세액 */
export type TypeSum = { type: string; name: string; n: number; supply: number; vat: number };
export function typeSums(rows: BoxTrade[]): TypeSum[] {
  const m = new Map<string, TypeSum>();
  for (const x of rows) { const o = m.get(x.type) ?? { type: x.type, name: TYPE_NAME[x.type] ?? "유형 모름", n: 0, supply: 0, vat: 0 }; o.n += 1; o.supply += x.supply; o.vat += x.vat ?? 0; m.set(x.type, o); }
  return [...m.values()].sort((a, b) => a.type.localeCompare(b.type));
}

/** 신고서에 넣지 않았거나 사람이 봐야 하는 것. 없으면 빈 목록 */
export function formNotes(r: VatReady): { text: string; to?: string }[] {
  const n = (x: number, u = "건") => `${x.toLocaleString("ko-KR")}${u}`, out: { text: string; to?: string }[] = [];
  if (!r.sales.uploaded && !r.buys.uploaded) out.push({ text: "이 기간의 홈택스 계산서를 아직 올리지 않았어요. 계산서를 올려야 (1)·(5)·(10)이 채워져요.", to: "/accounting?tab=invoice" });
  if (r.buys.only_book.n) out.push({ text: `홈택스 계산서를 못 찾은 매입 ${n(r.buys.only_book.n)}(부가세 ${r.buys.only_book.vat.toLocaleString("ko-KR")}원)은 공제에 넣지 않았어요.`, to: "/accounting?tab=invoice" });
  if (r.buys.ask_n) out.push({ text: `공제되는지 안 정한 지출 ${n(r.buys.ask_n)}(부가세 ${r.buys.ask.toLocaleString("ko-KR")}원)은 정할 때까지 공제하지 않아요.`, to: "/accounting?tab=deduct" });
  if (r.buys.card_no_vat) out.push({ text: `부가세가 안 적힌 카드·현금영수증 지출 ${n(r.buys.card_no_vat)}은 얼마인지 몰라 넣지 못했어요.`, to: "/accounting?tab=deduct" });
  if (r.loose.ask_n) out.push({ text: `거래 원장과 계산서가 다른데 까닭을 안 적은 고객이 ${n(r.loose.ask_n, "명")} 있어요.`, to: "/accounting?tab=vat" });
  if (r.loose.over_n) out.push({ text: `계산서가 거래 원장보다 많은 고객이 ${n(r.loose.over_n, "명")} 있어요. 원장에 빠진 거래가 있는지 봐 주세요.`, to: "/accounting?tab=vat" });
  if (r.unknown) out.push({ text: `어느 사업자 것인지 모르는 거래 ${n(r.unknown)}은 이 신고서에 없어요.`, to: "/accounting?tab=company" });
  if (r.farm_n) out.push({ text: `영세율로 판 고객 ${n(r.farm_n, "명")}은 농민 확인 서류가 없어요.`, to: "/accounting?tab=farm" });
  if (r.zero_unconfirmed) out.push({ text: "영세율을 적용할 수 있는 품목인지 세무사 확인 전인 것이 있어요.", to: "/accounting?tab=farm" });
  return out;
}

// ── 세금계산서합계표 ─────────────────────────────────────────────────────────
/** 홈택스에서 올린 계산서 한 장 (tax_invoices). e = 전자(승인번호가 있음) */
export type InvRow = { id: string; direction: "sales" | "purchase"; tax_type: string; write_date: string; counterparty_name: string; counterparty_biz_no: string | null; counterparty_id_type: string; supply_amount: number; vat_amount: number; nts_confirm_num: string | null };
export type SumParty = { key: string; biz_no: string | null; name: string; resident: boolean; e: boolean; n: number; supply: number; vat: number; ids: string[] };
export type SumLine = { parties: number; n: number; supply: number; vat: number };
export type TaxSum = { parties: SumParty[]; e: { biz: SumLine; resident: SumLine; sum: SumLine }; paper: { biz: SumLine; resident: SumLine; sum: SumLine }; total: SumLine };
const digits = (v: string | null) => (v ?? "").replace(/\D/g, "");
/**
 * 매출처별·매입처별 합계표. doc: tax = 세금계산서(과세·영세), free = 계산서(면세).
 * 같은 사업자등록번호는 한 줄로 합친다(번호가 없으면 이름으로). 주민등록번호로 끊은 것은 번호를 싣지 않는다.
 * 매출의 「매출처수」는 서식대로 사업자등록번호 발급분과 주민등록번호 발급분을 따로 센다.
 */
export function taxSum(rows: InvRow[], direction: InvRow["direction"], doc: "tax" | "free" = "tax"): TaxSum {
  const m = new Map<string, SumParty>();
  for (const x of rows) {
    if (x.direction !== direction || (x.tax_type === "면세") !== (doc === "free")) continue;
    const isBiz = x.counterparty_id_type === "biz_no" && digits(x.counterparty_biz_no).length === 10, e = !!x.nts_confirm_num;
    const key = `${e ? "e" : "p"}|${isBiz ? digits(x.counterparty_biz_no) : `n:${x.counterparty_name.trim()}`}`;
    const o = m.get(key) ?? { key, biz_no: isBiz ? x.counterparty_biz_no : null, name: x.counterparty_name, resident: !isBiz, e, n: 0, supply: 0, vat: 0, ids: [] };
    o.n += 1; o.supply += x.supply_amount; o.vat += x.vat_amount; o.ids.push(x.id); m.set(key, o);
  }
  const parties = [...m.values()].sort((a, b) => Number(b.e) - Number(a.e) || Number(a.resident) - Number(b.resident) || b.supply - a.supply || a.name.localeCompare(b.name, "ko"));
  const line = (ps: SumParty[]): SumLine => ({ parties: ps.length, n: sum(ps.map((p) => p.n)), supply: sum(ps.map((p) => p.supply)), vat: sum(ps.map((p) => p.vat)) });
  const part = (e: boolean) => { const ps = parties.filter((p) => p.e === e); return { biz: line(ps.filter((p) => !p.resident)), resident: line(ps.filter((p) => p.resident)), sum: line(ps) }; };
  return { parties, e: part(true), paper: part(false), total: line(parties) };
}
/** 합계표의 합이 신고서 칸과 같은지: 매출은 (1)+(5), 매입은 (10) */
export function sumMatches(t: TaxSum, r: VatReady, direction: InvRow["direction"]): { label: string; sheet: number; form: number; ok: boolean }[] {
  const pair = (label: string, sheet: number, form: number) => ({ label, sheet, form, ok: sheet === form });
  return direction === "sales"
    ? [pair("공급가액 = 신고서 (1)+(5) 금액", t.total.supply, r.sales.tax.supply + r.sales.zero.supply), pair("세액 = 신고서 (1) 세액", t.total.vat, r.sales.tax.vat)]
    : [pair("세액 = 신고서 (10) 세액", t.total.vat, r.buys.invoice.vat)];
}

// ── 신용카드매출전표등 수령명세서 ────────────────────────────────────────────
export type CardLine = { id: string; no: string; label: string; n: number | null; supply: number | null; vat: number | null; state: BoxState; note?: string; kind?: "total" };
export type CardParty = { key: string; src: string; party: string; n: number; supply: number; vat: number };
export type CardSheet = { lines: CardLine[]; parties: CardParty[]; rows: BuyRow[]; left: BuyRow[] };
/**
 * 별지 제16호서식(1)의 「2. 신용카드 등 매입명세 합계」 ④~⑧. 공제되는 줄만 적는다(= 신고서 (44)).
 * 우리 카드가 홈택스에 등록한 사업용 신용카드인지는 전산에 없어 ⑦과 ⑧을 나누지 못한다.
 * left = 명세서에 적지 않는 카드·현금영수증 줄(공제 안 됨, 아직 안 정함)
 */
export function cardSheet(d: VatDetail): CardSheet {
  const rows = cardDeducted(d), left = d.buys.filter((b) => cardLike(b) && b.state !== "공제" && b.state !== "장부에만");
  const of = (src?: string) => { const xs = src ? rows.filter((b) => b.src === src) : rows; return { n: xs.length, supply: sum(xs.map((x) => x.supply)), vat: sum(xs.map((x) => x.vat)) }; };
  const m = new Map<string, CardParty>();
  for (const b of rows) { const party = (b.party ?? "").trim() || "가맹점 모름", key = `${b.src}|${party}`, o = m.get(key) ?? { key, src: b.src, party, n: 0, supply: 0, vat: 0 }; o.n += 1; o.supply += b.supply; o.vat += b.vat; m.set(key, o); }
  return {
    lines: [
      { id: "4", no: "④", label: "합계", ...of(), state: "sum", kind: "total", note: "신고서 (44)와 같아요." },
      { id: "5", no: "⑤", label: "현금영수증", ...of("현금영수증"), state: "ok" },
      { id: "6", no: "⑥", label: "화물운전자복지카드", n: null, supply: null, vat: null, state: "none", note: "전산에 없는 칸이에요." },
      { id: "7", no: "⑦", label: "사업용 신용카드", n: null, supply: null, vat: null, state: "ask", note: "홈택스에 사업용으로 등록한 카드인지 전산이 몰라요. 아래 「⑦+⑧」에 함께 들어 있어요." },
      { id: "8", no: "⑧", label: "그 밖의 신용카드 등", n: null, supply: null, vat: null, state: "ask", note: "아래 「⑦+⑧」에 함께 들어 있어요." },
      { id: "7+8", no: "⑦+⑧", label: "신용카드", ...of("카드"), state: "rough", note: "회사 카드로 낸 공제되는 지출이에요. 사업용으로 등록한 카드면 ⑦, 아니면 ⑧이에요." },
    ],
    parties: [...m.values()].sort((a, b) => b.vat - a.vat || a.party.localeCompare(b.party, "ko")), rows, left,
  };
}

// ── 공제받지 못할 매입세액 명세서 ────────────────────────────────────────────
/** 별지 제22호서식 <개정 2026. 3. 20.> 「2. 공제받지 못할 매입세액 명세」의 사유 ①~⑧. 서식에 있는 것만 */
export const NO_DEDUCT_ROWS = [
  { no: "①", label: "필요적 기재사항 누락 등" }, { no: "②", label: "사업과 직접 관련 없는 지출" }, { no: "③", label: "「개별소비세법」 제1조제2항제3호에 따른 자동차 구입·유지 및 임차" },
  { no: "④", label: "기업업무추진비 및 이와 유사한 비용 관련" }, { no: "⑤", label: "면세사업등 관련" }, { no: "⑥", label: "토지의 자본적 지출 관련" }, { no: "⑦", label: "사업자등록 전 매입세액" },
  { no: "⑧", label: "금·구리 스크랩 거래계좌 미사용 관련 매입세액" },
] as const;
export const NO_DEDUCT_HINT: Record<string, string> = { "③": "승용차 기름값·수리비예요. 트럭·승합·경차는 공제돼요.", "④": "손님·거래처 식사와 선물이에요. 예전 이름은 접대비예요." };
/**
 * 지출에 적어 둔 까닭(src/lib/expenseProof.ts NO_DEDUCT) → 서식의 사유. 이름이 그대로 맞는 것만 잇는다.
 * 「면세 관련」(면세 품목을 산 것)은 서식의 ⑤ 면세사업등 관련(면세 사업에 쓴 것)과 뜻이 달라 잇지 않는다: 사람이 정한다.
 */
export const REASON_ROW: Record<string, string> = { 접대: "④", 승용차: "③", "사업과 무관": "②" };
export type NoDeductLine = { id: string; no: string; label: string; n: number; supply: number; vat: number; state: BoxState; kind?: "total" | "sub"; note?: string; rows: BuyRow[] };
export type NoDeductSheet = { lines: NoDeductLine[]; total: NoDeductLine; cards: BuyRow[] };
/**
 * 받은 세금계산서 가운데 공제 안 되는 몫을 사유별로. ⑨ 합계 = 신고서 (53).
 * 사유를 서식 칸에 못 맞춘 것과 공제되는지 아직 안 정한 것은 서식 밖의 줄로 따로 보이고 합계에는 들어간다(정할 때까지 공제하지 않으므로).
 * 건수는 이어 둔 지출 줄의 수다. 계산서 한 장을 지출 둘에 나눠 이었으면 2로 센다.
 * cards = 카드·현금영수증 가운데 공제 안 되는 것: 이 명세서에는 적지 않고 수령명세서에서 뺀다
 */
export function noDeductSheet(d: VatDetail): NoDeductSheet {
  const all = invoiceNoDeduct(d), of = (rows: BuyRow[]) => ({ n: rows.length, supply: sum(rows.map((x) => x.supply)), vat: sum(rows.map((x) => x.vat)), rows });
  const no = all.filter((b) => b.state === "공제 안 됨"), rowOf = (b: BuyRow) => REASON_ROW[b.reason ?? ""];
  const lines: NoDeductLine[] = NO_DEDUCT_ROWS.map((x) => ({ id: x.no, no: x.no, label: x.label, state: "ok" as const, note: NO_DEDUCT_HINT[x.no], ...of(no.filter((b) => rowOf(b) === x.no)) }));
  const loose = no.filter((b) => !rowOf(b)), ask = all.filter((b) => b.state === "확인 필요");
  if (loose.length) lines.push({ id: "loose", no: "", label: "사유를 서식 칸에 못 맞춘 것", state: "ask", note: "지출에 적힌 까닭이 서식의 사유와 그대로 맞지 않아요. 어느 칸인지 세무사와 정해 주세요.", ...of(loose) });
  if (ask.length) lines.push({ id: "ask", no: "", label: "공제되는지 아직 안 정한 것", state: "ask", note: "기름값·차량 수리비가 트럭인지 승용차인지 골라 주세요. 정할 때까지는 공제하지 않아요.", ...of(ask) });
  return { lines, total: { id: "9", no: "⑨", label: "합계", state: "sum", kind: "total", note: "신고서 (53)과 같아요.", ...of(all) }, cards: d.buys.filter((b) => cardLike(b) && b.state === "공제 안 됨") };
}
