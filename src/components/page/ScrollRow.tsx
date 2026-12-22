import { useCallback, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * 옆으로 밀리는 한 줄(탭·칩). 고른 것이 늘 보이게 가운데로 옮기고, 더 있는 쪽 끝을 흐리게 해서 이어진다는 걸 알린다.
 * 고른 칸에는 data-active="true"를 붙인다.
 */
export function ScrollRow({ activeKey, className, children, ...rest }: { activeKey: string } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdge((p) => (p.l === l && p.r === r ? p : { l, r }));
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    const on = el?.querySelector<HTMLElement>('[data-active="true"]');
    if (el && on && el.scrollWidth > el.clientWidth) {
      const box = el.getBoundingClientRect(), me = on.getBoundingClientRect();
      el.scrollLeft += me.left - box.left - (el.clientWidth - me.width) / 2;
    }
    measure();
  }, [activeKey, measure]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ob = new ResizeObserver(measure);
    ob.observe(el);
    return () => ob.disconnect();
  }, [measure]);
  const mask = edge.l || edge.r
    ? `linear-gradient(to right, ${edge.l ? "transparent, #000 28px" : "#000"}, ${edge.r ? "#000 calc(100% - 28px), transparent" : "#000"})`
    : undefined;
  return (
    <div ref={ref} onScroll={measure} className={cn("no-scrollbar flex min-w-0 overflow-x-auto", className)}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined} {...rest}>
      {children}
    </div>
  );
}
