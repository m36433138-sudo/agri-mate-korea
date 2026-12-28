/**
 * 물어보기에 넘기는 「지금 화면」: 어느 주소인지, 열린 창에 무엇이 적혀 있는지, 입력 창이 알려 준 저장 막힘 이유.
 * 개인정보는 보내기 전에 가린다 (전화·주민번호·긴 숫자). 원가표·급여 같은 화면은 이름만 보내고 글은 읽지도 않는다.
 * AI는 읽기만 하고 아무것도 저장하지 않는다.
 */
import { useEffect } from "react";
import { PRIVATE_ROUTES } from "../../supabase/functions/_shared/askShared";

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
    .replace(/\b\d{12,}\b/g, (m) => `${m.slice(0, 3)}…${m.slice(-2)}`)
    // 붙여 쓴 10~11자리 숫자(계좌 등, 전화번호는 위에서 이미 바뀜)
    .replace(/\b\d{10,11}\b/g, (m) => `${m.slice(0, 3)}…${m.slice(-2)}`);
}

/** 계좌·통장·카드번호·주민·사업자번호 칸은 모양과 상관없이 숫자를 끝 2자리만 남긴다 */
export const SENSITIVE_FIELD = /계좌|통장|은행|account|주민|카드\s*번호|사업자\s*번호|비밀/i;
export const maskDigits = (v: string) => v.replace(/\d(?=(?:\D*\d){2})/g, "*");

// ───────── 화면 읽기 ─────────

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** 글을 읽지 않는 화면인가: 원가표·급여처럼 정해 둔 주소, 또는 data-help-private 표시가 있는 화면 */
export const isPrivateScreen = (route: string, doc: Document = document) => PRIVATE_ROUTES.test(route) || !!doc.querySelector("main [data-help-private], [role=dialog] [data-help-private], [role=dialog][data-help-private]");

/** 열린 창(맨 위) 또는 본문에서 제목·칸·값·흐린 버튼·안내 문구를 줄로 뽑는다 (물어보기 창 자신은 뺀다) */
export function screenSnapshot(doc: Document = document, maxChars = 3500): { title: string; lines: string[] } {
  const dialogs = [...doc.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')]
    .filter((d) => !d.closest("[data-help-panel]"));
  const root: HTMLElement | null = dialogs.at(-1) ?? doc.querySelector("main");
  // 급여처럼 도우미에게 한 줄도 보내지 않는 화면 (창이 위에 떠 있어도 마찬가지)
  if (doc.querySelector("[data-help-private]")) return { title: "급여", lines: ["비밀 화면이라 내용은 보내지 않았어요"] };
  if (!root) return { title: "", lines: [] };
  const title = clean(root.querySelector("h1, h2, [role=heading]")?.textContent);
  const lines: string[] = [];
  const seen = new Set<string>();
  const described = new Set<Element>();
  const push = (s: string) => { const t = clean(s); if (t && !seen.has(t)) { seen.add(t); lines.push(t); } };

  // 칸 이름(라벨·aria-label·placeholder·바로 위 라벨)으로 민감한 칸인지 본다
  const fieldName = (el: Element) => [
    el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name"), el.id ? doc.querySelector(`label[for="${el.id}"]`)?.textContent : null,
    el.closest("label")?.textContent, el.parentElement?.querySelector("label")?.textContent, el.parentElement?.parentElement?.querySelector(":scope > label")?.textContent,
  ].filter(Boolean).join(" ");
  const valueOf = (el: Element): string => {
    if (el instanceof HTMLInputElement) {
      if (el.type === "password") return "(비밀번호)";
      if (el.type === "checkbox" || el.type === "radio") return el.checked ? "켜짐" : "꺼짐";
      const v = SENSITIVE_FIELD.test(fieldName(el)) ? maskDigits(el.value) : el.value;
      return v ? `「${v}」` : `비어 있음${el.placeholder ? ` (안내: ${el.placeholder})` : ""}`;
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
      const near = clean(el.parentElement?.querySelector(":scope > label")?.textContent);
      const name = i.getAttribute("aria-label") || i.getAttribute("placeholder") || near || i.name || "입력칸";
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

export type ScreenCtx = { route: string; page: string; from?: string; problems: string[]; forms: HelpFormState[]; lines: string[]; /** 글은 읽지 않고 이름만 보내는 화면 */ private?: boolean };

/** 물어보기를 여는 순간의 화면. 입력 창이 계산해 둔 저장 막힘 이유도 모은다 */
export function readScreen(route: string, d: HelpOpenDetail = {}, doc: Document = document): ScreenCtx {
  const snap = screenSnapshot(doc);
  if (isPrivateScreen(route, doc)) return { route, page: snap.title, from: d.from, problems: [], forms: [], lines: [], private: true };
  const open = helpForms();
  return {
    route, page: snap.title, from: d.from,
    problems: [...new Set([...(d.problems ?? []), ...open.flatMap((f) => f.problems ?? [])])],
    forms: open.map((f) => ({ ...f, fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, typeof v === "string" ? maskPersonal(v) : v])) })),
    lines: snap.lines,
  };
}
