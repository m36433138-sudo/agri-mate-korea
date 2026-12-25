/**
 * 직원이 적어 넣은 주소(고객 자료 링크·문서·에러코드 출처)를 누를 때의 안전장치.
 * - javascript: 주소는 우리 화면 권한으로 실행된다
 * - 「/_capacitor_…」는 안드로이드 앱 껍데기가 바깥 글을 우리 화면인 것처럼 불러오는 길이다
 *   (GHSA-rvm3-566m-v7fv). 지금 나눠 주는 앱 파일은 고쳐진 버전이고, 예전 앱 파일을 쓰는 휴대폰은 여기서 막는다.
 */
export function isUnsafeLink(href: string, base = "https://localhost/"): boolean {
  try {
    const u = new URL(href, base);
    if (u.protocol === "javascript:") return true;
    let path = u.pathname;
    try { path = decodeURIComponent(path); } catch { /* 풀 수 없는 글자는 그대로 본다 */ }
    return path.toLowerCase().includes("/_capacitor_");
  } catch {
    return false;
  }
}

/** 화면 어디서 누르든 위험한 주소는 열지 않는다 (main.tsx에서 한 번) */
export function guardLinks(doc: Document = document): void {
  const stop = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !isUnsafeLink(a.getAttribute("href") ?? "", doc.baseURI)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  doc.addEventListener("click", stop, true);
  doc.addEventListener("auxclick", stop, true);
}
