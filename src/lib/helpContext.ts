/**
 * 도우미(help-chat)에게 넘기는 「지금 화면」: 어느 주소인지, 열린 창에 무엇이 적혀 있는지, 입력 창이 알려 준 저장 막힘 이유.
 * 개인정보는 보내기 전에 가린다 (전화·주민번호·긴 숫자). AI는 읽기만 하고 아무것도 저장하지 않는다.
 */
import { useEffect } from "react";

export type HelpFormState = {
  /** 화면 이름 (예: 수리 이력 추가) */
  screen: string;
  /** 칸 이름 → 지금 값 (사람이 읽는 말로) */
  fields: Record<string, string | number | boolean | null | undefined>;
  /** 저장이 안 되는 이유 (화면이 계산한 것) */
  problems?: string[];
};

const forms = new Map<string, HelpFormState>();

/** 입력 창이 열려 있는 동안 상태를 알려 둔다 (닫히면 지운다) */
export function setHelpForm(id: string, state: HelpFormState | null) {
  if (state) forms.set(id, state);
  else forms.delete(id);
}
export const helpForms = () => [...forms.values()];

export function useHelpForm(id: string, state: HelpFormState | null) {
  const key = state ? JSON.stringify(state) : "";
  useEffect(() => {
    setHelpForm(id, state);
    return () => setHelpForm(id, null);
  }, [id, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ───────── 도우미 열기 (어느 화면에서든) ─────────

export const HELP_EVENT = "agrimate:help";
export type HelpOpenDetail = { question?: string; from?: string; problems?: string[] };

export function openHelp(detail: HelpOpenDetail = {}) {
  window.dispatchEvent(new CustomEvent<HelpOpenDetail>(HELP_EVENT, { detail }));
}

// ───────── 개인정보 가리기 ─────────

/** 전화번호는 뒤 4자리만, 주민·외국인번호는 전부, 계좌처럼 긴 숫자는 앞뒤만 남긴다 */
export function maskPersonal(text: string): string {
  return text
    .replace(/\b(\d{6})\s*-\s*([1-8])\d{6}\b/g, "******-*******")
    .replace(/\b(01[016789])[-\s.]?(\d{3,4})[-\s.]?(\d{4})\b/g, (_m, a, _b, c) => `${a}-****-${c}`)
    .replace(/\b0(\d{1,2})[-\s.](\d{3,4})[-\s.](\d{4})\b/g, (_m, a, _b, c) => `0${a}-****-${c}`)
    .replace(/\b\d{6}[1-8]\d{6}\b/g, "*************")
    // 계좌번호처럼 하이픈으로 셋 이상 나뉜 긴 숫자, 12자리 넘는 숫자 (부품번호 119802-55710·날짜는 그대로)
    .replace(/\b\d{2,6}(?:-\d{2,6}){2,}\b/g, (m) => (m.replace(/\D/g, "").length >= 10 ? `${m.slice(0, 3)}…${m.slice(-2)}` : m))
    .replace(/\b\d{12,}\b/g, (m) => `${m.slice(0, 3)}…${m.slice(-2)}`);
}

// ───────── 화면 읽기 ─────────

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** 열린 창(맨 위) 또는 본문에서 제목·칸·값·흐린 버튼·안내 문구를 줄로 뽑는다 (도우미 창 자신은 뺀다) */
export function screenSnapshot(doc: Document = document, maxChars = 3500): { title: string; lines: string[] } {
  const dialogs = [...doc.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')]
    .filter((d) => !d.closest("[data-help-panel]"));
  const root: HTMLElement | null = dialogs.at(-1) ?? doc.querySelector("main");
  if (!root) return { title: "", lines: [] };
  const title = clean(root.querySelector("h1, h2, [role=heading]")?.textContent);
  const lines: string[] = [];
  const seen = new Set<string>();
  const described = new Set<Element>();
  const push = (s: string) => { const t = clean(s); if (t && !seen.has(t)) { seen.add(t); lines.push(t); } };

  const valueOf = (el: Element): string => {
    if (el instanceof HTMLInputElement) {
      if (el.type === "password") return "(비밀번호)";
      if (el.type === "checkbox" || el.type === "radio") return el.checked ? "켜짐" : "꺼짐";
      return el.value ? `「${el.value}」` : `비어 있음${el.placeholder ? ` (안내: ${el.placeholder})` : ""}`;
    }
    if (el instanceof HTMLTextAreaElement) return el.value ? `「${el.value.slice(0, 200)}」` : "비어 있음";
    if (el instanceof HTMLSelectElement) return `「${clean(el.selectedOptions[0]?.textContent) || "선택 안 함"}」`;
    const checked = el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed");
    if (checked) return checked === "true" ? "켜짐" : "꺼짐";
    return `「${clean(el.textContent)}」`;
  };

  const walk = (el: Element) => {
    if (el.closest("[data-help-panel]") || (el as HTMLElement).hidden || el.getAttribute("aria-hidden") === "true") return;
    const tag = el.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "svg" || tag === "IMG") return;
    if (/^H[1-4]$/.test(tag)) { push(`## ${el.textContent}`); return; }
    if (tag === "LABEL") {
      const forId = el.getAttribute("for");
      const ctl = forId ? doc.getElementById(forId) : el.querySelector("input, textarea, select, [role=checkbox], [role=switch]");
      const text = clean(Array.from(el.childNodes).filter((n) => n.nodeType === 3 || (n as Element).tagName === "SPAN").map((n) => n.textContent).join(" ")) || clean(el.textContent);
      if (ctl) described.add(ctl);
      push(ctl ? `${text}: ${valueOf(ctl)}` : `[칸] ${text}`);
      return;
    }
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      const i = el as HTMLInputElement;
      if (i.type === "hidden" || i.type === "file" || described.has(el)) return;
      const name = i.getAttribute("aria-label") || i.getAttribute("placeholder") || i.name || "입력칸";
      push(`${name}: ${valueOf(el)}`);
      return;
    }
    if (tag === "BUTTON" || el.getAttribute("role") === "button") {
      const t = clean(el.getAttribute("aria-label") || el.textContent);
      const off = (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";
      if (t && (off || el.getAttribute("aria-pressed") === "true" || el.getAttribute("data-state") === "active")) push(`버튼 「${t}」 ${off ? "(눌리지 않음)" : "(선택됨)"}`);
      return;
    }
    if (tag === "P" || el.getAttribute("role") === "alert") {
      const t = clean(el.textContent);
      if (t && t.length <= 160) push(t);
      return;
    }
    for (const c of Array.from(el.children)) walk(c);
  };
  walk(root);

  const out: string[] = [];
  let used = 0;
  for (const l of lines) {
    const m = maskPersonal(l);
    if (used + m.length > maxChars) break;
    out.push(m); used += m.length + 1;
  }
  return { title: maskPersonal(title), lines: out };
}
