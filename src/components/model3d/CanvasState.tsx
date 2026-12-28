import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { MODEL_PICTURES } from "@/lib/modelFiles";
import { cn } from "@/lib/utils";

export type LoadState = "loading" | "ready" | "unable" | "failed";

/** 모형을 받는 동안: 처음 화면(전체)이면 완성된 모습의 그림을 먼저 보인다. three를 부르지 않아 3D 코드를 받는 동안에도 쓴다 */
export function ModelWait({ file, className, gone }: { file?: string; className?: string; /** 3D가 나왔다: 옅어진다 */ gone?: boolean }) {
  const picture = file && MODEL_PICTURES[file];
  return (
    <div aria-hidden={gone} className={cn("absolute inset-0", gone && "pointer-events-none animate-out fade-out fill-mode-forwards duration-300 motion-reduce:hidden", className)}>
      {picture && <img src={picture} alt="" decoding="sync" className="absolute inset-x-3 bottom-2 top-12 h-[calc(100%-3.5rem)] w-[calc(100%-1.5rem)] object-contain" />}
      {!gone && <p className={cn("absolute inset-x-0 flex items-center justify-center gap-2 text-sm text-muted-foreground", picture ? "bottom-3" : "inset-y-0")}><Loader2 className="h-5 w-5 animate-spin" /> 모형을 받고 있어요</p>}
    </div>
  );
}

/** 기다리는 그림이 3D로 스며드는 시간(ms) */
const FADE = 320;
/** 모형을 받는 동안, 그릴 수 없을 때, 받지 못했을 때 3D 칸에 보이는 것 */
export function CanvasState({ state, file, onRetry }: { state: LoadState; file?: string; onRetry: () => void }) {
  // 3D가 그려지면 그림을 뚝 치우지 않고 그 위에서 옅어지게 한다 (같은 각도의 그림이다)
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (state === "loading") { setWaited(true); return; }
    const t = window.setTimeout(() => setWaited(false), FADE);
    return () => clearTimeout(t);
  }, [state]);
  if (state === "loading") return <ModelWait key="wait" file={file} />;
  if (state === "ready" && waited && file) return <ModelWait key="wait" file={file} gone />;
  if (state === "unable") return <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">이 기기나 브라우저에서는 3D를 그릴 수 없어요. 아래 도면은 그대로 볼 수 있어요.</p>;
  if (state === "failed") return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      모형을 받지 못했어요
      <button type="button" className="h-10 rounded-lg border bg-card px-4 font-medium text-foreground" onClick={onRetry}>다시 받기</button>
    </div>
  );
  return null;
}
