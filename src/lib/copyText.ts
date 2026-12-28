import { toast } from "sonner";

/** 클립보드에 넣고 알려 준다 */
export async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요"); }
}
