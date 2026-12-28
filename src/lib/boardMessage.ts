/** 손님 안내 문자 글: 글만 만든다. 보내는 것은 사람이 휴대폰 문자 앱에서 한다. */
import type { SheetRow } from "@/types/operations";
import { dayWord, md, partsWait, type ToldWhat, type WaitNote } from "@/lib/boardJob";
import { todayKst } from "@/lib/kstDate";

export const TOLD_WHATS: ToldWhat[] = ["접수", "예상 금액", "부품", "약속 변경", "다 됨"];
export const TOLD_LABEL: Record<ToldWhat, string> = { 접수: "잘 받았어요", "예상 금액": "예상 금액", 부품: "부품 기다려요", "약속 변경": "날짜가 바뀌었어요", "다 됨": "다 됐어요" };

/** 지금 보낼 만한 글 */
export function suggestTold(row: SheetRow, notes: WaitNote[], stageReady: boolean): ToldWhat {
  if (stageReady) return "다 됨";
  if (row._quoteAmount && !row._consent && !row._machineId) return "예상 금액";
  if (partsWait(notes, todayKst()).left) return "부품";
  return row._toldWhat ? "약속 변경" : "접수";
}

const spoken = (d: string, today: string) => { const w = dayWord(d, today); return w === md(d) ? w : `${w}(${md(d).replace(/\(.*/, "")})`; };

export function messageText(what: ToldWhat, row: SheetRow, notes: WaitNote[], today = todayKst()): string {
  const name = row._machineId ? row._buyerName : row.손님성명;
  const machine = [row.기계?.replace("농업용 ", ""), row.품목].filter((x) => x && x !== "기타").join(" ") || "기계";
  const until = row._promisedOn && row._promisedOn >= today ? `${spoken(row._promisedOn, today)}까지 고쳐 놓을게요.` : "";
  const w = partsWait(notes, today);
  const body: Record<ToldWhat, string[]> = {
    접수: [`맡기신 ${machine} 잘 받았습니다.`, until || "살펴보고 다시 연락드리겠습니다."],
    "예상 금액": [`맡기신 ${machine}을(를) 살펴봤습니다.`, row._diagnosis ? `- 고칠 곳: ${row._diagnosis.trim()}` : "",
      row._quoteAmount ? `- 예상 금액: ${row._quoteAmount.toLocaleString("ko-KR")}원 (부가세 포함)` : "", "이대로 고쳐도 될지 답장 부탁드립니다. 고치다가 금액이 달라지면 먼저 여쭤 보겠습니다."],
    부품: [`맡기신 ${machine}에 들어갈 부품을 기다리고 있습니다.`, w.readyOn && w.readyOn >= today ? `부품은 ${spoken(w.readyOn, today)}에 올 예정입니다.` : "부품이 오는 대로 고치겠습니다.", until],
    "약속 변경": [`맡기신 ${machine} 수리 날짜가 바뀌어 연락드립니다.`, until || "날짜가 정해지면 다시 연락드리겠습니다.", "기다리시게 해서 죄송합니다."],
    "다 됨": [`맡기신 ${machine} 수리가 다 됐습니다.`, "편하실 때 찾아가시면 됩니다. 가져다드려야 하면 답장 주세요."],
  };
  if (row._machineId) body["다 됨"] = [`${machine} 나갈 준비가 다 됐습니다.`, "받으실 날을 답장으로 알려 주세요."];
  return [`안녕하세요${name ? `, ${name} 고객님` : ""}. 광문농기 ${row._branch}점입니다.`, ...body[what]].filter(Boolean).join("\n");
}

/** 휴대폰 문자 앱을 글까지 채워 여는 주소 (아이폰은 & 로 잇는다). 누르기 전에는 아무것도 안 나간다 */
export function smsHref(phone: string, text: string, ios = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent)): string {
  return `sms:${phone.replace(/[^\d+]/g, "")}${ios ? "&" : "?"}body=${encodeURIComponent(text)}`;
}
/** 문자를 받을 수 있는 번호 (사무실 번호는 안 된다) */
export const isMobileNo = (phone: string | null | undefined) => /^(82)?0?1[016789]\d{7,8}$/.test((phone ?? "").replace(/\D/g, ""));
