import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Copy, Printer } from "lucide-react";
import { CompanyPicker, rememberCompany, type PrintCompany } from "@/components/print/CompanyPicker";
import { printHtmlDocument } from "@/lib/printInsuranceEstimate";
import { statementHtml, type StatementDoc } from "@/lib/printPartSale";
import { supabase } from "@/integrations/supabase/client";
import { asTaxType, TAX_TYPE_LABEL } from "@/lib/taxType";

const keyOf = (branch?: string | null) => `partSale.companyId.${branch || "공통"}`;
const COPY_KEY = "partSale.withSupplierCopy";

/** 거래명세서 인쇄 전: 공급자(사업장)와 보관용 2장 여부를 고른다. 사업장은 지점별로 지난번 선택을 기억한다. (부품 판매·수리·거래 원장 공용) */
export function StatementPrintDialog({ doc: given, open, onOpenChange, hint }: { doc: StatementDoc; open: boolean; onOpenChange: (v: boolean) => void; /** 종이에는 안 찍히는 안내 */ hint?: string }) {
  // 부가세 구분을 모르는 명세서(부품 판매)는 받는 고객의 구분을 읽어 온다 (영세율이면 공급가 = 합계, 부가세 0)
  const lookup = open && !given.taxType && !!given.taxCustomerId;
  const { data: customerTax } = useQuery({
    queryKey: ["customer-tax-type", given.taxCustomerId],
    enabled: lookup,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("customers").select("tax_type").eq("id", given.taxCustomerId!).maybeSingle();
      return asTaxType(data?.tax_type);
    },
  });
  const doc: StatementDoc = given.taxType ? given : { ...given, taxType: customerTax ?? "과세" };
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [company, setCompany] = useState<PrintCompany | null>(null);
  const [twoCopies, setTwoCopies] = useState(() => { try { return localStorage.getItem(COPY_KEY) === "1"; } catch { return false; } });

  const print = () => {
    rememberCompany(keyOf(doc.branch), companyId);
    try { localStorage.setItem(COPY_KEY, twoCopies ? "1" : "0"); } catch { /* 기억 못 해도 인쇄는 한다 */ }
    printHtmlDocument(statementHtml(doc, { company, withSupplierCopy: twoCopies }));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Printer className="h-5 w-5 text-primary" /> 거래명세서 인쇄</DialogTitle>
          <DialogDescription>{doc.buyerName} · {doc.date} · {doc.lines.length}줄 · {doc.subtitle}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 min-w-0">
          {doc.taxType && doc.taxType !== "과세" && (
            <p className="rounded-xl bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-xs px-3 py-2">
              {TAX_TYPE_LABEL[doc.taxType]} 고객이라 공급가액 = 합계, 부가세 0원으로 찍혀요.
            </p>
          )}
          {hint && <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{hint}</p>}
          <CompanyPicker open={open} value={companyId} rememberKey={keyOf(doc.branch)} branch={doc.branch}
            onChange={(id, c) => { setCompanyId(id); setCompany(c); }} />
          <label className="flex items-start gap-3 rounded-2xl border p-3 cursor-pointer">
            <Checkbox className="mt-0.5" checked={twoCopies} onCheckedChange={(v) => setTwoCopies(!!v)} />
            <span className="text-sm min-w-0">
              <span className="font-semibold flex items-center gap-1.5"><Copy className="h-4 w-4 text-primary" /> 공급자 보관용도 같이 인쇄</span>
              <span className="block text-xs text-muted-foreground mt-0.5">「공급받는자 보관용」·「공급자 보관용」 2장을 뽑아요</span>
            </span>
          </label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={print} className="gap-1.5" disabled={lookup && customerTax === undefined}><Printer className="h-4 w-4" /> 인쇄</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
