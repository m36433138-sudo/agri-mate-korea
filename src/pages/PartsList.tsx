import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { PageHeader } from "@/components/page/PageParts";
import { PackageCheck, Package, ArrowUpDown, AlertTriangle, GitCompare, Tag, Truck, PackageOpen, ArrowLeftRight, GitBranch, Calculator } from "lucide-react";

export default function PartsList() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "inventory";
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
  const sections = [
    { value: "inventory", label: "부품현황", icon: Package },
    { value: "lookup", label: "단가 조회", icon: Calculator },
    { value: "receiving", label: "부품 입고", icon: PackageCheck, count: waiting },
    { value: "holds", label: "빼놓은 부품", icon: PackageOpen, count: held.length },
    { value: "transfer", label: "창고 이동", icon: ArrowLeftRight },
    { value: "codes", label: "품번 변경", icon: GitBranch },
    { value: "procurement", label: "부품조달", icon: Truck },
    { value: "compare", label: "지점 비교", icon: GitCompare },
    { value: "lowstock", label: "부족재고", icon: AlertTriangle },
    { value: "adjustment", label: "재고조정", icon: ArrowUpDown },
    { value: "price", label: "매출가 일괄수정", icon: Tag },
  ];
  const choose = (value: string) => setParams(value === "inventory" ? {} : { tab: value }, { replace: true });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <PageHeader title="부품관리" />
        <Select value={tab} onValueChange={choose}>
          <SelectTrigger aria-label="부품관리 메뉴" className="h-11 w-auto gap-3 rounded-xl bg-card xl:hidden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-[min(32rem,var(--radix-select-content-available-height))]">
            {sections.map(({ value, label, icon: Icon, count }) => (
              <SelectItem key={value} value={value} className="py-2.5">
                <span className="flex items-center gap-2"><Icon className="h-4 w-4" />{label}{!!count && ` (${count})`}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {(waiting > 0 || held.length > 0) && (
        <div className="mb-3 flex flex-wrap gap-2 xl:hidden">
          {sections.map(({ value, label, count }) => !!count && (
            <button key={value} type="button" className="rounded-xl border bg-card px-3 py-2 text-sm" onClick={() => choose(value)}>
              {label} <strong className="text-primary">{count}</strong>
            </button>
          ))}
        </div>
      )}
      <Tabs value={tab} onValueChange={choose} className="w-full">
        <TabsList aria-label="부품관리 메뉴" className="mb-4 hidden h-auto flex-wrap xl:flex">
          {sections.map(({ value, label, icon: Icon, count }) => (
            <TabsTrigger key={value} value={value} className="gap-1.5">
              <Icon className="h-4 w-4" />{label}
              {!!count && <span className="rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">{count}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="inventory">
          <InventoryManagement />
        </TabsContent>
        <TabsContent value="lookup">
          <PartPriceLookup />
        </TabsContent>
        <TabsContent value="receiving">
          <PartReceiving />
        </TabsContent>
        <TabsContent value="holds">
          <PartHolds />
        </TabsContent>
        <TabsContent value="transfer">
          <PartTransfers />
        </TabsContent>
        <TabsContent value="codes">
          <PartCodesTab />
        </TabsContent>
        <TabsContent value="procurement">
          <PartProcurement />
        </TabsContent>
        <TabsContent value="compare">
          <BranchInventoryCompare />
        </TabsContent>
        <TabsContent value="lowstock">
          <LowStockList />
        </TabsContent>
        <TabsContent value="adjustment">
          <StockAdjustment />
        </TabsContent>
        <TabsContent value="price">
          <BulkPriceUpdate />
        </TabsContent>
      </Tabs>
    </div>
  );
}
