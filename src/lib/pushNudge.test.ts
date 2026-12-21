import { describe, expect, it } from "vitest";
import {
  isPhoneDevice, isSnoozed, nudgeKind, nudgeText, pushErrorText, pushReach, snoozeUntil, sortStaffPush, unreachableNames,
  type MyPushDevice, type NudgeInput, type StaffPush,
} from "./pushNudge";

const base: NudgeInput = { native: false, supported: true, standalone: false, ios: false, permission: "default", phone: true, hereEndpoint: null, mine: [] };
const dev = (endpoint: string, o: Partial<MyPushDevice> = {}): MyPushDevice => ({ endpoint, kind: "web", user_agent: "Mozilla/5.0 (Linux; Android 14) Chrome Mobile", fail_count: 0, ...o });

describe("nudgeKind", () => {
  it("이 기기가 등록돼 있고 잘 가면 권하지 않는다", () => {
    expect(nudgeKind({ ...base, hereEndpoint: "a", mine: [dev("a")] })).toBe("none");
  });
  it("이 기기 등록 줄이 실패 중이면 다시 켜기", () => {
    expect(nudgeKind({ ...base, hereEndpoint: "a", mine: [dev("a", { fail_count: 2 })] })).toBe("broken");
  });
  it("브라우저 구독은 있는데 서버 줄이 지워졌으면 다시 등록하도록 켜기", () => {
    expect(nudgeKind({ ...base, hereEndpoint: "a", permission: "granted", mine: [] })).toBe("enable");
  });
  it("안드로이드 앱에서 안 켰으면 켜기", () => {
    expect(nudgeKind({ ...base, native: true, permission: "unknown" })).toBe("enable");
  });
  it("컴퓨터: 다른 기기로 받고 있으면 조용히", () => {
    expect(nudgeKind({ ...base, phone: false, mine: [dev("fcm:x", { kind: "fcm", user_agent: null })] })).toBe("none");
  });
  it("컴퓨터: 받는 기기가 하나도 없으면 켜기", () => {
    expect(nudgeKind({ ...base, phone: false })).toBe("enable");
  });
  it("컴퓨터: 다른 기기가 있어도 모두 실패 중이면 켜기", () => {
    expect(nudgeKind({ ...base, phone: false, mine: [dev("fcm:x", { kind: "fcm", fail_count: 3 })] })).toBe("enable");
  });
  it("휴대폰 브라우저: 같은 사람이 휴대폰 앱으로 받고 있으면 조용히", () => {
    expect(nudgeKind({ ...base, mine: [dev("fcm:x", { kind: "fcm", user_agent: null })] })).toBe("none");
  });
  it("휴대폰 브라우저: 컴퓨터로만 받고 있으면 휴대폰도 켜라고 권한다", () => {
    expect(nudgeKind({ ...base, mine: [dev("https://pc", { user_agent: "Mozilla/5.0 (Windows NT 10.0) Chrome" })] })).toBe("enable");
  });
  it("알림이 차단돼 있으면 설정 안내", () => {
    expect(nudgeKind({ ...base, permission: "denied" })).toBe("denied");
  });
  it("아이폰 Safari(설치 전)는 홈 화면에 추가 안내", () => {
    expect(nudgeKind({ ...base, ios: true, supported: false })).toBe("ios_install");
  });
  it("휴대폰에서 알림이 안 되는 화면(카카오톡 안 등)은 다른 브라우저 안내, 컴퓨터는 조용히", () => {
    expect(nudgeKind({ ...base, supported: false })).toBe("unsupported");
    expect(nudgeKind({ ...base, supported: false, phone: false })).toBe("none");
  });
});

describe("isPhoneDevice", () => {
  it("안드로이드 앱과 휴대폰 브라우저", () => {
    expect(isPhoneDevice({ kind: "fcm", user_agent: null })).toBe(true);
    expect(isPhoneDevice({ kind: "web", user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" })).toBe(true);
    expect(isPhoneDevice({ kind: "web", user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe(false);
  });
});

describe("snooze", () => {
  it("나중에 → 7일 동안 안 보임", () => {
    const now = Date.UTC(2026, 11, 21);
    const until = String(snoozeUntil(now));
    expect(isSnoozed(now + 6 * 864e5, until)).toBe(true);
    expect(isSnoozed(now + 8 * 864e5, until)).toBe(false);
    expect(isSnoozed(now, null)).toBe(false);
    expect(isSnoozed(now, "abc")).toBe(false);
  });
});

describe("nudgeText", () => {
  it("휴대폰 켜기와 컴퓨터 켜기는 말이 다르다", () => {
    expect(nudgeText("enable", { native: false, phone: true, hasOther: false })?.action).toBe("알림 켜기");
    expect(nudgeText("enable", { native: false, phone: false, hasOther: false })?.action).toBe("이 컴퓨터에서 켜기");
    expect(nudgeText("enable", { native: false, phone: false, hasOther: false })?.body).toContain("받는 기기가 없어요");
  });
  it("안내만 하는 경우는 버튼이 없다", () => {
    expect(nudgeText("denied", { native: false, phone: true, hasOther: false })?.action).toBeNull();
    expect(nudgeText("denied", { native: false, phone: true, hasOther: false })?.body).toContain("휴대폰 설정");
    expect(nudgeText("denied", { native: false, phone: false, hasOther: false })?.body).toContain("주소창");
    expect(nudgeText("ios_install", { native: false, phone: true, hasOther: false })?.action).toBeNull();
    expect(nudgeText("none", { native: false, phone: true, hasOther: false })).toBeNull();
  });
  it("안 가는 이유를 짧게 붙인다", () => {
    expect(nudgeText("broken", { native: true, phone: true, hasOther: false, lastError: "앱이 지워졌거나 등록이 만료됐어요" })?.body).toContain("만료");
  });
});

const sp = (name: string, devices: number, working: number, team = "기사팀"): StaffPush => ({ user_id: name, name, team, branch: null, devices, working });

describe("직원 알림 현황", () => {
  it("pushReach: 기기 없음 / 모두 실패 / 받음", () => {
    expect(pushReach(undefined)).toBe("off");
    expect(pushReach({ devices: 0, working: 0 })).toBe("off");
    expect(pushReach({ devices: 2, working: 0 })).toBe("broken");
    expect(pushReach({ devices: 2, working: 1 })).toBe("on");
  });
  it("unreachableNames: 못 받는 사람만, 직접 적은 이름은 모름으로 빼고, 계정 없는 직원은 넣는다", () => {
    const status = [sp("직원A", 1, 1), sp("직원B", 0, 0), sp("직원C", 1, 0)];
    const dir = [{ name: "직원A" }, { name: "직원B" }, { name: "직원C" }, { name: "직원D" }];
    expect(unreachableNames(["직원A", "직원B", "직원C", "직원D", "외부인"], status, dir)).toEqual(["직원B", "직원C", "직원D"]);
    expect(unreachableNames(["직원B"], undefined, dir)).toEqual([]);
  });
  it("sortStaffPush: 안 켬 → 안 감 → 켜짐", () => {
    const rows = sortStaffPush([sp("직원A", 1, 1), sp("직원B", 1, 0), sp("직원C", 0, 0, "사무팀"), sp("직원D", 0, 0)]);
    expect(rows.map((r) => r.name)).toEqual(["직원D", "직원C", "직원B", "직원A"]);
  });
});

describe("pushErrorText", () => {
  it("흔한 실패 사유를 우리말로", () => {
    expect(pushErrorText("UNREGISTERED")).toBe("앱을 지웠거나 기기 등록이 끝났어요");
    expect(pushErrorText("410 Gone")).toBe("앱을 지웠거나 기기 등록이 끝났어요");
    expect(pushErrorText("SENDER_ID_MISMATCH")).toBe("기기 등록 정보가 맞지 않아요");
    expect(pushErrorText("503 UNAVAILABLE")).toBe("잠깐 보내지 못했어요");
    expect(pushErrorText("뭔가 이상함")).toBe("뭔가 이상함");
    expect(pushErrorText(null)).toBe("");
  });
});
