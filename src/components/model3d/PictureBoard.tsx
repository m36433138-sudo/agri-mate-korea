import type { PartPicture } from "@/lib/partPictures";
import { cn } from "@/lib/utils";

export type BoardItem = { key: string; name: string; hint?: string; /** 그림 구석에 적는 짧은 부호 (존디어 부위 EA, RA …) */ code?: string; picture: PartPicture | null };

/** 부위 그림 한 칸. 3D 칸과 같은 바탕이라 어두운 화면에서도 검은 부품이 보인다 */
export function PartImage({ picture, className }: { picture: PartPicture | null; className?: string }) {
  return (
    <span aria-hidden className={cn("block aspect-[4/3] w-full bg-gradient-to-b from-slate-50 to-slate-200 dark:from-slate-500 dark:to-slate-700", className)}>
      {picture && <span className="block h-full w-full bg-no-repeat" style={{ backgroundImage: `url(${picture.src})`, backgroundSize: picture.size, backgroundPosition: picture.at }} />}
    </span>
  );
}

/** 부위를 그림으로 고르는 판: 휴대폰에서 세 칸씩 */
export function PictureBoard({ label, items, onPick, className }: { label: string; items: BoardItem[]; onPick: (key: string) => void; className?: string }) {
  return (
    <ul aria-label={label} className={cn("grid grid-cols-3 gap-2", className)}>
      {items.map((i) => (
        <li key={i.key} className="min-w-0">
          <button type="button" title={i.hint} onClick={() => onPick(i.key)}
            className="group relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition-colors hover:border-primary hover:bg-primary/5 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <PartImage picture={i.picture} />
            {i.code && <span className="absolute left-1 top-1 rounded bg-background/85 px-1 text-[10px] font-bold leading-4 text-foreground shadow-sm">{i.code}</span>}
            <span className="block w-full flex-1 border-t px-2 py-2 sm:px-2.5">
              <span className="block break-keep text-[13px] font-semibold leading-snug group-hover:text-primary sm:text-sm">{i.name}</span>
              {i.hint && <span className="mt-1 hidden text-xs text-muted-foreground sm:line-clamp-2">{i.hint}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
