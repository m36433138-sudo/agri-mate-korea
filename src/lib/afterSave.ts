/**
 * 저장 뒤 「전산이 이렇게 처리했어요」: 저장된 줄을 다시 읽은 사실(SavedFacts)을 쉬운 말로 바꾼다 (순수 함수).
 * 추측하지 않는다: 원장 줄이 실제로 있을 때만 「적혔어요」라고 하고, 없으면 왜 없는지 말한다.
 */
import { josa } from "@/lib/josa";
import { missingText, type MissingCode } from "@/lib/saveKey";

export type SavedInput =
  | { kind: "machine_sale"; machineId: string; tradeInId?: string | null }
  | { kind: "machine_return"; machineId: string }
  | { kind: "machine_in"; id: string; from: "new" | "trade_in" }
  | { kind: "repair"; id: string; missing?: MissingCode[] }
  | { kind: "part_sale"; id: string; missing?: MissingCode[] }
  | { kind: "payment"; customerId: string; customerName: string; amount: number; discount: number }
  | { kind: "purchase"; id: string }
  | { kind: "parts_received"; receiptId: string; branch: string; lines: number; qty: number; left: number };
export type SavedKind = SavedInput["kind"];

export const SAVED_LABEL: Record<SavedKind, string> = {
  machine_sale: "기계 판매", machine_return: "판매 취소", machine_in: "기계 등록", repair: "수리 이력", part_sale: "부품 판매",
  payment: "입금", purchase: "매입", parts_received: "부품 입고",
};

/** 거래 원장에 실제로 적힌 것 (book 'app' 줄) */
export type LedgerFact = {
  /** 적힌 장부의 주인 (미수 함께면 가족 대표) */
  accountId: string; accountName: string;
  /** 매출 줄 합계 (할인 뺀 값) */
  sale: number;
  /** 누군지 모르는 손님을 모아 적는 지점 「현장 손님」 장부 (고객 화면에는 안 보인다) */
  walkin?: boolean;
};
/** 지금 그 손님이 낼 돈 (장부 잔액, 모르면 null) */
export type Common = { ledger: LedgerFact | null; balance: number | null; switchDate: string | null };

export type SavedFacts =
  | (Common & { kind: "machine_sale"; machineId: string; model: string; buyerId: string | null; buyerName: string | null; price: number; date: string; firstService: boolean; /** 본기계라 인수증·신고 같은 마무리가 있다 */ closing?: boolean; units: string[]; tradeIn: { id: string; model: string; price: number } | null })
  | (Common & { kind: "machine_return"; machineId: string; model: string; customerId: string | null; customerName: string | null; refund: number; date: string; used: boolean; tradeBack: string[] })
  | { kind: "machine_in"; id: string; model: string; from: "new" | "trade_in"; used: boolean; repairs: number; /** 중고 인수: 전 주인, 보상 중고로 이은 판매의 기계 */ owner?: string | null; soldModel?: string | null }
  | (Common & { kind: "repair"; id: string; machineId: string | null; model: string; ownerId: string | null; ownerName: string | null; date: string; total: number; free: boolean; stock: boolean; parts: { branch: string; kinds: number }[]; paid: number; /** 재고 목록에 없어 숫자가 안 바뀐 번호 */ missing?: MissingCode[] })
  | (Common & { kind: "part_sale"; id: string; customerId: string | null; buyerName: string | null; branch: string; date: string; qty: number; total: number; paid: number; missing?: MissingCode[] })
  | { kind: "payment"; customerId: string; customerName: string; amount: number; discount: number; balance: number | null }
  | { kind: "purchase"; id: string; vendor: string; total: number; credit: boolean; method: string; branch: string | null; parts: number; units: number }
  | { kind: "parts_received"; branch: string; lines: number; qty: number; left: number };

export type SavedLine = { tone: "done" | "todo" | "note"; text: string };
export type SavedAction = { label: string; to: string };
export type SavedView = {
  title: string;
  lines: SavedLine[];
  /** 「지금 ○○님이 낼 돈」 */
  balance: { name: string; amount: number; customerId: string } | null;
  next: SavedAction[];
  /** 방금 한 것을 잘못 눌렀을 때 */
  undo?: SavedAction;
};

const won = (n: number) => `${Math.round(Math.abs(n)).toLocaleString("ko-KR")}원`;
const day = (d: string) => { const [, m, dd] = d.split("-"); return `${Number(m)}월 ${Number(dd)}일`; };
const done = (text: string): SavedLine => ({ tone: "done", text });
const todo = (text: string): SavedLine => ({ tone: "todo", text });
const note = (text: string): SavedLine => ({ tone: "note", text });
const ledgerPath = (id: string) => `/customers/${id}#customer-ledger`;
const payPath = (id: string) => `/receivables?pay=${id}`;

const missingLines = (m: MissingCode[] | undefined): SavedLine[] => (m?.length ? [todo(`${missingText(m)}. 부품관리에서 번호를 확인해 주세요`)] : []);

/** 원장 줄: 적혔으면 금액, 안 적혔으면 그 이유 */
function ledgerLines(c: Common, date: string, amount: number, who: string | null, what: string): SavedLine[] {
  if (c.ledger?.walkin) return [done(`「현장 손님」 장부에 ${what} ${won(c.ledger.sale)}과 받은 돈이 같이 적혔어요 (부가세 집계에 들어가고, 받을 돈은 안 남아요)`)];
  if (c.ledger && c.ledger.sale !== 0) {
    const other = who && c.ledger.accountName !== who ? ` (${who}님 거래는 ${c.ledger.accountName}님 장부에 함께 적어요)` : "";
    return [done(`${c.ledger.accountName}님 거래 원장에 ${what} ${won(c.ledger.sale)}이 적혔어요${other}`)];
  }
  if (!who) return [note("손님을 정하지 않아서 거래 원장에는 안 적혔어요")];
  if (amount <= 0) return [note("금액이 0원이라 거래 원장에는 안 적혔어요")];
  if (c.switchDate && date < c.switchDate) return [todo(`${day(date)} 거래라 이 전산 장부에는 안 적혔어요. ${day(c.switchDate)} 전 거래는 천년경영에 적어야 해요`)];
  return [todo("거래 원장에 적힌 줄을 못 찾았어요. 손님 거래 원장에서 한 번 확인해 주세요")];
}
const balanceOf = (c: Common): SavedView["balance"] =>
  c.ledger && !c.ledger.walkin && c.balance != null ? { name: c.ledger.accountName, amount: c.balance, customerId: c.ledger.accountId } : null;

export type SavedCan = { money: boolean; purchases: boolean; parts: boolean; machines: boolean };

/** 사실 → 화면에 보일 말. can: 다음 할 일 버튼은 권한이 있는 것만 */
export function savedView(f: SavedFacts, can: SavedCan): SavedView {
  const act = (cond: unknown, label: string, to: string): SavedAction[] => (cond ? [{ label, to }] : []);
  switch (f.kind) {
    case "machine_sale": {
      const buyer = f.buyerName;
      return {
        title: buyer ? `${josa(f.model, "을", "를")} ${buyer}님께 팔았어요` : `${josa(f.model, "을", "를")} 팔았어요`,
        lines: [
          done(`${josa(f.model, "이", "가")} 재고에서 빠졌어요`),
          buyer ? done(`${buyer}님 보유 기계로 등록됐어요`) : todo("산 손님을 아직 몰라요. 알게 되면 기계 화면에서 「구매자 고객 연결」을 눌러 주세요"),
          ...f.units.map((u) => done(`달린 작업기 ${u}도 같이 넘어갔어요`)),
          ...(buyer || f.ledger?.walkin ? ledgerLines(f, f.date, f.price, buyer, "판매가")
            : f.price > 0 && !(f.switchDate && f.date < f.switchDate) ? [todo("구매자를 몰라서 거래 원장과 부가세 집계에 안 들어갔어요. 기계 화면에서 구매자를 정해 주세요")] : []),
          ...(f.tradeIn ? [done(`받은 ${josa(f.tradeIn.model, "이", "가")} 중고 재고로 들어왔어요${f.tradeIn.price > 0 ? ` (쳐 준 값 ${won(f.tradeIn.price)})` : ""}`)] : []),
          ...(f.firstService ? [done("「50시간 A/S」 받을 기계 명단에 올라갔어요")] : []),
        ],
        balance: balanceOf(f),
        next: [
          ...act(can.money && f.ledger && !f.ledger.walkin && (f.balance ?? 0) > 0, "받은 돈 넣기", payPath(f.buyerId ?? f.ledger?.accountId ?? "")),
          ...act(can.machines && f.closing, "판매 마무리 이어서 하기", `/machines/${f.machineId}?closing=1`),
          ...act(f.tradeIn && can.machines, "받은 중고 사진·가격 넣기", `/used-machines?machine=${f.tradeIn?.id}`),
          ...act(f.buyerId, "거래 원장 보기", ledgerPath(f.ledger?.accountId ?? f.buyerId!)),
          ...act(!buyer, "기계 보기", `/machines/${f.machineId}`),
        ].slice(0, 4),
        ...(can.machines ? { undo: { label: "잘못 눌렀어요 · 판매 취소", to: `/machines/${f.machineId}?cancelsale=1` } } : {}),
      };
    }
    case "machine_return":
      return {
        title: `${f.model} 판매를 취소했어요`,
        lines: [
          done(`${josa(f.model, "이", "가")} 다시 재고로 돌아왔어요`),
          ...(f.customerName ? [done(`${f.customerName}님 보유 기계에서 빠졌어요`)] : []),
          ...(f.ledger ? [done(f.ledger.walkin ? "「현장 손님」 장부에서 판매가와 받은 돈이 같이 빠졌어요" : `${f.ledger.accountName}님 거래 원장에서 판매가가 빠졌어요`)]
            : f.customerName ? [f.switchDate && f.date < f.switchDate
              ? todo(`${day(f.date)} 반납이라 이 전산 장부에는 안 적혔어요. ${day(f.switchDate)} 전 거래는 천년경영에서 빼야 해요`)
              : note("거래 원장에는 바뀐 것이 없어요")] : []),
          ...(f.refund > 0 ? [done(`돌려준 돈 ${won(f.refund)}을 적었어요`)] : []),
          ...f.tradeBack.map((m) => done(`보상으로 받았던 ${josa(m, "은", "는")} 손님께 돌아갔어요`)),
          ...(f.used ? [done("중고 매물은 「판매 준비」로 돌아갔어요")] : []),
        ],
        balance: balanceOf(f),
        next: [...act(true, "기계 보기", `/machines/${f.machineId}`), ...act(f.customerId, "거래 원장 보기", ledgerPath(f.ledger?.accountId ?? f.customerId!))],
      };
    case "machine_in":
      return {
        title: `${josa(f.model, "이", "가")} 재고로 들어왔어요`,
        lines: [
          done("기계관리에 재고 한 대로 올라갔어요"),
          ...(f.used ? [done("중고 매물이 「판매 준비」로 생겼어요")] : []),
          ...(f.from === "trade_in" && f.repairs > 0 ? [done(`예전 수리 기록 ${f.repairs}건이 그대로 이어져요`)] : []),
          ...(f.soldModel ? [done(`${f.soldModel} 판매의 보상 중고로 이어졌어요`)]
            : f.from === "trade_in" && f.owner ? [note(`${f.owner}님에게 새 기계를 팔 때 판매 창 3번에 이 중고가 저절로 떠요. 거기서 보상 중고로 넣으면 돼요`)] : []),
          note("팔리면 「기계 판매」에서 이 기계를 고르면 돼요. 손님 기계 등록과 장부는 그때 저절로 돼요"),
        ],
        balance: null,
        next: [...act(f.used && can.machines, "매물 사진·가격 넣기", `/used-machines?machine=${f.id}`), ...act(true, "기계 보기", `/machines/${f.id}`)],
      };
    case "repair": {
      const kinds = f.parts.reduce((s, p) => s + p.kinds, 0);
      return {
        title: `${f.model} 수리를 남겼어요`,
        lines: [
          ...(kinds ? [done(`쓴 부품 ${kinds}가지가 재고에서 빠졌어요 (${f.parts.map((p) => `${p.branch} ${p.kinds}`).join(" · ")})`)] : f.missing?.length ? [] : [note("쓴 부품을 안 적어서 재고는 그대로예요")]),
          ...missingLines(f.missing),
          ...(f.stock ? [done("우리 재고 기계라 손님 청구 없이 기계 원가에 더해졌어요")]
            : f.free ? [done("무상(서비스)이라 손님이 낼 돈은 0원이에요")]
            : ledgerLines(f, f.date, f.total, f.ownerName, "수리비")),
          ...(f.paid > 0 ? [done(`그 자리에서 받은 돈 ${won(f.paid)}도 적혔어요`)] : []),
          done("이 기계의 수리 기록으로 남았어요"),
        ],
        balance: f.stock ? null : balanceOf(f),
        next: [
          ...act(can.money && !f.stock && f.ledger && (f.balance ?? 0) > 0 && f.paid < f.total, "받은 돈 넣기", payPath(f.ownerId ?? f.ledger?.accountId ?? "")),
          ...act(f.machineId, "수리 기록 보기", `/machines/${f.machineId}#repair-${f.id}`),
          ...act(!f.stock && f.ownerId, "거래 원장 보기", ledgerPath(f.ledger?.accountId ?? f.ownerId!)),
        ],
      };
    }
    case "part_sale": {
      const rest = Math.max(0, f.total - f.paid);
      return {
        title: "부품 판매를 저장했어요",
        lines: [
          ...(f.qty > 0 || !f.missing?.length ? [done(`${f.branch} 재고에서 부품 ${f.qty}개가 빠졌어요`)] : []),
          ...missingLines(f.missing),
          ...(f.customerId || f.ledger?.walkin ? ledgerLines(f, f.date, f.total, f.buyerName, "부품값")
            : [note(rest > 0 ? "등록한 손님이 아니라 거래 원장에는 안 적혔어요. 외상이면 손님을 등록해서 적는 게 안전해요" : "지나가는 손님이라 거래 원장에는 안 적혔어요")]),
          ...(f.paid > 0 ? [done(`받은 돈 ${won(f.paid)}도 적혔어요`)] : []),
        ],
        balance: balanceOf(f),
        next: [
          ...act(true, "거래명세서 인쇄", `/part-sales?sale=${f.id}`),
          ...act(f.customerId, "거래 원장 보기", ledgerPath(f.ledger?.accountId ?? f.customerId!)),
        ],
      };
    }
    case "payment":
      return {
        title: `${f.customerName}님 입금을 넣었어요`,
        lines: [
          done(`받을 돈에서 ${won(f.amount + f.discount)}이 빠졌어요${f.discount > 0 ? ` (받은 돈 ${won(f.amount)} · 깎아 준 돈 ${won(f.discount)})` : ""}`),
          done("거래 원장에 입금 줄이 적혔어요"),
          note("천년경영을 같이 쓰는 동안은 천년경영에도 입금전표를 넣어요"),
        ],
        balance: f.balance != null ? { name: f.customerName, amount: f.balance, customerId: f.customerId } : null,
        next: [...act(true, "거래 원장 보기", ledgerPath(f.customerId)), ...act(can.money, "입금 하나 더 넣기", "/receivables?pay=1")],
      };
    case "purchase":
      return {
        title: `${f.vendor} 매입을 저장했어요`,
        lines: [
          ...(f.units ? [done(`기계 ${f.units}대가 재고로 올라갔어요`)] : []),
          done(`지출에 ${won(f.total)}이 적혔어요`),
          f.credit ? done(`거래처에 줄 돈(미지급)이 ${won(f.total)} 늘었어요`) : note(`${josa(f.method, "으로", "로")} 냈으니 줄 돈은 안 늘어요. 출금을 또 넣지 않아도 돼요`),
          ...(f.parts ? [todo(`부품 ${f.parts}가지는 아직 「입고 대기」예요. 온 개수를 확인해야 ${f.branch ?? ""} 재고가 늘어요`.replace("  ", " "))] : []),
        ],
        balance: null,
        next: [...act(f.parts && can.parts, "온 개수 확인하기", "/parts?tab=receiving"), ...act(true, "매입 내용 보기", `/purchases?purchase=${f.id}`)],
      };
    case "parts_received":
      return {
        title: "부품을 입고했어요",
        lines: [
          done(`${f.branch} 재고에 부품 ${f.lines}가지, ${f.qty}개가 들어갔어요`),
          f.left ? todo(`아직 확인 안 한 부품이 ${f.left}가지 남았어요`) : done("이 명세서는 모두 끝났어요"),
        ],
        balance: null,
        next: act(true, "부품현황 보기", "/parts"),
      };
  }
}
