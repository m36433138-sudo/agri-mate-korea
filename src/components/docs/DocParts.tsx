import type { ReactNode } from "react";
import { Camera, FileText, X } from "lucide-react";
import { Chip } from "@/components/payroll/PayParts";
import { Switch } from "@/components/ui/switch";
import { isPdf } from "@/lib/receiptFile";
import type { DocFile, Tone } from "@/lib/documents";
import { cn } from "@/lib/utils";
import { useFileUrls } from "./docsData";

export { Card, Chip, Field, Go, Note, PayDialog as DocDialog, Tile, selectClass } from "@/components/payroll/PayParts";

export const State = ({ label, tone }: { label: string; tone: Tone }) => <Chip tone={tone}>{label}</Chip>;
/** 하나 고르기 단추 */
export const Pick = ({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) => (
  <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick} className={cn("min-h-11 rounded-xl border px-3.5 text-sm font-medium transition-colors disabled:opacity-40", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-foreground/30")}>{children}</button>
);
/** 목록 한 줄: 누르는 자리 60px */
export const RowButton = ({ title, sub, right, onClick, className }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick: () => void; className?: string }) => (
  <button type="button" onClick={onClick} className={cn("flex min-h-[60px] w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-foreground/[0.04]", className)}>
    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-semibold leading-snug [word-break:keep-all]">{title}</span>{sub && <span className="block truncate text-[13px] text-muted-foreground">{sub}</span>}</span>{right}
  </button>
);
/** 지금 몇 번째 걸음인지 */
export const Steps = ({ names, at, onPick }: { names: string[]; at: number; onPick?: (i: number) => void }) => (
  <ol className="flex items-center gap-1" aria-label={`${names.length}걸음 가운데 ${at + 1}번째`}>
    {names.map((n, i) => (
      <li key={n} className="min-w-0 flex-1"><button type="button" disabled={!onPick || i >= at} onClick={() => onPick?.(i)} aria-current={i === at ? "step" : undefined} className="block w-full min-w-0 py-1 text-left">
        <span className={cn("block h-1.5 rounded-full", i < at ? "bg-emerald-500" : i === at ? "bg-primary" : "bg-foreground/10")} />
        <span className={cn("mt-1 block truncate text-xs", i === at ? "font-bold text-foreground" : "text-muted-foreground")}>{i + 1}. {n}</span></button></li>
    ))}
  </ol>
);

/** 사진·PDF 고르기. 주민등록번호 뒷자리 확인을 누르기 전에는 넘어가지 못한다 */
export function FilePick({ files, onFiles, safe, onSafe, note }: { files: File[]; onFiles: (f: File[]) => void; safe: boolean; onSafe: (v: boolean) => void; note?: string }) {
  return (
    <div className="space-y-3">
      <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-3 text-[15px] font-semibold hover:border-primary/60">
        <Camera className="h-5 w-5" aria-hidden />{files.length ? "더 넣기" : "사진 찍기 · 파일 고르기"}
        <input type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) { onFiles([...files, ...l].slice(0, 40)); onSafe(false); } }} />
      </label>
      {files.length > 0 && (
        <ul className="space-y-1.5">{files.map((f, i) => (
          <li key={`${f.name}-${i}`} className="flex min-h-12 items-center gap-2 rounded-xl bg-foreground/[0.04] pl-3 text-sm"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0 flex-1 truncate">{i + 1}. {f.name}</span><span className="shrink-0 text-xs text-muted-foreground">{isPdf(f) ? "PDF" : "사진"}</span>
            <button type="button" aria-label={`${f.name} 빼기`} className="grid h-11 w-11 shrink-0 place-items-center text-muted-foreground" onClick={() => onFiles(files.filter((_, n) => n !== i))}><X className="h-4 w-4" /></button></li>))}</ul>
      )}
      {files.length > 0 && <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-amber-500/10 px-3.5 py-2.5 text-sm font-medium [word-break:keep-all]"><Switch checked={safe} onCheckedChange={onSafe} />주민등록번호 뒷자리가 안 보여요 (보이면 가리고 다시 찍어 주세요)</label>}
      <p className="text-xs leading-relaxed text-muted-foreground [word-break:keep-all]">{note ?? "신분증·진단서·등본은 올리지 마세요. 필요하면 보고 바로 돌려줘요."}</p>
    </div>
  );
}

/** 올려 둔 장 보기. 주소는 5분만 열린다 */
export function FileView({ files, onDrop }: { files: DocFile[]; onDrop?: (f: DocFile) => void }) {
  const { data: urls, error } = useFileUrls(files);
  if (error) return <p className="text-sm text-destructive">파일을 열지 못했어요. 다시 열어 주세요.</p>;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{files.map((f, i) => {
      const url = urls?.get(f.path);
      return (
        <li key={f.id} className="min-w-0 overflow-hidden rounded-2xl border bg-card">
          <a href={url} target="_blank" rel="noopener noreferrer" aria-disabled={!url} className="block">
            {f.mime.startsWith("image/") ? <img src={url} alt={f.name || `${i + 1}번째 장`} loading="lazy" className="h-36 w-full bg-muted object-cover" /> : <span className="grid h-36 w-full place-items-center bg-muted"><FileText className="h-9 w-9 text-muted-foreground" aria-hidden /></span>}
            <span className="block truncate px-2.5 py-2 text-xs">{i + 1}. {f.name || "이름 없음"}</span>
          </a>
          {onDrop && f.fresh && files.length > 1 && <button type="button" className="h-10 w-full border-t text-xs text-destructive" onClick={() => onDrop(f)}>이 장 빼기</button>}
        </li>);
    })}</ul>
  );
}
/** 근거 글로 가는 바깥 주소 */
export const Src = ({ url }: { url: string | null | undefined }) => (url && /^https:\/\//.test(url) ? <a href={url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap font-medium underline underline-offset-4">근거 보기</a> : null);
