import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * 주소에 ?new=1 같은 표시가 있으면 등록 창을 연다 (업무 길잡이 「시작」이 쓴다).
 * 이미 그 화면에 있어도 열리고, 연 뒤에는 표시를 지워 새로고침 때 또 열리지 않는다.
 */
export function useOpenParam(key: string, enabled: boolean, onOpen: (value: string) => void) {
  const [params, setParams] = useSearchParams();
  const value = params.get(key);
  const cb = useRef(onOpen);
  cb.current = onOpen;
  useEffect(() => {
    if (!value || !enabled) return;
    cb.current(value);
    setParams((p) => { const n = new URLSearchParams(p); n.delete(key); return n; }, { replace: true });
  }, [value, enabled, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
