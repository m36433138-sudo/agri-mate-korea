/**
 * 같은 저장을 두 번 눌러도 한 번만 들어가게 하는 저장 열쇠 (migration 0156, DB 의 save_keys).
 * 새로 넣는 창: 창을 연 동안 열쇠가 하나라, 인터넷이 끊겨 답을 못 받고 다시 눌러도 처음 것이 돌아온다.
 * 고치는 창: 내용이 달라지면 새 저장이므로 내용마다 열쇠를 새로 만든다.
 */
import { useEffect, useRef } from "react";

/** crypto.randomUUID 는 https 에서만 있다: 없으면 난수로 같은 모양을 만든다 */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 내용이 그대로면 같은 열쇠, 달라지면 새 열쇠. 저장이 끝나면 done(): 다음에 같은 내용을 또 저장하는 것은 새 저장이다 */
export function keyPerContent() {
  let last: { body: string; key: string } | null = null;
  const keyOf = (payload: unknown): string => {
    const body = JSON.stringify(payload);
    if (last?.body !== body) last = { body, key: newKey() };
    return last.key;
  };
  return Object.assign(keyOf, { done: () => { last = null; } });
}

/** 새로 넣는 창의 열쇠. open 이 켜질 때마다 새로 만든다. 저장이 끝나도 창이 안 닫히는 화면은 renew() */
export function useSaveKey(open: boolean) {
  const key = useRef<string>("");
  useEffect(() => { if (open) key.current = newKey(); }, [open]);
  return { get: () => (key.current ||= newKey()), renew: () => { key.current = newKey(); } };
}
/** 고치는 창의 열쇠 */
export function useEditKey() {
  const f = useRef<ReturnType<typeof keyPerContent>>();
  return (f.current ??= keyPerContent());
}

const OFFLINE = /failed to fetch|load failed|networkerror|network request failed|fetch failed|timeout|timed out|abort/i;
export const isOffline = (e: unknown) => OFFLINE.test(e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));
/** 답을 못 받았을 때 「못 했어요」라고 잘라 말하지 않는다 */
export const saveErrorTitle = (e: unknown, title = "저장하지 못했어요") => (isOffline(e) ? "인터넷이 끊겼어요" : title);
/** 답을 못 받은 저장은 들어갔는지 알 수 없다. 열쇠가 있으니 다시 눌러도 된다고 알려 준다 */
export function saveErrorText(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof (e as { message?: unknown })?.message === "string" ? (e as { message: string }).message : String(e);
  return OFFLINE.test(m) ? "저장됐는지 확인하지 못했어요. 이 창을 닫지 말고 저장을 다시 눌러 주세요. 두 번 들어가지 않아요." : m;
}

export type StockLeft = { branch: string; part_code: string; part_name: string; quantity: number };
export type MissingCode = { branch: string; part_code: string };
export type SavedRepair = {
  id: string; posted: boolean; negatives: StockLeft[]; missing: MissingCode[]; code_error: string | null;
  /** 방문 건과 이었는지 (방문 건이 없으면 null) */ visit_linked: boolean | null; replayed?: boolean;
};
export const negativeText = (n: StockLeft[]) => `다음 부품의 재고가 마이너스입니다:\n${n.map((x) => `[${x.branch}] ${x.part_code} ${x.part_name} (${x.quantity})`).join("\n")}`;
/** 재고 목록에 없는 번호는 팔거나 써도 재고 숫자가 안 바뀐다 */
export const missingText = (m: MissingCode[]) => {
  const codes = m.map((x) => `${x.part_code}(${x.branch})`);
  return `재고에 없는 번호 ${m.length}가지는 재고 숫자가 안 바뀌었어요: ${codes.slice(0, 4).join(", ")}${codes.length > 4 ? ` 외 ${codes.length - 4}가지` : ""}`;
};
