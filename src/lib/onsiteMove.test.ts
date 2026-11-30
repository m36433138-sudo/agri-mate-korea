import { describe, expect, it } from "vitest";
import type { SheetRow } from "@/types/operations";
import { canMoveToOnsite, onsiteDefaultsFromRow, pickCustomerByPhone } from "./onsiteMove";

const row = (o: Partial<SheetRow>): SheetRow => ({
  status_label: "입고대기", 손님성명: "윤정호", 기계: "트랙터", 품목: "YT488", 전화번호: "010-4444-5555", 주소: "장흥군 부산면", 위치: "",
  수리기사: "마성수", 손님요구사항: "유압 리프트 반응 느림", 제조번호: "YT488-1101", 입고일: "", 수리시작일: "", 수리완료일: "", 수리관료일: "",
  출고일: "", 연락여부: "", 연락사항: "", 전체완료: "", 비고: "", 입력자: "", _branch: "장흥", _rowIndex: 12, _doneCol: "P", ...o,
});

describe("작업현황판 → 방문수리", () => {
  it("손님·기계·기사·주소를 옮기고, 요구사항·위치·조달 메모·비고를 요청 내용에 모은다", () => {
    const d = onsiteDefaultsFromRow(row({ 위치: "마을회관 앞 논", 비고: "오전에만 집에 계심" }), ["유압 실린더 씰킷", " ", "필터"]);
    expect(d).toMatchObject({ category: "출장", branch: "장흥", customer_name: "윤정호", phone: "010-4444-5555", address: "장흥군 부산면",
      machine: "트랙터", model: "YT488", serial: "YT488-1101", technician: "마성수", customer_id: null });
    expect(d.detail).toBe("유압 리프트 반응 느림 · 위치: 마을회관 앞 논 · 필요 부품: 유압 실린더 씰킷, 필터 · 비고: 오전에만 집에 계심");
  });

  it("주소가 없으면 위치를 주소로 쓴다", () => {
    const d = onsiteDefaultsFromRow(row({ 주소: "", 위치: "강진 성전면 논", 손님요구사항: "" }));
    expect(d.address).toBe("강진 성전면 논");
    expect(d.detail).toBe("");
  });

  it("수리 중·끝난 기계는 옮기지 않는다", () => {
    expect(["입고대기", "수리대기", "보류"].every(canMoveToOnsite)).toBe(true);
    expect(["수리중", "수리완료", "출고대기"].some(canMoveToOnsite)).toBe(false);
  });

  it("전화번호가 같은 고객이 한 명일 때만 잇는다", () => {
    const cs = [{ id: "a", phone: "010-4444-5555" }, { id: "b", phone: "01012345678" }, { id: "c", phone: "010 1234 5678" }];
    expect(pickCustomerByPhone("01044445555", cs)?.id).toBe("a");
    expect(pickCustomerByPhone("010-1234-5678", cs)).toBeNull(); // 두 명
    expect(pickCustomerByPhone("1234", cs)).toBeNull();
  });
});
