/** 손으로 친 전표의 계정(acc:번호)이 손익·전표 엑셀·세무사 꾸러미·계정과목표에서 읽히는지 */
import { describe, expect, it } from "vitest";
import { buildChart, groupOfCode, STANDARD_CHART } from "./chart";
import { accCode, accountOf, glAccountMap, lineAccount, plGroup, plOfCode, toVouchers, type GlVoucher } from "./glAccounts";
import { buildPl, plSheetRows, trialRows, type GlSums } from "./profitLoss";

const custom = [{ code: "8451", name: "행사비", grp: null }, { code: "1039", name: "모임 회비", grp: "판매비와관리비" }];
const map = glAccountMap([{ key: "sales_goods", code: "404", name: "부품매출" }], custom);
const unknown: GlSums["unknown"] = { machines: 0, parts: 0, machine_price: 0, no_company: { all: 0, n: 0, sales: 0 }, no_branch: 0, pay_hidden: 0, pay_months: [], asset_months: [], adjusts: 0, parts_from: "2026-07-01", loose: 0, bank_pending: 0 };
const row = (k: string, dr: number, cr: number) => ({ ym: "2026-07", grp: "trade", k, dr, cr });

describe("손 전표 계정 (acc:번호)", () => {
  it("번호로 손익 묶음을 안다: 4xx 매출, 45x·5~7xx 원가, 801~806 급여, 8xx 비용, 9xx 영업외", () => {
    expect(["401", "412", "451", "505", "802", "811", "848", "901", "930", "951", "931", "998", "101", "253", "375"].map((c) => plGroup(`acc:${c}`)))
      .toEqual(["sales", "sales", "cogs", "cogs", "pay", "cost", "cost", "other_in", "other_in", "other_out", "other_out", null, null, null, null]);
    expect(plOfCode("8451")).toBe("cost");
    // 번호 구간과 다른 묶음을 정한 더한 계정은 그 묶음을 따른다
    expect(plGroup("acc:1039")).toBeNull(); expect(plGroup("acc:1039", map)).toBe("cost");
    expect(accCode("acc:401")).toBe("401"); expect(accCode("asset:acc:건물")).toBeNull(); expect(plGroup("asset:acc:건물")).toBeNull();
    // 묶음 표(chart.ts)와 같은 구간을 쓴다
    for (const a of STANDARD_CHART) expect(plGroup(`acc:${a.code}`) !== null, a.code).toBe(["income", "expense"].includes(a.cls) && a.group !== "법인세등");
    expect(groupOfCode("8451")).toBe("판매비와관리비");
  });
  it("번호와 이름: 더한 계정 → 표준 계정 → 표에 없는 번호", () => {
    expect(lineAccount("acc:8451", map)).toEqual({ key: "acc:8451", code: "8451", name: "행사비", sure: true });
    expect(lineAccount("acc:811", map)).toEqual({ key: "acc:811", code: "811", name: "복리후생비", sure: true });
    expect(lineAccount("acc:777", map)).toMatchObject({ code: "777", name: "777 (표에 없음)" });
    expect(lineAccount("sales_goods", map)).toMatchObject({ code: "404", name: "부품매출", sure: true });
    expect(lineAccount("exp:이상한것", map).key).toBe("exp:기타");
    expect(accountOf("acc:abc")).toBeUndefined();
  });
  it("손익: 전산 전표와 손 전표가 한 묶음에 들고 남은 돈이 맞다", () => {
    const s = { from: "2026-07-01", to: "2026-07-31", start_on: "2026-07-01", unknown, rows: [row("sales_goods", 0, 1000), row("acc:401", 0, 300), row("acc:403", 50, 0), row("cogs", 400, 0), row("acc:451", 100, 0),
      row("acc:802", 200, 0), row("acc:8451", 30, 0), row("acc:1039", 20, 0), row("acc:901", 0, 7), row("acc:951", 9, 0), row("acc:101", 500, 0), row("acc:998", 11, 0)] };
    const p = buildPl(s, map);
    expect([p.sales, p.blocks.cogs.total, p.gross, p.blocks.pay.total, p.blocks.cost.total, p.blocks.other_in.total, p.blocks.other_out.total, p.net]).toEqual([1250, 500, 750, 200, 50, 7, 9, 498]);
    expect(p.blocks.sales.lines.map((l) => [l.label, l.code, l.amount])).toEqual([["부품과 그 밖", "404", 1000], ["상품매출 (직접 입력)", "401", 300], ["매출할인 (직접 입력)", "403", -50]]);
    expect(p.blocks.cost.lines.map((l) => [l.account, l.sure])).toEqual([["행사비", true], ["모임 회비", true]]);
    expect(plSheetRows({ ...s, ran_at: null }, map).find((r) => String(r.항목).includes("행사비"))).toMatchObject({ 계정: "8451 행사비", 합계: 30, 비고: "" });
    // 합계 잔액: 같은 번호·이름이면 한 줄로
    const t = trialRows({ rows: [row("cash", 100, 0), row("acc:101", 500, 0), row("acc:777", 0, 600)] }, map);
    expect(t).toEqual([{ code: "101", account: "현금", sure: true, dr: 600, cr: 0 }, { code: "777", account: "777 (표에 없음)", sure: true, dr: 0, cr: 600 }]);
  });
  it("전표 엑셀: 손 전표의 줄에 번호와 이름이 붙는다", () => {
    const v: GlVoucher = { id: "1", key: "manual|1", kind: "manual", grp: "trade", source: "직접 입력", origin_type: "gl_manual", origin_id: "1", d: "2026-07-10", company_id: "c", branch: null, partner: null, bizno: null, memo: "이자", vat: null, flags: [],
      lines: [{ k: "acc:951", s: "D", a: 9 }, { k: "acc:8451", s: "D", a: 1 }, { k: "acc:103", s: "C", a: 10 }], frozen: false, for_month: null, total: 10, updated_at: "", detail: null };
    expect(toVouchers([v], map)[0]).toMatchObject({ source: "직접 입력", partner: "", lines: [{ side: "차변", code: "951", account: "이자비용", amount: 9 }, { side: "차변", code: "8451", account: "행사비", amount: 1 }, { side: "대변", code: "103", account: "보통예금", amount: 10 }] });
    // 손 전표의 유형(54 불공·17 카과 …)도 매입매출 시트에 이름이 적힌다
    expect(toVouchers([{ ...v, vat: { code: "54", supply: 9, vat: 1, total: 10 } }, { ...v, key: "manual|2", vat: { code: "17", supply: 9, vat: 1, total: 10 } }], map).map((x) => x.vat?.name)).toEqual(["불공", "카과"]);
  });
  it("계정과목표: 전산 열쇠와 손 전표 열쇠가 같은 번호로 모인다", () => {
    const c = buildChart(map, [{ code: "8451", name: "행사비", grp: null, is_active: true }, { code: "1039", name: "모임 회비", grp: "판매비와관리비", is_active: false }]);
    expect(c.codeOf("acc:108")).toBe("108"); expect(c.codeOf("receivable")).toBe("108"); expect(c.keysOf("108")).toEqual(expect.arrayContaining(["acc:108", "receivable"]));
    expect(c.keysOf("404")).toEqual(["acc:404", "sales_goods"]);
    expect(c.accountOf("acc:8451")).toMatchObject({ name: "행사비", group: "판매비와관리비", custom: true });
    expect(c.list.some((a) => a.code === "1039")).toBe(false); expect(c.accountOf("acc:1039").name).toBe("모임 회비"); // 꺼 둔 계정은 고르는 목록에서만 빠진다
  });
});
