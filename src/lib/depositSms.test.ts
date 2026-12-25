import { describe, it, expect } from "vitest";
import { accountHintOf, maskAccountNumbers, parseBankSms, parseDepositSms, splitSmsBatch, pickSmsText } from "./depositSms";
import { suggestMatches, allocateDeposit, normalizePersonName, type OpenReceivable } from "./depositMatch";

const NOW = new Date("2026-11-20T12:00:00+09:00");
const NH = "농협 입금610,000원\n11/20 11:26 301-****-1052-31 손님최 잔액128,549,964원";

describe("입금 문자 읽기", () => {
  it("실제 농협 문자에서 금액·시각·입금자·잔액을 읽는다", () => {
    const p = parseDepositSms(NH, NOW)!;
    expect(p.bank).toBe("농협");
    expect(p.amount).toBe(610000);
    expect(p.depositorName).toBe("손님최");
    expect(p.depositedAt).toBe("2026-11-20T11:26:00+09:00");
    expect(p.balance).toBe(128549964);
  });
  it("[Web발신] 머리말이 붙어도 같다", () => {
    expect(parseDepositSms(`[Web발신]\n${NH}`, NOW)?.depositorName).toBe("손님최");
  });
  it("수협 문자 형식도 읽는다", () => {
    const p = parseDepositSms("[수협]11/19 09:05\n입금 1,250,000원\n고객나\n잔액 3,000,000원", NOW)!;
    expect(p).toMatchObject({ bank: "수협", amount: 1250000, depositorName: "고객나", depositedAt: "2026-11-19T09:05:00+09:00" });
  });
  it("출금 문자는 무시한다", () => {
    expect(parseDepositSms("농협 출금50,000원\n11/20 11:26 301-****-1052-31 잔액1,000원", NOW)).toBeNull();
  });
  it("1월에 받은 12월 문자는 작년으로 본다", () => {
    expect(parseDepositSms(NH.replace("11/20", "12/31"), new Date("2027-01-01T10:00:00+09:00"))?.depositedAt)
      .toBe("2026-12-31T11:26:00+09:00");
  });
  it("같은 문자는 같은 중복 키를 만든다", () => {
    expect(parseDepositSms(NH, NOW)!.dedupeKey).toBe(parseDepositSms(`[Web발신] ${NH}`, NOW)!.dedupeKey);
  });
  it("여러 문자를 빈 줄로 나눠 붙여넣을 수 있다", () => {
    expect(splitSmsBatch(`${NH}\n\n${NH.replace("610,000", "20,000")}`)).toHaveLength(2);
  });
});

describe("통장 문자 (입금 + 출금)", () => {
  const OUT = "농협 출금50,000원\n11/20 11:26 301-****-0000-00 업체A 잔액1,000원";
  it("입금은 예전 결과에 방향·계좌만 더한다", () => {
    expect(parseBankSms(NH, NOW)).toMatchObject({ ...parseDepositSms(NH, NOW)!, direction: "in" });
  });
  it("출금 문자에서 금액·받는 곳·잔액·계좌를 읽는다", () => {
    expect(parseBankSms(OUT, NOW)).toMatchObject({
      direction: "out", bank: "농협", amount: 50000, depositorName: "업체A", balance: 1000, accountHint: "301-****-0000-00", depositedAt: "2026-11-20T11:26:00+09:00",
    });
  });
  it("은행 이름이 든 카드사·숫자가 섞인 이름도 출금 받는 곳으로", () => {
    expect(parseBankSms(OUT.replace("업체A", "신한카드"), NOW)?.depositorName).toBe("신한카드");
    expect(parseBankSms(OUT.replace("업체A", "KT12월"), NOW)?.depositorName).toBe("KT12월");
  });
  it("같은 금액의 입금과 출금은 중복 키가 다르다", () => {
    expect(parseBankSms(OUT, NOW)!.dedupeKey).not.toBe(parseBankSms(OUT.replace("출금", "입금"), NOW)!.dedupeKey);
  });
  it("돈이 나가지 않은 안내와 금액 없는 문자는 거른다", () => {
    expect(parseBankSms("농협 출금예정 50,000원 11/20 업체A", NOW)).toBeNull();
    expect(parseBankSms("농협 자동이체 출금실패 50,000원", NOW)).toBeNull();
    expect(parseBankSms("출금 관련 안내드립니다", NOW)).toBeNull();
  });
  it("날짜는 계좌번호로 보지 않는다", () => {
    expect(accountHintOf("2026-11-20 10:00 301-****-0000-00")).toBe("301-****-0000-00");
    expect(accountHintOf("2026-11-20 10:00")).toBeNull();
  });
  it("저장할 원문은 계좌번호만 가리고, 금액·시각·이름은 그대로 둔다", () => {
    for (const no of ["301-0000-1111-22", "3010000111122", "301 0000 1111 22"]) {
      const safe = maskAccountNumbers(`농협 출금50,000원\n2026-11-20 11:26 ${no} 업체A 잔액128,549,964원`);
      expect(safe).not.toContain(no);
      expect(safe).toMatch(/50,000원\n2026-11-20 11:26 .* 업체A 잔액128,549,964원/);
      expect(maskAccountNumbers(safe)).toBe(safe);
    }
    expect(maskAccountNumbers(OUT)).toBe(OUT);
  });
  it("전달 앱 본문에서 출금 문자도 찾는다", () => {
    expect(pickSmsText({ from: "15882100", data: { t: OUT } })).toBe(OUT);
  });
});

const recv = (id: string, cid: string, name: string, outstanding: number, due: string): OpenReceivable =>
  ({ id, customer_id: cid, customer_name: name, outstanding, due_date: due, created_at: due, label: id });

describe("미수금 후보 추천", () => {
  const list = [
    recv("a1", "c1", "손님최", 400000, "2026-10-01"),
    recv("a2", "c1", "손님최", 210000, "2026-11-01"),
    recv("b1", "c2", "(도암)고객나", 610000, "2026-11-10"),
    recv("d1", "c3", "고객다", 90000, "2026-11-05"),
  ];
  it("이름이 같고 미수금 합계와 금액이 맞으면 그 고객이 1순위, 두 건 모두 채운다", () => {
    const [top] = suggestMatches({ amount: 610000, depositorName: "손님최" }, list);
    expect(top.customerId).toBe("c1");
    expect(top.allocations).toEqual([{ finance_id: "a1", amount: 400000 }, { finance_id: "a2", amount: 210000 }]);
    expect(top.unallocated).toBe(0);
  });
  it("이름이 달라도 금액이 딱 맞는 미수금은 낮은 순위 후보로 보인다", () => {
    const c = suggestMatches({ amount: 610000, depositorName: "손님최" }, list);
    expect(c.find((x) => x.customerId === "c2")?.score).toBe(25);
  });
  it("지역 괄호가 붙은 고객 이름도 같은 사람으로 본다", () => {
    expect(normalizePersonName("(도암)고객나")).toBe("고객나");
  });
  it("미수금보다 많이 들어오면 남는 금액을 따로 알려준다", () => {
    const r = allocateDeposit(700000, list.filter((x) => x.customer_id === "c1"));
    expect(r.unallocated).toBe(90000);
  });
  it("관계없는 이름·금액은 후보에 넣지 않는다", () => {
    expect(suggestMatches({ amount: 12345, depositorName: "홍길동" }, list)).toEqual([]);
  });
  it("전에 승인한 이름으로 들어온 입금은 그 고객을 추천한다", () => {
    const rows = [{ ...recv("a1", "c1", "손님최", 400000, "2026-10-01"), learned: ["농장가"] }];
    expect(suggestMatches({ amount: 100000, depositorName: "농장가" }, rows)[0]).toMatchObject({ customerId: "c1", score: 65, reasons: ["입금자 = 전에 이 고객으로 승인한 이름", "일부 입금으로 보임"] });
  });
  it("미수 함께: 대표 장부에 함께 적는 가족 이름으로 들어온 입금도 그 장부 후보로", () => {
    const fam: OpenReceivable[] = [
      { id: "h1", customer_id: "head", customer_name: "손님아빠", outstanding: 500000, due_date: null, created_at: "2026-12-01", label: "거래 원장 잔액", aliases: ["손님아들"] },
    ];
    const [top] = suggestMatches({ amount: 200000, depositorName: "손님아들" }, fam);
    expect(top.customerId).toBe("head");
    expect(top.score).toBe(70);
    expect(top.reasons[0]).toBe("입금자 = 함께 적는 가족 손님아들");
    expect(top.allocations).toEqual([{ finance_id: "h1", amount: 200000 }]);
    // 대표 이름이 맞으면 가족 이름은 보지 않는다
    expect(suggestMatches({ amount: 200000, depositorName: "손님아빠" }, fam)[0].reasons[0]).toBe("입금자 이름 일치");
  });
});

describe("pickSmsText (전달 앱마다 다른 본문 칸)", () => {
  const sms = "[Web발신]\n농협 입금610,000원\n11/20 11:26 301-****-1052-31 손님최 잔액128,549,964원";
  it("흔한 칸 이름", () => {
    expect(pickSmsText({ msg: sms })).toBe(sms);
    expect(pickSmsText({ smsBody: sms, from: "15882100" })).toBe(sms);
  });
  it("모르는 칸·안쪽 칸이어도 「입금」이 든 글자를 찾는다", () => {
    expect(pickSmsText({ from: "15882100", payload: { sms_text: sms } })).toBe(sms);
    expect(pickSmsText({ data: [{ content2: "광고" }, { c: sms }] })).toBe(sms);
  });
  it("평문은 그대로, 비었으면 빈 글자", () => {
    expect(pickSmsText(sms)).toBe(sms);
    expect(pickSmsText({ from: "15882100" })).toBe("");
    expect(pickSmsText({ from: "x" }, `{"broken": "${sms}`)).toContain("입금");
  });
  it("줄바꿈이 그대로 들어가 깨진 JSON이어도 문자 본문만 꺼낸다", () => {
    const broken = `{"from":"15882100","text":"${sms}","sentStamp":1795400000000}`;
    expect(pickSmsText(broken)).toBe(sms);
    expect(pickSmsText({ from: "x" }, broken)).toBe(sms);
  });
  it("한글 SMS Forwarder 앱이 붙이는 「보낸사람」 줄은 입금자명으로 읽지 않는다", () => {
    const fwd = "보낸사람 : 15882100()\n농협 입금1원\n11/24 10:38 301-****-9230-21 고객가\n잔액112,741,834원";
    const p = parseDepositSms(fwd, new Date("2026-11-24T01:40:00Z"));
    expect(p?.depositorName).toBe("고객가");
    expect(p?.amount).toBe(1);
    expect(p?.balance).toBe(112741834);
    expect(pickSmsText({ text: fwd })).toBe(fwd);
  });
  it("전달 앱 기록을 여러 건 붙여넣으면 「보낸사람」 줄마다 나눈다", () => {
    const two = "보낸사람 : 15882100()\n농협 입금1원\n11/24 10:38 301-****-9230-21 고객가\n잔액5원\n보낸사람 : 15882100()\n농협 입금2원\n11/24 10:39 301-****-9230-21 홍길동\n잔액7원";
    expect(splitSmsBatch(two).map((t) => parseDepositSms(t, new Date("2026-11-24T02:00:00Z"))?.depositorName)).toEqual(["고객가", "홍길동"]);
  });
});
