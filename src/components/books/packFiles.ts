import { supabase } from "@/integrations/supabase/client";
import { fetchInventoryLedger } from "@/components/accounting/stockLedgerData";
import { saveFile } from "@/components/stockCount/countData";
import { keyRange } from "@/components/vat/vatData";
import { callRpc } from "@/lib/callRpc";
import { BRANCHES, ruleOn, type RulesBoard } from "@/lib/companyRules";
import type { AssetList } from "@/lib/fixedAssets";
import { todayKst } from "@/lib/kstDate";
import { ledgerSheetRows, ledgerTotals, totalsSheetRows } from "@/lib/stockLedger";
import type { GlSums } from "@/lib/profitLoss";
import { buildPackFiles, packName, vatKeysIn, type PackChanged, type PackSheet, type PayTotal, type TaxPack } from "@/lib/taxPackage";
import { taxPack, vatLabel, type VatDetail, type VatReady, type ZeroData } from "@/lib/vatPrep";
import { makeZip } from "@/lib/zip";
import { fetchAccountMap, sumArgs, type GlListResult, type GlStatus } from "./booksData";

export type Made = { pack: TaxPack; new: boolean; changed: PackChanged | null };
/** 묶음 하나: 번호를 받고, 자료를 모아 엑셀로 굽고, zip 하나로 이 기기에 내려받는다. 어디로도 보내지 않는다 */
export async function makePack(company: string, from: string, to: string, say: (t: string) => void): Promise<Made & { files: number; name: string }> {
  say("전표를 지금 기록에 맞추는 중");
  const made = await callRpc<Made>("tax_package_make", { p: { company_id: company, from, to } });
  say("자료를 모으는 중");
  const later = new Date(`${to}T00:00:00Z`); later.setUTCDate(later.getUTCDate() + 62);
  const [list, sums, accounts, assets, pay, board, status] = await Promise.all([
    callRpc<GlListResult>("gl_list", { p: { from, to, company, limit: 20000 } }), callRpc<GlSums>("gl_sums", sumArgs(from, to, company, "")), fetchAccountMap(), callRpc<AssetList>("fixed_asset_list"),
    supabase.rpc("payroll_totals" as never, { p_from: from, p_to: later.toISOString().slice(0, 10) } as never).then(({ data, error }) => { if (error) throw new Error(error.message); return (data ?? []) as PayTotal[]; }),
    callRpc<RulesBoard>("company_rules_board"), callRpc<GlStatus>("gl_status"),
  ]);
  if (list.rows.length < list.n) throw new Error("전표가 너무 많아 다 담지 못했어요. 기간을 짧게 골라 주세요.");
  say("부가세 자료를 모으는 중");
  const vat = await Promise.all(vatKeysIn(from, to).map(async (key) => {
    const [a, b] = keyRange(key), args = { p_company: company, p_key: key };
    const [r, d, z] = await Promise.all([callRpc<VatReady>("vat_ready", args), callRpc<VatDetail>("vat_detail", args), callRpc<ZeroData>("zero_rate_sales", { p_company: company, p_from: a, p_to: b })]);
    return { label: vatLabel(key), sheets: taxPack(made.pack.company, r, d, z) as PackSheet[] };
  }));
  // 창고가 어느 사업자 것인지 정해 둔 지점만
  const mine = BRANCHES.filter((b) => ruleOn(board.rules, "재고", b, to)?.company_id === company), unset = BRANCHES.filter((b) => !ruleOn(board.rules, "재고", b, to)), stock: PackSheet[] = [];
  if (mine.length) say("재고 금액을 모으는 중");
  for (const b of mine) { const rows = await fetchInventoryLedger(from, to, b); stock.push({ name: `${b} 합계`, rows: totalsSheetRows(ledgerTotals(rows), from, to, b) }, { name: `${b} 품목`, rows: ledgerSheetRows(rows.filter((r) => r.close_qty || r.in_qty || r.out_qty || r.open_qty)) }); }
  const files = buildPackFiles({ pack: made.pack, changed: made.changed, today: todayKst(), closedThrough: status.closed_through, startOn: status.start_on, vouchers: list.rows, hidden: list.hidden, accounts, sums, vat, assets: assets.rows, pay, stock,
    stockNote: unset.length ? `${unset.join("·")} 창고가 어느 사업자 것인지 정하지 않아 넣지 않았어요 (세무·마감 「사업자」)` : null });
  say("엑셀로 묶는 중");
  const XLSX = await import("xlsx");
  const out: { path: string; data: Uint8Array }[] = [];
  for (const f of files) {
    const wb = XLSX.utils.book_new();
    for (const s of f.sheets) {
      const rows = s.rows.length ? s.rows : [{ 안내: "이 기간에는 없어요" }], keys = Object.keys(rows[0]), ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = keys.map((k) => ({ wch: Math.min(48, Math.max(8, k.length * 2, ...rows.slice(0, 100).map((x) => String((x as Record<string, unknown>)[k] ?? "").length * 1.4))) }));
      XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
    }
    out.push({ path: f.path, data: new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer) });
    await new Promise((r) => setTimeout(r)); // 휴대폰에서 화면이 굳지 않게 한 숨
  }
  const name = packName(made.pack);
  saveFile(new Blob([(await makeZip(out, { store: true })) as BlobPart], { type: "application/zip" }), name);
  return { ...made, files: out.length, name };
}
