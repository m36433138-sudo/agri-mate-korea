import { VAT_MODES, type VatMode } from "@/lib/purchases";
import { cn } from "@/lib/utils";

/** 부가세 포함 / 별도 / 면세 / 영세율 고르기 (매입 등록, 지출 영수증 확인) */
export default function VatModeChips({ value, onChange, label }: { value: VatMode; onChange: (m: VatMode) => void; label: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="부가세 구분">
        {VAT_MODES.map((m) => (
          <button key={m.value} type="button" role="radio" aria-checked={value === m.value} onClick={() => onChange(m.value)}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition-colors", value === m.value ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted")}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{VAT_MODES.find((m) => m.value === value)!.hint}</p>
    </div>
  );
}
