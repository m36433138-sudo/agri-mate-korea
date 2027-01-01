import { describe, expect, it } from "vitest";
import { buildChart } from "@/lib/chart";
import { glAccountMap, type GlVoucher } from "@/lib/glAccounts";
import { buildJournal, slipForms } from "@/lib/journalViews";
import { slipsHtml } from "./slipPrint";

const chart = buildChart(glAccountMap([]));
const v = (id: string, lines: GlVoucher["lines"]): GlVoucher => ({ id, key: id, kind: "manual", grp: "trade", source: "직접 입력", origin_type: null, origin_id: null, d: "2027-01-05", company_id: null, branch: null, partner: "고객가 <b>", bizno: null, memo: "시험", vat: null, flags: [], lines, frozen: false, for_month: null, total: 0, updated_at: "", detail: null });
const J = buildJournal(chart, [v("a", [{ k: "acc:101", s: "D", a: 1000 }, { k: "acc:401", s: "C", a: 1000 }]), v("b", [{ k: "acc:811", s: "D", a: 700 }, { k: "acc:101", s: "C", a: 700 }]), v("c", [{ k: "acc:103", s: "D", a: 500 }, { k: "acc:108", s: "C", a: 500 }]), v("d", [{ k: "acc:103", s: "D", a: 9 }, { k: "acc:108", s: "C", a: 9 }])]);
const forms = J.flatMap((x) => slipForms(x, 5, "법인가(주)"));

describe("전표 인쇄 문서", () => {
  it("입금·출금·대체 전표 양식과 결재 칸, 합계가 들어가요", () => {
    const html = slipsHtml(forms, { perPage: 3 });
    expect(html).toContain("입 금 전 표"); expect(html).toContain("출 금 전 표"); expect(html).toContain("대 체 전 표");
    expect(html.match(/class="sign"/g)).toHaveLength(4);
    expect(html).toContain("입금액"); expect(html).toContain("출금액"); expect(html).toContain("<th>차변</th><th>대변</th>");
    expect(html).toContain("법인가(주)"); expect(html).toContain("전표번호 00001");
  });
  it("한 쪽에 세 장(또는 두 장)씩 나눠요", () => {
    expect(slipsHtml(forms, { perPage: 3 }).match(/class="page"/g)).toHaveLength(2);
    expect(slipsHtml(forms, { perPage: 2 }).match(/class="page"/g)).toHaveLength(2);
    expect(slipsHtml(forms.slice(0, 3), { perPage: 2 }).match(/class="page"/g)).toHaveLength(2);
  });
  it("글은 그대로 찍히고 태그가 되지 않아요. 전표번호는 끌 수 있어요", () => {
    const html = slipsHtml(forms, { showNo: false });
    expect(html).toContain("고객가 &lt;b&gt;"); expect(html).not.toContain("전표번호");
  });
});
