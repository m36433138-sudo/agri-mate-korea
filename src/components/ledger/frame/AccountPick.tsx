import { useRef, useState, type Ref } from "react";
import { findAccounts, type Chart, type ChartAccount } from "@/lib/chart";
import { CodeHelp } from "./CodeHelp";
import { Combo } from "./Combo";

export type AccountPickProps = {
  /** useChart().chart. 읽기 전(undefined)에는 칸이 잠긴다 */
  chart: Chart | undefined;
  /** 계정 번호. 안 골랐으면 "" */
  value: string;
  /** 고르면 번호와 계정, 지우면 ("", undefined) */
  onChange: (code: string, account?: ChartAccount) => void;
  /** 고르고 Enter 를 치면 (다음 칸으로) */
  onEnter?: () => void;
  /** 고를 수 있는 계정만 남긴다 (예: 손익 계정 빼기) */
  filter?: (a: ChartAccount) => boolean;
  /** 표 안의 칸 */
  dense?: boolean;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  /** F2 나 두 번 누르기로 여는 코드도움 창을 끈다 (기본은 켬) */
  noHelp?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  className?: string;
};
/**
 * 계정 고르기: 번호나 이름을 치면 목록이 뜨고 ↑↓ 로 옮겨 Enter 로 고른다. 번호를 끝까지 치고 Tab 으로 나가도 골라진다.
 * F2 를 누르거나 칸을 두 번 누르면 코드도움 창이 뜬다 (고르면 onChange 뒤에 onEnter 로 다음 칸).
 * 글을 다 지우고 나가면 비운다. 맞는 계정이 없는 글은 되돌린다.
 */
export function AccountPick({ chart, value, onChange, filter, label = "계정과목", placeholder = "번호나 이름", noHelp, ...rest }: AccountPickProps) {
  const [help, setHelp] = useState<string | null>(null), own = useRef<HTMLInputElement | null>(null);
  const setRef = (el: HTMLInputElement | null) => { own.current = el; const r = rest.inputRef; if (typeof r === "function") r(el); else if (r) (r as { current: HTMLInputElement | null }).current = el; };
  const cur = value ? chart?.byCode.get(value) : undefined;
  const find = (q: string) => { const l = chart ? findAccounts(chart, q, 40) : []; return filter ? l.filter(filter) : l; };
  return (<>
    <Combo<ChartAccount> {...rest} inputRef={setRef} onHelp={noHelp ? undefined : (q) => setHelp(q)} label={label} placeholder={placeholder} disabled={rest.disabled || !chart}
      text={value ? `${value} ${cur?.name ?? "(표에 없음)"}` : ""} items={find} itemKey={(a) => a.code} none="맞는 계정이 없어요. 계정과목 탭에서 더할 수 있어요."
      onPick={(a) => onChange(a.code, a)} onQuery={(q) => { if (!q.trim() && value) onChange("", undefined); }}
      exact={(q, l) => { const t = q.replace(/\s/g, ""); return l.find((a) => a.code === t || a.name === t || `${a.code}${a.name}` === t) ?? (l.length === 1 ? l[0] : undefined); }}
      renderItem={(a) => <><span className="w-10 shrink-0 font-medium tabular-nums">{a.code}</span><span className="min-w-0 flex-1 truncate">{a.name}</span><span className="shrink-0 text-[11px] text-muted-foreground">{a.group}</span></>} />
    {help !== null && <CodeHelp kind="account" chart={chart} filter={filter} open query={help} onOpenChange={(o) => { if (!o) { setHelp(null); setTimeout(() => own.current?.focus(), 0); } }}
      onPick={(it) => { onChange(it.code, it.account); if (rest.onEnter) setTimeout(rest.onEnter, 0); }} />}
  </>);
}
