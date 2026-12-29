import { branchesOf, exactRows, pickPlan, type SimilarPart, type StockRow } from "./designChange";

/** 고른 부품 한 장으로 인쇄: 창고 위치, 재고, 설계 변경 번호. 창고에서 들고 다니며 찾는 종이라 가격은 넣지 않는다 */
export type SheetPart = { code: string; name?: string | null; need?: number | null };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const BRANCHES = ["장흥", "강진"];
const TURN = { new: "새 번호", old: "옛 번호" } as const;

const STYLE = `@page{size:A4 portrait;margin:11mm 10mm}*{box-sizing:border-box}body{margin:0;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;font-size:10.5pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:5px;margin-bottom:8px}h1{font-size:15pt;margin:0}header p{margin:0;font-size:9pt;color:#444}
h2{font-size:12pt;margin:12px 0 4px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:middle}th{background:#eee;font-size:9pt}tr{break-inside:avoid}thead{display:table-header-group}
.no{width:24px;text-align:center}.box{width:26px}.box i{display:block;width:14px;height:14px;border:1.5px solid #111;margin:auto}.n{width:42px;text-align:center;font-weight:700}
.code{font-family:Consolas,monospace;font-weight:700;font-size:10.5pt;white-space:nowrap}.sub{font-size:9pt;color:#333}.loc{font-size:13pt;font-weight:800;line-height:1.15}.none{color:#888;font-size:9pt}.q{font-size:9pt}
.sim{font-size:8.5pt;line-height:1.4}.sim b{font-family:Consolas,monospace}.tag{border:1px solid #666;border-radius:3px;padding:0 3px;font-size:7.5pt}footer{margin-top:8px;font-size:8.5pt;color:#444}`;

/** view = 화면에서 보던 방법. part: 부품마다 한 줄, place: 창고마다 위치 순서로 */
export function partsSheetHtml({ title, date, parts, rows, similarOf, view = "part" }: {
  title: string; date: string; parts: SheetPart[]; rows: StockRow[]; similarOf: (code: string) => SimilarPart[]; view?: "part" | "place";
}): string {
  const need = (n?: number | null) => `<td class="n">${n ?? ""}</td>`, box = `<td class="box"><i></i></td>`;
  const at = (loc: string, qty: number) => `<div class="${loc ? "loc" : "none"}">${esc(loc || "위치 안 적음")}</div><div class="q">재고 ${qty}개</div>`;
  const near = (list: SimilarPart[]) => [...list].sort((a, b) => Number(b.total > 0) - Number(a.total > 0)).slice(0, 5).map((s) =>
    `<div><b>${esc(s.code)}</b>${s.turn ? ` <span class="tag">${TURN[s.turn]}</span>` : ""} ${s.branches.length ? s.branches.map((b) => `${esc(b.branch)} ${esc(b.loc || "위치 안 적음")} ${b.qty}개`).join(", ") : "창고에 없음"}</div>`).join("");
  let body: string;
  if (view === "place") {
    const plan = pickPlan(parts, () => rows, similarOf);
    body = plan.branches.map((b) => `<h2>${esc(b.branch)} ${b.spots.length}곳</h2><table><thead><tr><th class="box"></th><th>위치</th><th>부품번호 · 이름</th><th class="n">필요</th><th class="n">재고</th></tr></thead><tbody>${
      b.spots.map((s) => `<tr>${box}<td class="${s.loc ? "loc" : "none"}">${esc(s.loc || "위치 안 적음")}</td><td><span class="code">${esc(s.code)}</span> <span class="sub">${esc(s.name)}</span>${s.instead ? `<div class="sim">${esc(s.instead)}의 비슷한 번호 · 도면 확인</div>` : ""}</td>${need(s.need)}<td class="n">${s.qty}</td></tr>`).join("")}</tbody></table>`).join("")
      + (plan.missing.length ? `<h2>두 창고 모두 없음 ${plan.missing.length}</h2><table><tbody>${plan.missing.map((m) => `<tr>${box}<td><span class="code">${esc(m.code)}</span> <span class="sub">${esc(m.name)}</span></td>${need(m.need)}</tr>`).join("")}</tbody></table>` : "");
  } else {
    body = `<table><thead><tr><th class="no"></th><th class="box"></th><th>부품번호 · 이름</th><th class="n">필요</th>${BRANCHES.map((b) => `<th>${b}</th>`).join("")}<th>설계 변경 · 비슷한 번호</th></tr></thead><tbody>${parts.map((p, i) => {
      const own = exactRows(p.code, rows), all = branchesOf(own);
      const cell = (name: string) => { const b = all.find((x) => x.branch === name); return `<td>${b ? at(b.loc, b.qty) : `<span class="none">없음</span>`}</td>`; };
      return `<tr><td class="no">${i + 1}</td>${box}<td><div class="code">${esc(p.code)}</div><div class="sub">${esc(p.name || own[0]?.part_name || "")}</div></td>${need(p.need)}${BRANCHES.map(cell).join("")}<td class="sim">${near(similarOf(p.code))}</td></tr>`;
    }).join("")}</tbody></table>`;
  }
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body><header><h1>${esc(title)}</h1><p>${esc(date)} · ${parts.length}가지</p></header>${body}<footer>재고와 위치는 인쇄한 때의 것이에요. 설계 변경 · 비슷한 번호는 맞는 부품인지 도면에서 확인하고 쓰세요.</footer></body></html>`;
}
