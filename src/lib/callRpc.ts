import { supabase } from "@/integrations/supabase/client";

/** DB 함수가 거절할 때의 오류. hint 는 SQL 의 USING HINT (예: flow_changed, accounting_closed) */
export class RpcError extends Error {
  constructor(message: string, readonly hint: string | null, readonly code: string | null) { super(message); this.name = "RpcError"; }
}

/**
 * 타입 표(types.ts)에 아직 없는 새 DB 함수 부르기. 거절되면 RpcError 를 던져 화면이 그 글을 그대로 보여 준다.
 * 줄이 많은 결과(1,000줄 넘게)는 잘리므로 json 하나로 돌려주는 함수에만 쓴다.
 */
export async function callRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw new RpcError(error.message, error.hint ?? null, error.code ?? null);
  return data as T;
}
export const isHint = (e: unknown, hint: string): boolean => e instanceof RpcError && !!e.hint && e.hint.startsWith(hint);
