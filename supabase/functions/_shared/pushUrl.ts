/** 알림을 눌렀을 때 여는 주소는 우리 화면만 (「//다른곳」 은 바깥 주소다). 휴대폰으로 보내는 주소는 알림 서버만. */
export const inAppUrl = (url: string): string => (/^\/(?![/\\])/.test(url) ? url : "/");

/** 브라우저 회사의 알림 서버 (DB 의 _push_endpoint_ok 와 같은 목록) */
const PUSH_HOST = /^(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/;
export function isPushEndpoint(endpoint: string): boolean {
  try { const u = new URL(endpoint); return u.protocol === "https:" && !u.port && !u.username && PUSH_HOST.test(u.hostname); } catch { return false; }
}
