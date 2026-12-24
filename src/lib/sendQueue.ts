/**
 * 만드는 일은 하나씩 하면서, 다 만든 것을 보내는 일은 몇 개까지 같이 한다 (도면·사진 올리기).
 * 하나가 실패하면 그 뒤로는 새로 보내지 않고, 처음 난 오류를 add나 done에서 던진다.
 */
export function sendQueue(most: number) {
  const going = new Set<Promise<void>>();
  let failed: { error: unknown } | null = null;
  const settle = async () => { while (going.size) await Promise.race(going); };
  return {
    /** 자리가 나면 보내기 시작하고 바로 돌아온다 */
    async add(work: () => Promise<void>): Promise<void> {
      while (going.size >= most && !failed) await Promise.race(going);
      if (failed) throw failed.error;
      const p: Promise<void> = work().catch((error) => { failed ??= { error }; }).finally(() => { going.delete(p); });
      going.add(p);
    },
    /** 보내던 것이 모두 끝날 때까지 기다린다 (오류를 던지지 않는다) */
    settle,
    /** 모두 끝날 때까지 기다리고, 실패가 있었으면 던진다 */
    async done(): Promise<void> { await settle(); if (failed) throw failed.error; },
  };
}
