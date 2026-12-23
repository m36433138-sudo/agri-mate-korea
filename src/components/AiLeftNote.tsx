import type { AiLeft } from "@/hooks/useAiLeft";

/** 「오늘 2번 남았어요」 한 줄 */
export default function AiLeftNote({ left }: { left: AiLeft | null | undefined }) {
  if (left?.limit == null) return null;
  return left.left === 0 ? (
    <p role="alert" className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
      {left.limit === 0 ? "지금은 쓸 수 없게 막아 뒀어요." : `오늘 ${left.limit}번을 다 썼어요. 내일 다시 쓸 수 있어요.`} 부품번호·이름 검색은 그대로 쓸 수 있어요.
    </p>
  ) : (
    <p className="text-sm text-muted-foreground">오늘 <b className="text-foreground">{left.left}번</b> 남았어요 (사진 1장이 1번, 한 사람 하루 {left.limit}번)</p>
  );
}
