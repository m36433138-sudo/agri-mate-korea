import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { changeLines, formatValue } from "./audit";

describe("변경 기록 글", () => {
  it("수정은 칸: 전 → 후, 숨길 칸은 뺀다", () => {
    expect(changeLines({ action: "수정", changed: { phone: [null, "010-1234"], quantity: [3, 5], lat: [1, 2] } }))
      .toEqual(["전화: (빈칸) → 010-1234", "수량: 3 → 5"]);
  });
  it("월급·시급은 바뀐 사실만 (옛 기록의 금액도 안 보인다)", () => {
    expect(changeLines({ action: "수정", table_name: "employees", changed: { salary: "바뀜", overtime_hourly_rate: [100, 200], team: [null, "기사팀"] } }))
      .toEqual(["월급: 바뀜 (금액은 남기지 않아요)", "초과근무 시급: 바뀜 (금액은 남기지 않아요)", "팀: (빈칸) → 기사팀"]);
  });
  it("등록·삭제는 대표 칸만", () => {
    expect(changeLines({ action: "삭제", changed: { id: "x", name: "홍길동", phone: "010", address: "장흥" } })).toEqual(["이름: 홍길동"]);
  });
  it("같은 칸 이름도 표에 맞는 이름으로 (대출 nickname ≠ 통장 이름)", () => {
    expect(changeLines({ action: "수정", table_name: "loans", changed: { nickname: ["가", "나"], maturity_date: ["2027-03-18", "2028-03-18"] } }))
      .toEqual(["대출 이름: 가 → 나", "만기: 2027-03-18 → 2028-03-18"]);
    expect(changeLines({ action: "수정", changed: { nickname: ["가", "나"] } })).toEqual(["통장 이름: 가 → 나"]);
  });
  it("값 보기", () => {
    expect(formatValue(true)).toBe("예");
    expect(formatValue(1500000)).toBe("1,500,000");
    expect(formatValue("8b0e1a2c-1111-2222-3333-444455556666")).toBe("(연결 변경)");
  });
});
