import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFavorites, useSaveFavoriteNote, useToggleFavorite } from "@/lib/favorites";

/** ☆ 누르면 「내 고객」에 넣고 빼기 */
export function FavoriteStar({ customerId, className, size = "md" }: { customerId: string; className?: string; size?: "sm" | "md" }) {
  const { data: favs = [] } = useFavorites();
  const toggle = useToggleFavorite();
  const on = favs.some((f) => f.customer_id === customerId);
  return (
    <button type="button" aria-pressed={on} aria-label={on ? "내 고객에서 빼기" : "내 고객으로 관리"} title={on ? "내 고객에서 빼기" : "내 고객으로 관리"}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle.mutate({ customerId, on: !on }); }}
      className={cn("inline-flex items-center justify-center rounded-full transition-colors hover:bg-amber-500/10", size === "sm" ? "h-8 w-8" : "h-11 w-11 border", className)}>
      <Star className={cn(size === "sm" ? "h-4 w-4" : "h-5 w-5", on ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} />
    </button>
  );
}

/** 내 고객이면: 나만 보는 관리 메모 (예: 다음 달 이앙기 교체 상담) */
export function FavoriteNote({ customerId }: { customerId: string }) {
  const { data: favs = [] } = useFavorites();
  const save = useSaveFavoriteNote();
  const fav = favs.find((f) => f.customer_id === customerId);
  const [text, setText] = useState(fav?.note ?? "");
  useEffect(() => setText(fav?.note ?? ""), [fav?.note]);
  if (!fav) return null;
  const dirty = text !== (fav.note ?? "");
  return (
    <div className="mt-3 flex items-center gap-2 rounded-2xl bg-amber-500/10 px-3 py-2">
      <Star className="h-4 w-4 fill-amber-400 text-amber-500 shrink-0" />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="내 관리 메모 (나만 보여요) — 예: 다음 달 이앙기 교체 상담"
        className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
      {dirty && <button type="button" className="text-sm font-semibold text-primary shrink-0" onClick={() => save.mutate({ customerId, note: text })}>저장</button>}
    </div>
  );
}
