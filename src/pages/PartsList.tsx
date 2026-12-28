import { Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import PartReceiving from "@/components/partReceipts/PartReceiving";
import { db } from "@/components/partReceipts/receiptData";
import InventoryManagement from "@/components/InventoryManagement";
import StockAdjustment from "@/components/StockAdjustment";
import LowStockList from "@/components/LowStockList";
import BranchInventoryCompare from "@/components/BranchInventoryCompare";
import BulkPriceUpdate from "@/components/BulkPriceUpdate";
import PartProcurement from "@/components/PartProcurement";
import PartHolds from "@/components/partHolds/PartHolds";
import PartTransfers from "@/components/partTransfers/PartTransfers";
import PartCodesTab from "@/components/parts/PartCodesTab";
import PartPriceLookup from "@/components/parts/PartPriceLookup";
import { usePartHolds } from "@/lib/partHolds";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { PART_SECTIONS, validTab } from "@/lib/sectionTabs";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

const StockCountTab = lazyWithRetry(() => import("@/components/stockCount/StockCountTab"));

/** 부품관리: 12가지 일을 네 갈래(재고 / 입고·조달 / 이동·조정 / 단가·품번)로 묶었다. 주소의 ?tab= 값은 예전 그대로다. */
export default function PartsList() {
  const [params, setParams] = useSearchParams();
  const tab = validTab(PART_SECTIONS, params.get("tab"));
  // 입고 대기 줄 수 (탭에 숫자로)
  const { data: waiting = 0 } = useQuery({
    queryKey: ["part-receipts", "waiting-count"],
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await db.from("part_receipt_items").select("id, part_receipts!inner(status)", { count: "exact", head: true })
        .eq("status", "pending").in("part_receipts.status", ["pending", "partial"]);
      return count ?? 0;
    },
  });
  const { data: held = [] } = usePartHolds("held");
  const choose = (value: string) => setParams(value === "inventory" ? {} : { tab: value }, { replace: true });
  return (
    <div className="space-y-4">
      <PageHeader title="부품관리" />
      <SectionNav label="부품관리 화면" groups={PART_SECTIONS} value={tab} onChange={choose} counts={{ receiving: waiting, holds: held.length }} />
      {tab === "lookup" ? <PartPriceLookup />
        : tab === "receiving" ? <PartReceiving />
        : tab === "holds" ? <PartHolds />
        : tab === "transfer" ? <PartTransfers />
        : tab === "codes" ? <PartCodesTab />
        : tab === "procurement" ? <PartProcurement />
        : tab === "compare" ? <BranchInventoryCompare />
        : tab === "lowstock" ? <LowStockList />
        : tab === "adjustment" ? <StockAdjustment />
        : tab === "price" ? <BulkPriceUpdate />
        : tab === "count" ? <Suspense fallback={<p className="p-10 text-center text-sm text-muted-foreground">불러오는 중…</p>}><StockCountTab /></Suspense>
        : <InventoryManagement />}
    </div>
  );
}
