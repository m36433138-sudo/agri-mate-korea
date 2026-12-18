import { ExternalLink, BookOpen } from "lucide-react";
import { Input } from "@/components/ui/input";
import { brandOf } from "@/lib/diagramModelGroup";
import { catalogLabel, seriesLabel, type Catalog } from "@/lib/diagramCatalog";

type Book = Catalog & { manufacturer?: string | null; model_name: string | null };

export function CatalogInfo({ book }: { book: Book }) {
  const brand = brandOf(book.manufacturer);
  const series = brand === "얀마" && seriesLabel(book.model_name);
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[10px] sm:text-xs mb-1">
      <span className={brand === "존디어" ? "text-emerald-700 dark:text-emerald-300 font-bold" : "text-primary font-semibold"}>{brand}</span>
      {series && <span className="text-muted-foreground">{series}</span>}
      {catalogLabel(book) && <span className="basis-full break-words text-muted-foreground">{catalogLabel(book)}</span>}
    </div>
  );
}

export function CatalogTools({ editions, edition, onEdition, serial, onSerial, hasRanges, deere }: {
  editions: string[]; edition: string; onEdition: (value: string) => void;
  serial: string; onSerial: (value: string) => void; hasRanges: boolean; deere: boolean;
}) {
  if (!editions.some(Boolean) && !edition && !hasRanges && !serial && !deere) return null;
  return (
    <div className="rounded-xl border p-3 mb-3 space-y-2 bg-card">
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        <BookOpen className="w-4 h-4 text-primary" /> 도면집 찾기
        {deere && <a className="ml-auto inline-flex gap-1 text-primary items-center" href="https://partscatalog.deere.com/jdrc/" target="_blank" rel="noopener noreferrer">
          존디어 공식 부품 카탈로그 <ExternalLink className="size-3" />
        </a>}
      </div>
      <div className="flex flex-wrap gap-2">
        {(editions.some(Boolean) || edition) && (
          <select className="h-10 rounded-md border bg-background px-2 text-sm min-w-0 max-w-full flex-1 basis-56" aria-label="도면집 판본" value={edition} onChange={e => onEdition(e.target.value)}>
            <option value="">모든 판본</option>
            {editions.map(v => <option key={v} value={"=" + v}>{v || "판본 미지정"}</option>)}
          </select>
        )}
        {(hasRanges || serial) && <Input type="search" aria-label="도면집 제조번호" className="min-w-0 flex-1 basis-48" placeholder="제조번호로 책 찾기" value={serial} onChange={e => onSerial(e.target.value)} />}
      </div>
      {(hasRanges || serial) && <p className="text-xs text-muted-foreground">제조번호를 넣으면 등록된 범위에 맞는 책만 보여요. 앞글자와 자릿수도 맞춰 주세요.</p>}
    </div>
  );
}
