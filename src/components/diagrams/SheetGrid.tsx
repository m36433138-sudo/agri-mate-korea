import { useEffect, useMemo, useRef, useState } from "react";
import { SheetSize } from "@/components/diagrams/SheetSize";
import { useSheetCols } from "@/components/diagrams/sheetCols";
import DiagramThumb from "@/components/diagrams/DiagramThumb";
import { useCart } from "@/lib/partOrderCart";
import { ShowMore } from "@/components/page/PageParts";
import { useDiagramThumbUrls, type Diagram } from "@/hooks/useDiagrams";
import { sheetName } from "@/lib/diagramBook";
import { jdSheetName } from "@/lib/jdParts";
import { cn } from "@/lib/utils";

const PAGE = 30;

/** 도면 작은 그림들: 많으면 30장씩 더 보인다. of가 바뀌면 처음부터 */
export function SheetGrid({ of, sheets, onOpen, className }: { of: string; sheets: Diagram[]; onOpen: (d: Diagram) => void; className?: string }) {
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [of]);
  const cart = useCart(), { wide, big, style } = useSheetCols(), grid = useRef<HTMLUListElement>(null);
  const now = useMemo(() => sheets.slice(0, shown), [sheets, shown]);
  const thumbOf = useDiagramThumbUrls(useMemo(() => now.map((d) => d.image_path), [now]));
  return (
    <div className="space-y-2">
      {!wide && sheets.length > 1 && <SheetSize grid={grid} lift={cart.length > 0} />}
      <ul ref={grid} className={cn("grid grid-cols-3 gap-2", className)} style={wide ? undefined : style}>
        {now.map((d) => (
          <li key={d.id} className="min-w-0">
            <button type="button" onClick={() => onOpen(d)} className="flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left hover:border-primary active:bg-muted">
              <DiagramThumb diagram={d} thumb={thumbOf(d.image_path)} />
              <span className="block px-1.5 py-1.5"><span className={cn("line-clamp-2 font-medium leading-tight sm:text-xs", big ? "text-sm" : "text-[11px]")} title={d.title}>{jdSheetName(d) ?? (sheetName(d) || d.title)}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <ShowMore shown={shown} total={sheets.length} onMore={() => setShown((n) => n + PAGE)} />
    </div>
  );
}
