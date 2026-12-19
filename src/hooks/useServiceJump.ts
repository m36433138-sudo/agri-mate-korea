import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** 상세 화면의 데이터와 레이아웃이 준비된 다음 이동해요. 수리 이름이나 순번으로 대체하지 않아요. */
export function useServiceJump(ready: boolean) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(hash.slice(1));
      if (!element?.hasAttribute("data-service-target")) return;
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key, ready]);
  return hash;
}
