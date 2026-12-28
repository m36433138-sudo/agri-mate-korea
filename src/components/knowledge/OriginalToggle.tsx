import { cn } from "@/lib/utils";

/** 선명하게 다시 그린 쪽에서 스캔한 원래 그림으로 바꿔 보기 */
export function OriginalToggle({ on, onChange, className }: { on: boolean; onChange: (on: boolean) => void; className?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} title={on ? "선명하게 다시 그린 그림으로 보기" : "스캔한 원래 그림으로 보기"}
      className={cn("h-9 shrink-0 rounded-full border px-3 text-[13px] font-medium", on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground", className)}>
      원본
    </button>
  );
}
