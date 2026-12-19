import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** 상세 화면의 데이터가 다 그려진 다음 주소 조각(#…)의 자리로 스크롤해요. */
export function useServiceJump(ready: boolean) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (!element?.hasAttribute("data-service-target")) return;
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key, ready]);
  return hash;
}
