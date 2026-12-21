/**
 * 홈 「알림 켜 주세요」 카드: 이 기기·이 사람의 알림 상태를 보고 무엇을 권할지 정한다.
 * 화면(PushNudge)은 이 결과만 보고 그린다. 브라우저 API는 부르는 쪽에서 읽어 넘긴다.
 */

/** 내 알림 기기 한 줄 (push_subscriptions 자기 줄) */
export type MyPushDevice = { endpoint: string; kind: string | null; user_agent: string | null; fail_count: number | null; last_error?: string | null };

export type NudgeKind =
  | "none"         // 권할 것 없음
  | "enable"       // 이 기기에서 바로 켤 수 있음
  | "broken"       // 이 기기가 등록돼 있는데 알림이 가지 않음 → 다시 켜기
  | "denied"       // 브라우저 알림이 차단됨 → 설정에서 허용
  | "ios_install"  // 아이폰: 홈 화면에 추가한 앱에서만 알림
  | "unsupported"; // 카카오톡 안 브라우저 등 알림이 안 되는 화면

export type NudgeInput = {
  /** 안드로이드 설치 앱 */
  native: boolean;
  /** 이 화면에서 알림을 켤 수 있는지 (pushSupported) */
  supported: boolean;
  /** 홈 화면에 설치한 앱으로 열렸는지 */
  standalone: boolean;
  ios: boolean;
  /** 웹 알림 권한 (안드로이드 앱이면 무시) */
  permission: "default" | "granted" | "denied" | "unknown";
  /** 휴대폰·태블릿처럼 들고 다니는 기기 */
  phone: boolean;
  /** 이 기기의 구독 주소 (없으면 null) */
  hereEndpoint: string | null;
  /** 서버에 등록된 내 기기들 */
  mine: MyPushDevice[];
};

/** 들고 다니는 기기로 등록된 줄인지 (안드로이드 앱, 휴대폰 브라우저·홈 화면 앱) */
export function isPhoneDevice(d: Pick<MyPushDevice, "kind" | "user_agent">) {
  return d.kind === "fcm" || /Android|iPhone|iPad|iPod|Mobile/i.test(d.user_agent ?? "");
}

/** 마지막 발송이 성공했거나 아직 보낸 적이 없는 기기 */
const working = (d: MyPushDevice) => (d.fail_count ?? 0) === 0;

export function nudgeKind(i: NudgeInput): NudgeKind {
  const here = i.hereEndpoint ? i.mine.find((d) => d.endpoint === i.hereEndpoint) : undefined;
  if (here) return working(here) ? "none" : "broken";
  const others = i.mine.filter((d) => d.endpoint !== i.hereEndpoint && working(d));
  // 컴퓨터: 휴대폰 등 다른 기기로 이미 받고 있으면 귀찮게 하지 않는다
  if (!i.phone && others.length > 0) return "none";
  // 휴대폰 브라우저: 같은 사람이 휴대폰 앱으로 이미 받고 있으면 그만
  if (i.phone && !i.native && others.some(isPhoneDevice)) return "none";
  if (i.native) return "enable";
  if (!i.supported) {
    if (i.ios && !i.standalone) return "ios_install";
    return i.phone ? "unsupported" : "none";
  }
  if (i.permission === "denied") return "denied";
  return "enable";
}

/** 「나중에」를 누르면 이만큼 안 보인다 */
export const SNOOZE_DAYS = 7;
export const SNOOZE_KEY = "pushNudge.snoozeUntil";

export function snoozeUntil(now: number) {
  return now + SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

export function isSnoozed(now: number, stored: string | null | undefined) {
  const t = Number(stored);
  return Number.isFinite(t) && t > now;
}

export type NudgeText = { title: string; body: string; action: string | null };

/** 카드에 쓸 말. action 이 null 이면 버튼 대신 「방법 보기」 링크만 */
/** 알림 실패 사유를 짧은 우리말로 (모르는 사유는 앞부분만 그대로). */
export function pushErrorText(err: string | null | undefined): string {
  if (!err) return "";
  const e = err.toLowerCase();
  if (/unregistered|notregistered|\b410\b|\b404\b|expired|gone/.test(e)) return "앱을 지웠거나 기기 등록이 끝났어요";
  if (/sender_id_mismatch|mismatch|invalid_argument|invalid registration|\b400\b/.test(e)) return "기기 등록 정보가 맞지 않아요";
  if (/\b401\b|\b403\b|unauthenticated|permission_denied|vapid/.test(e)) return "보내는 쪽 설정 문제예요 (관리자 확인)";
  if (/quota|\b429\b|unavailable|\b5\d\d\b|timeout|network/.test(e)) return "잠깐 보내지 못했어요";
  return err.slice(0, 60);
}

export function nudgeText(kind: NudgeKind, o: { native: boolean; phone: boolean; hasOther: boolean; lastError?: string | null }): NudgeText | null {
  switch (kind) {
    case "enable":
      if (!o.phone && !o.native) {
        return {
          title: "알림을 켜 주세요",
          body: o.hasOther
            ? "이 컴퓨터에서도 켜 두면 크롬이 열려 있을 때 알림이 와요."
            : "아직 알림을 받는 기기가 없어요. 휴대폰 앱에서 켜면 밖에서도 받고, 이 컴퓨터에서 켜면 크롬이 열려 있을 때 받아요.",
          action: "이 컴퓨터에서 켜기",
        };
      }
      return {
        title: "알림을 켜 주세요",
        body: "방문수리 배정·수리 알림·부품 조달·메신저가 휴대폰 알림창으로 와요. 앱을 닫아 두어도 받아요.",
        action: "알림 켜기",
      };
    case "broken":
      return {
        title: "이 기기로 알림이 가지 않고 있어요",
        body: `다시 켜면 대부분 해결돼요.${o.lastError ? ` (${pushErrorText(o.lastError)})` : ""}`,
        action: "다시 켜기",
      };
    case "denied":
      return {
        title: "알림이 막혀 있어요",
        body: o.phone
          ? "휴대폰 설정 → 애플리케이션 → 크롬(또는 이 앱) → 알림에서 허용한 뒤, 앱·알림 설정에서 켜 주세요."
          : "주소창 왼쪽 아이콘(사이트 정보) → 알림 → 허용으로 바꾸고 새로고침한 뒤 켜 주세요. 휴대폰 앱에서 켜 두면 밖에서도 받아요.",
        action: null,
      };
    case "ios_install":
      return {
        title: "아이폰은 앱으로 설치해야 알림이 와요",
        body: "Safari 아래쪽 공유 버튼 → 「홈 화면에 추가」 → 홈 화면의 CSGM 아이콘으로 열고 알림을 켜 주세요.",
        action: null,
      };
    case "unsupported":
      return {
        title: "이 화면에서는 알림을 받을 수 없어요",
        body: "카카오톡 안에서 열었다면 크롬(아이폰은 Safari)으로 열어 주세요. 안드로이드는 광문농기 앱을 받으면 가장 잘 와요.",
        action: null,
      };
    default:
      return null;
  }
}

/** 직원 알림 현황 한 줄 (staff_push_status) */
export type StaffPush = { user_id: string | null; name: string; team: string | null; branch: string | null; devices: number; working: number; last_success_at?: string | null; last_error?: string | null; last_error_at?: string | null };

export type PushReach = "on" | "broken" | "off";

export function pushReach(s: Pick<StaffPush, "devices" | "working"> | undefined): PushReach {
  if (!s || s.devices === 0) return "off";
  return s.working > 0 ? "on" : "broken";
}

/** 고른 이름 중 알림을 못 받는 사람 (직원 목록에 없는 이름·계정 없는 직원 포함). 현황을 아직 못 읽었으면 빈 목록 */
export function unreachableNames(names: string[], status: StaffPush[] | undefined, directory?: { name: string }[]) {
  if (!status) return [];
  return names.filter((n) => {
    const s = status.find((x) => x.name === n);
    if (s) return pushReach(s) !== "on";
    // 현황에 없음 = 계정이 없거나 목록에 없는 이름. 직원 목록에 있는 사람만 알려 준다 (직접 적은 이름은 모른다)
    return !!directory?.some((d) => d.name === n);
  });
}

/** 관리자 현황표: 안 켬 → 안 감 → 켜짐, 같은 안에서는 팀·이름 */
export function sortStaffPush(rows: StaffPush[]) {
  const rank: Record<PushReach, number> = { off: 0, broken: 1, on: 2 };
  return rows.slice().sort((a, b) => rank[pushReach(a)] - rank[pushReach(b)]
    || (a.team ?? "힣").localeCompare(b.team ?? "힣", "ko") || a.name.localeCompare(b.name, "ko"));
}
