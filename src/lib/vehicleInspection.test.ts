import { checkVehicle, matchesVehicleFilter, sortVehicles } from "@/lib/vehicleInspection";
import { describe, expect, it } from "vitest";
import {
  addMonths, alertStage, inInspectionWindow, inspectionAlertMessage, inspectionStatus, localToday, needsAttention,
  nextDueBase, stageLabel, suggestNextDue, vehicleLabel,
} from "./vehicleInspection";

describe("정기검사 상태", () => {
  const due = "2027-01-15";
  it("만료일 기준으로 나눈다: 기간 전 · 받을 수 있음 · D-30 안 · 만료 지남 · 기간 지남", () => {
    expect(inspectionStatus(null, "2026-12-03").tone).toBe("none");
    expect(inspectionStatus(due, "2026-10-01")).toMatchObject({ tone: "later", windowStart: "2026-10-17", windowEnd: "2027-02-15" });
    expect(inspectionStatus(due, "2026-12-03")).toMatchObject({ tone: "window", days: 43 });
    expect(inspectionStatus(due, "2026-12-16")).toMatchObject({ tone: "soon", days: 30, title: "정기검사 D-30" });
    expect(inspectionStatus(due, "2027-01-15").title).toBe("오늘이 정기검사 만료일");
    expect(inspectionStatus(due, "2027-01-20")).toMatchObject({ tone: "expired", title: "정기검사 만료 5일 지남", detail: "2/15까지 26일 남았어요 · 지나면 과태료" });
    expect(inspectionStatus(due, "2027-02-15")).toMatchObject({ tone: "expired", detail: "오늘까지 검사받아야 과태료가 없어요" });
    expect(inspectionStatus(due, "2027-02-16")).toMatchObject({ tone: "late", title: "정기검사 기간 1일 지남" });
  });

  it("알림 단계: D-30, D-7, 만료일, 마지막 주, 그 뒤 매주 (DB 함수와 같아야 한다)", () => {
    const at = (today: string) => alertStage(due, today);
    expect(at("2026-12-15")).toBeNull(); // D-31
    expect(at("2026-12-16")).toBe("d30");
    expect(at("2027-01-07")).toBe("d30"); // D-8
    expect(at("2027-01-08")).toBe("d7");
    expect(at("2027-01-14")).toBe("d7");
    expect(at("2027-01-15")).toBe("d0");
    expect(at("2027-02-07")).toBe("d0"); // 만료 23일 뒤
    expect(at("2027-02-08")).toBe("last"); // 24일 뒤
    expect(at("2027-02-15")).toBe("last"); // 31일 뒤 (기간 마지막 날)
    expect(at("2027-02-16")).toBe("late0");
    expect(at("2027-02-22")).toBe("late0");
    expect(at("2027-02-23")).toBe("late1");
  });

  it("새 만료일 추천: 기간 안이면 종전 만료일 + 주기, 늦었으면 검사일 + 주기", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(suggestNextDue("2027-01-15", "2026-12-20", 24)).toBe("2029-01-15");
    expect(suggestNextDue("2027-01-15", "2027-02-10", 12)).toBe("2028-01-15");
    expect(suggestNextDue("2027-01-15", "2027-03-02", 12)).toBe("2028-03-02");
    expect(suggestNextDue(null, "2026-12-03", null)).toBe("2027-12-03");
  });

  it("알림 문구", () => {
    const r = { vehicle_id: "v1", name: "포터", plate_number: "12가3456", due, days: 7, stage: "d7" };
    expect(inspectionAlertMessage(r)).toMatchObject({ title: "🚗 포터(12가3456) 정기검사 D-7", url: "/assets?tab=vehicles", tag: "vehicle-inspection-v1" });
    expect(inspectionAlertMessage({ ...r, days: 0 }).title).toBe("🚗 포터(12가3456) 오늘 정기검사 만료");
    expect(inspectionAlertMessage({ ...r, days: -10 }).body).toBe("2/15까지 21일 남았어요. 이 날이 지나면 과태료가 붙어요.");
    expect(inspectionAlertMessage({ ...r, days: -40 }).title).toBe("⚠️ 포터(12가3456) 정기검사 기간 지남");
  });

  it("검사 기간 경계: 만료일 전 90일 ~ 뒤 31일", () => {
    expect(inInspectionWindow(due, "2026-10-16")).toBe(false);
    expect(inInspectionWindow(due, "2026-10-17")).toBe(true);
    expect(inInspectionWindow(due, "2027-02-15")).toBe(true);
    expect(inInspectionWindow(due, "2027-02-16")).toBe(false);
    expect(inInspectionWindow(null, "2027-01-01")).toBe(false);
    expect(nextDueBase(due, "2026-11-01")).toBe(due);
    expect(nextDueBase(due, "2027-03-01")).toBe("2027-03-01");
  });

  it("화면 보조: 단계 이름·오늘 날짜·차량 이름·안내 대상", () => {
    expect(stageLabel("d30")).toBe("D-30");
    expect(stageLabel("d0")).toBe("만료일");
    expect(stageLabel("last")).toBe("마지막 주");
    expect(stageLabel("late3")).toBe("기간 지남");
    expect(localToday(new Date(2026, 11, 3, 23, 59))).toBe("2026-12-03");
    expect(vehicleLabel({ name: "포터", plate_number: null })).toBe("포터");
    expect(vehicleLabel({ name: "포터", plate_number: "12가3456" })).toBe("포터(12가3456)");
    expect(needsAttention(inspectionStatus(due, "2026-12-15").tone)).toBe(false); // D-31
    expect(needsAttention(inspectionStatus(due, "2026-12-16").tone)).toBe(true); // D-30
    expect(needsAttention(inspectionStatus(due, "2027-03-01").tone)).toBe(true);
  });

  it("차량 목록: 검사할 차·올해 받은 차·순서", () => {
    const car = (inspection_due: string | null, status = "사용중") => ({ status, inspection_due });
    const today = "2026-12-29";
    expect(checkVehicle(car("2027-02-02"), [], today)).toMatchObject({ todo: true, pill: "D-35", line: "2027.02.02까지", doneOn: null });
    expect(checkVehicle(car("2027-04-05"), [], today).todo).toBe(false); // 97일 남음
    expect(checkVehicle(car("2028-02-02"), ["2025-01-20", "2026-01-20"], today)).toMatchObject({ todo: false, doneOn: "2026-01-20", doneThisYear: true });
    expect(checkVehicle(car("2026-12-20"), ["2025-01-20"], today)).toMatchObject({ todo: true, pill: "9일 지남", doneThisYear: false });
    expect(checkVehicle(car(null), [], today)).toMatchObject({ todo: true, pill: "날짜 없음" });
    expect(checkVehicle(car("2026-12-20", "매각"), [], today)).toMatchObject({ todo: false, pill: "매각" });
    expect(matchesVehicleFilter(checkVehicle(car("2027-02-02"), [], today), "todo")).toBe(true);
    expect(matchesVehicleFilter(checkVehicle(car("2027-02-02"), [], today), "done")).toBe(false);
    expect(sortVehicles([car("2026-01-01", "폐차"), car(null), car("2028-01-01"), car("2027-01-01")]).map((v) => v.inspection_due)).toEqual(["2027-01-01", "2028-01-01", null, "2026-01-01"]);
  });
});
