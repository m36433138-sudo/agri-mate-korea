import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import * as Popover from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

/** AccountPick·PartnerPick 이 함께 쓰는 「치면 목록이 뜨는 칸」. 화면에서 바로 쓰지 않는다 */
export type ComboProps<Item> = {
  /** 고른 값의 글 (치지 않을 때 보이는 글) */
  text: string;
  /** 친 글에 맞는 목록 */
  items: (query: string) => Item[];
  itemKey: (item: Item) => string;
  renderItem: (item: Item) => ReactNode;
  onPick: (item: Item) => void;
  /** 목록에서 고르지 않고 친 글을 그대로 쓸 때 (없으면 고르지 않은 글은 되돌린다) */
  onText?: (text: string) => void;
  /** 친 글이 바뀔 때 (서버에서 찾는 목록) */
  onQuery?: (query: string) => void;
  /** 값을 정하고 Enter 를 쳤을 때: 다음 칸으로 넘기는 데 쓴다 */
  onEnter?: () => void;
  /** 나갈 때 친 글이 딱 하나에 맞으면 그것을 고른다 */
  exact?: (query: string, items: Item[]) => Item | undefined;
  placeholder?: string;
  label: string;
  /** 표 안에 넣을 때: 테두리 없이 줄 높이에 맞춘다 */
  dense?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  loading?: boolean;
  /** 코드도움 창 열기 (F2, 칸을 두 번 누르기). 치던 글을 넘긴다 */
  onHelp?: (query: string) => void;
  /** 맞는 것이 없을 때 목록 자리에 보일 글 */
  none?: string;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  className?: string;
};
const setRef = <T,>(r: Ref<T> | undefined, v: T | null) => { if (typeof r === "function") r(v); else if (r) (r as { current: T | null }).current = v; };

export function Combo<Item>(p: ComboProps<Item>) {
  const [query, setQuery] = useState<string | null>(null), [open, setOpen] = useState(false), [at, setAt] = useState(p.onText ? -1 : 0);
  const input = useRef<HTMLInputElement | null>(null), list = useRef<HTMLUListElement>(null), id = useId();
  const items = open ? p.items(query ?? "") : [];
  const first = p.onText ? -1 : 0;
  useEffect(() => { if (open && at >= 0) list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView?.({ block: "nearest" }); }, [at, open]);
  const close = () => { setOpen(false); setQuery(null); setAt(first); };
  const pick = (it: Item) => { p.onPick(it); close(); };
  /** 친 글을 값으로: 목록에서 골랐으면 그것, 아니면 글 그대로(되는 칸만) 또는 딱 맞는 하나 */
  const settle = (useActive: boolean): boolean => {
    if (query === null) return true;
    const found = useActive && at >= 0 ? items[at] : p.exact?.(query, p.items(query));
    if (found) { pick(found); return true; }
    if (p.onText) { p.onText(query.trim()); close(); return true; }
    if (!query.trim()) { close(); return true; }
    return false;
  };
  return (
    <Popover.Root open={open && (items.length > 0 || !!p.none || !!p.loading)} onOpenChange={(o) => { if (!o) setOpen(false); }}>
      <Popover.Anchor asChild>
        <input ref={(el) => { input.current = el; setRef(p.inputRef, el); }} id={p.id} type="text" role="combobox" aria-label={p.label} aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={open && at >= 0 && items[at] ? `${id}-${at}` : undefined} aria-invalid={p.invalid || undefined} autoComplete="off" spellCheck={false} disabled={p.disabled} autoFocus={p.autoFocus}
          placeholder={p.placeholder} value={query ?? p.text}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setAt(first); p.onQuery?.(e.target.value); }}
          onFocus={(e) => e.target.select()}
          onClick={() => setOpen(true)}
          onDoubleClick={p.onHelp && !p.disabled ? () => { const t = query ?? ""; close(); p.onHelp!(t); } : undefined}
          onBlur={() => { if (!settle(false)) close(); else setOpen(false); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "F2" && p.onHelp) { e.preventDefault(); e.stopPropagation(); const t = query ?? ""; close(); p.onHelp(t); return; }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault(); e.stopPropagation();
              if (!open) { setOpen(true); return; }
              const n = items.length; if (!n) return;
              setAt((a) => (e.key === "ArrowDown" ? (a + 1) % n : a <= 0 ? n - 1 : a - 1));
            } else if (e.key === "Enter") {
              if (open || query !== null) { e.preventDefault(); e.stopPropagation(); if (settle(open)) p.onEnter?.(); }
              else if (p.onEnter) { e.preventDefault(); p.onEnter(); }
            } else if (e.key === "Escape" && (open || query !== null)) { e.preventDefault(); e.stopPropagation(); close(); }
          }}
          className={cn(
            "w-full min-w-0 bg-transparent text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            p.dense ? "h-9 rounded-none px-2.5 text-[13px] focus-visible:bg-primary/[0.06] focus-visible:[box-shadow:inset_0_0_0_2px_hsl(var(--ring))]"
              : "h-11 rounded-xl border bg-card px-3 text-base focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:rounded-[8px] md:px-2.5 md:text-[13px]",
            p.invalid && "border-destructive [box-shadow:inset_0_0_0_1px_hsl(var(--destructive))]", p.className,
          )} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content role="presentation" align="start" sideOffset={4} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => { if (e.target === input.current) e.preventDefault(); }} onMouseDown={(e) => e.preventDefault()}
          className="z-50 max-h-[min(20rem,var(--radix-popover-content-available-height))] w-[max(var(--radix-popover-trigger-width),17rem)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border bg-popover md:rounded-[10px] p-1 text-popover-foreground shadow-lg">
          <ul ref={list} id={`${id}-list`} role="listbox" aria-label={`${p.label} 목록`}>
            {items.map((it, i) => (
              <li key={p.itemKey(it)} id={`${id}-${i}`} data-at={i} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onClick={() => { pick(it); input.current?.focus(); }}
                className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm md:min-h-8 md:rounded-[6px] md:text-[13px]", i === at && "bg-primary/10 text-foreground")}>{p.renderItem(it)}</li>
            ))}
            {!items.length && <li className="px-2.5 py-2 text-[13px] text-muted-foreground">{p.loading ? "찾는 중이에요" : p.none}</li>}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
