import { describe, expect, it, vi } from "vitest";
import { guardLinks, isUnsafeLink } from "./linkGuard";

describe("위험한 주소", () => {
  it("우리 화면 권한으로 실행되는 주소와 앱 껍데기 통로를 알아본다", () => {
    for (const h of ["javascript:alert(1)", " JavaScript:alert(1)", "/_capacitor_http_interceptor_?u=https%3A%2F%2Fexample.com", "https://cs.gwangmun.com/%5Fcapacitor_http_interceptor_?u=x", "/a/../_capacitor_https_interceptor_/x"])
      expect(isUnsafeLink(h, "https://cs.gwangmun.com/customers"), h).toBe(true);
  });
  it("평소에 쓰는 주소는 그대로 둔다", () => {
    for (const h of ["/machines/1#repair-2", "?tab=receiving", "https://drive.google.com/file/d/1/view", "tel:010-0000-0000", "sms:", "blob:https://cs.gwangmun.com/1", "data:image/png;base64,AA", "tmap://route?x=1", "", "%"])
      expect(isUnsafeLink(h, "https://cs.gwangmun.com/customers"), h).toBe(false);
  });
});

describe("누를 때 막기", () => {
  it("위험한 링크는 안 열리고 다른 링크와 버튼은 그대로 눌린다", () => {
    guardLinks(document);
    document.body.innerHTML = `<a id="bad" href="/_capacitor_http_interceptor_?u=x"><span>자료</span></a><a id="ok" href="#ok">자료</a><button>저장</button>`;
    const seen = vi.fn();
    document.body.addEventListener("click", seen);
    const click = (q: string) => document.querySelector(q)!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(click("#bad span")).toBe(false);
    expect(seen).not.toHaveBeenCalled();
    expect(click("#ok")).toBe(true);
    expect(click("button")).toBe(true);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
