import { Receipt } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BillOption } from "@/lib/billCustomer";

/**
 * 수리비를 누구 장부에 적을지 (기계 주인 / 이어진 법인·가족). 후보가 하나면 보이지 않는다.
 * 기계는 주인에게 그대로 두고 계산만 따로 할 때 쓴다.
 */
export function BillCustomerPicker({ options, value, onChange, className }: {
  options: BillOption[];
  value: string | null;
  onChange: (id: string) => void;
  className?: string;
}) {
  if (options.length < 2) return null;
  const owner = options.find((o) => o.owner) ?? options[0];
  const picked = options.find((o) => o.id === value) ?? owner;
  return (
    <div className={cn("mt-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-2.5 space-y-1.5", className)}>
      <p className="text-xs font-semibold flex items-center gap-1.5">
        <Receipt className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />수리비 청구(계산)
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="수리비 청구 고객">
        {options.map((o) => {
          const on = o.id === picked.id;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(o.id)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm transition-colors text-left",
                on ? "border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-600" : "bg-background hover:bg-accent",
              )}
            >
              <span className="font-medium">{o.name}</span>
              <span className={cn("ml-1 text-[11px]", on ? "text-white/85" : "text-muted-foreground")}>{o.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {picked.owner
          ? `기계 주인 ${owner.name} 님 장부에 적어요. 법인·가족이 따로 계산하면 바꿔 주세요.`
          : `기계는 ${owner.name} 님 것으로 그대로 두고, 수리비만 ${picked.name} 장부에 적어요.`}
      </p>
    </div>
  );
}

/** 목록에서 기계 주인이 아닌 고객에게 청구한 수리 표시 */
export function BillTag({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300", className)}>
      <Receipt className="h-3 w-3" />청구: {name}
    </span>
  );
}
