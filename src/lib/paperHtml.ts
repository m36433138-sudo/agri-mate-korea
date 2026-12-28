/**
 * 인수증·잔액 확인서·갚아 달라는 글처럼 글이 많은 종이의 공용 틀 (A4). 거래명세서·견적서 인쇄 모양과는 따로다.
 * 변호사가 문구를 보기 전인 종이는 draft 로 「초안」 글자가 크게 찍힌다.
 */
import type { EstimateCompany } from "@/lib/printInsuranceEstimate";

export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const wonText = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const dayText = (d: string) => { const [y, m, dd] = d.slice(0, 10).split("-").map(Number); return `${y}년 ${m}월 ${dd}일`; };

export type PaperCompany = EstimateCompany | null | undefined;
/** 직인 자리. 우리 이름으로 내는 종이에만 직인 그림을 찍는다 */
export function sealLine(c: PaperCompany, label = "") {
  return `<div class="who">${label ? `<span>${esc(label)}</span>` : ""}<b>${esc(c?.company_name || "광문농기")}</b><span>대표 ${esc(c?.ceo_name || "")}</span><em>(인)${c?.stamp_url ? `<img src="${esc(c.stamp_url)}" alt="직인">` : ""}</em></div>`;
}
export const rows = (list: [string, string | null | undefined][]) =>
  `<table class="kv">${list.filter(([, v]) => v != null).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v || " ")}</td></tr>`).join("")}</table>`;
/** 손으로 쓰는 서명 자리 */
export const signBox = (label: string, name = "") => `<div class="sign"><span>${esc(label)}</span><i>${esc(name)}</i><span>(서명 또는 인)</span></div>`;

export function paperHtml({ title, company, body, draft, foot }: { title: string; company?: PaperCompany; body: string; draft?: boolean; foot?: string }) {
  const c = company;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4;margin:18mm 16mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:"Pretendard Variable",Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#111;margin:0;font-size:13.5px;line-height:1.7;word-break:keep-all}
h1{text-align:center;font-size:26px;letter-spacing:8px;margin:4px 0 18px;font-weight:800}
h2{font-size:14px;margin:18px 0 6px;font-weight:800}
p{margin:6px 0;white-space:pre-wrap}
table{width:100%;border-collapse:collapse}
th,td{border:1px solid #9ca3af;padding:6px 9px;text-align:left;vertical-align:top}
.kv th{width:112px;background:#f3f4f6;font-weight:600}.list th{background:#f3f4f6;text-align:center;font-weight:600}
.r{text-align:right;white-space:nowrap}.c{text-align:center;white-space:nowrap}
.sum td{font-weight:800;background:#f9fafb}
.draft{border:2px solid #b91c1c;color:#b91c1c;font-weight:800;text-align:center;padding:5px 10px;margin-bottom:12px;font-size:12.5px}
.big{font-size:18px;font-weight:800}
.sign{display:flex;align-items:flex-end;gap:10px;margin-top:20px;justify-content:flex-end}.sign i{display:inline-block;min-width:170px;border-bottom:1px solid #111;text-align:center;font-style:normal;min-height:26px}
.who{display:flex;align-items:center;gap:12px;justify-content:flex-end;margin-top:22px}.who em{position:relative;font-style:normal;color:#6b7280;padding:12px}.who em img{position:absolute;left:50%;top:50%;width:56px;height:56px;transform:translate(-50%,-50%);object-fit:contain;mix-blend-mode:multiply}
.day{text-align:center;margin-top:26px;font-size:15px}
.foot{margin-top:26px;padding-top:8px;border-top:1px solid #d1d5db;font-size:11px;color:#4b5563}
tr,.sign,.who{page-break-inside:avoid}
</style></head><body>${draft ? `<div class="draft">초안 · 문구를 전문가가 확인하기 전이에요</div>` : ""}<h1>${esc(title)}</h1>${body}
<div class="foot">${[c?.company_name, c?.business_number && `사업자번호 ${c.business_number}`, c?.address, c?.phone && `전화 ${c.phone}`].filter(Boolean).map(esc).join(" · ")}${foot ? `<br>${esc(foot)}` : ""}</div></body></html>`;
}
