import { ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FilterChips } from "@/components/page/PageParts";
import { brandOf } from "@/lib/diagramModelGroup";
import { catalogLabel, seriesLabel, type Catalog } from "@/lib/diagramCatalog";
import type { Series } from "@/lib/diagramSeries";

type Book = Catalog & { manufacturer?: string | null; model_name: string | null };

/** plain: 목록 카드. 책 번호와 내려받은 달은 지저분해 보여 빼고, 도면을 열면 보인다 */
export function CatalogInfo({ book, plain }: { book: Book; plain?: boolean }) {
  const brand = brandOf(book.manufacturer);
  const series = brand === "얀마" && seriesLabel(book.model_name);
  const label = plain ? "" : catalogLabel(book);
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[10px] sm:text-xs mb-1">
      <span className={brand === "존디어" ? "text-emerald-700 dark:text-emerald-300 font-bold" : "text-primary font-semibold"}>{brand}</span>
      {series && <span className="text-muted-foreground">{series}</span>}
      {label && <span className="basis-full break-words text-muted-foreground">{label}</span>}
    </div>
  );
}

/** 묶은 계열 안에서 모델 고르기: 「YR8D」를 고르면 YR8D · YR8DA · YR8DAG를 먼저 나온 책부터 */
export function SeriesModels({ series, value, onChange }: { series: Series; value: string; onChange: (key: string) => void }) {
  if (series.choices.length < 2) return null;
  return (
    <div className="rounded-xl border bg-card px-3 py-2.5">
      <p className="mb-2 text-xs text-muted-foreground"><b className="font-semibold text-foreground">{series.label}</b> 모델 · 먼저 나온 책부터</p>
      <FilterChips wrap label={`${series.label} 모델`} className="mx-0 -mr-3 sm:mr-0 [&>*]:px-0" value={value} onChange={onChange}
        options={[{ value: "", label: "모두" }, ...series.choices.map((c) => ({ value: c.key, label: series.models.length === 1 ? c.label.slice(c.model.length + 3) : c.label }))]} />
    </div>
  );
}

/** 존디어 공식 카탈로그 바로 가기와 제조번호로 책 찾기 (제조번호 범위가 적힌 책이 있을 때만) */
export function CatalogTools({ serial, onSerial, hasRanges, deere }: {
  serial: string; onSerial: (value: string) => void; hasRanges: boolean; deere: boolean;
}) {
  const ranges = hasRanges || !!serial;
  if (!ranges && !deere) return null;
  return (
    <div className="mb-3 space-y-1.5">
      {deere && <a className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-primary" href="https://partscatalog.deere.com/jdrc/" target="_blank" rel="noopener noreferrer">
        존디어 공식 부품 카탈로그 <ExternalLink className="size-3" />
      </a>}
      {ranges && <Input type="search" aria-label="도면집 제조번호" placeholder="제조번호로 책 찾기" value={serial} onChange={e => onSerial(e.target.value)} />}
      {ranges && <p className="text-xs text-muted-foreground">제조번호를 넣으면 등록된 범위에 맞는 책만 보여요. 앞글자와 자릿수도 맞춰 주세요.</p>}
    </div>
  );
}
