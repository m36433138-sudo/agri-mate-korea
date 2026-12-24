import { useEffect, useRef } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";

export type RelatedSheet = { key: string; sheet: Diagram; /** 그림 번호 */ no: string; name: string; /** 다른 묶음의 도면이면 그 묶음 이름 */ place?: string; /** 7조, G형처럼 한 사양에만 쓰는 도면 */ spec?: string; on?: boolean; open: () => void };

/** 누른 부품과 관련된 도면들: 작은 그림을 옆으로 넘겨 보고, 누르면 아래에 크게 나온다 */
export function RelatedSheets({ title, items }: { title: string; items: RelatedSheet[] }) {
  const thumb = useDiagramThumbUrls(items.flatMap((i) => i.sheet.image_path ?? []));
  const box = useRef<HTMLUListElement>(null), on = items.find((i) => i.on)?.key;
  // 3D에서 누른 도면이 옆으로 넘겨야 보이는 자리에 있으면 그리로 옮긴다
  useEffect(() => {
    const ul = box.current, li = ul?.querySelector<HTMLElement>("[data-on=true]");
    if (ul && li) ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.clientWidth) / 2, behavior: "smooth" });
  }, [on]);
  if (!items.length) return null;
  return (
    <section aria-label={title}>
      <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">{title} <span className="font-normal tabular-nums">{items.length}장</span></h3>
      <ul ref={box} className="relative -mx-3 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-3 pb-1.5">
        {items.map((i) => {
          const url = thumb(i.sheet.image_path);
          return (
            <li key={i.key} data-on={!!i.on} className="w-[7.25rem] shrink-0 snap-start">
              <button type="button" onClick={i.open} aria-pressed={!!i.on} title={`Fig.${i.no} ${i.name}`}
                className={cn("flex h-full w-full flex-col overflow-hidden rounded-lg border bg-background text-left hover:border-primary/60", i.on && "border-primary ring-2 ring-primary/40")}>
                <span className="flex h-[4.75rem] w-full items-center justify-center bg-white">
                  {url ? <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain p-0.5" /> : url === null ? <ImageOff className="h-4 w-4 text-slate-400" /> : <span className="h-full w-full animate-pulse bg-slate-100" />}
                </span>
                <span className="block w-full px-1.5 py-1 text-[11px] leading-tight">
                  <b className="font-semibold tabular-nums">{i.no}</b>{i.spec && <b className="ml-1 rounded bg-amber-500/15 px-1 font-semibold text-amber-700 dark:text-amber-300">{i.spec}</b>} <span className="line-clamp-2 break-keep">{i.name}</span>
                  {i.place && <span className="mt-0.5 block truncate text-muted-foreground">{i.place}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
