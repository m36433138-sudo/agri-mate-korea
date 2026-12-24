import { Loader2 } from "lucide-react";

export type LoadState = "loading" | "ready" | "unable" | "failed";

/** 모형을 받는 동안, 그릴 수 없을 때, 받지 못했을 때 3D 칸에 보이는 말 */
export function CanvasState({ state, onRetry }: { state: LoadState; onRetry: () => void }) {
  if (state === "loading") return <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> 모형을 받고 있어요</p>;
  if (state === "unable") return <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">이 기기나 브라우저에서는 3D를 그릴 수 없어요. 아래 도면은 그대로 볼 수 있어요.</p>;
  if (state === "failed") return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      모형을 받지 못했어요
      <button type="button" className="h-10 rounded-lg border bg-card px-4 font-medium text-foreground" onClick={onRetry}>다시 받기</button>
    </div>
  );
  return null;
}
