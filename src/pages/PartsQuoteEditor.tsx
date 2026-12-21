import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Printer, Save, Search, Tractor } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StaffPicker } from "@/components/StaffPicker";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import InsuranceEstimateEditor from "@/components/insurance/InsuranceEstimateEditor";
import EstimatePrintDialog from "@/components/insurance/EstimatePrintDialog";
import { notifyAssignees } from "@/lib/assignments";
import type { EstimateItem } from "@/lib/insuranceEstimate";
import { itemsFromRows, itemsPayload, machineChipLabel, oddAmount, partsQuoteTotals } from "@/lib/partsQuote";
import { won, type Company } from "@/lib/quoteTypes";
import { cn } from "@/lib/utils";

const db = supabase as any;
const digits = (s: string) => s.replace(/[^\d]/g, "");
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/**
 * 부품 견적서: 보험 견적서처럼 부품 도면에서 눌러 담거나 부품번호로 찾아 담고, 공임·기타·할인을 더해 고객에게 낸다.
 * 기계 판매 견적서(QuoteEditor)와 같은 견적서 목록·번호·사업자·담당자를 쓰고, 줄은 quote_part_items 에 따로 둔다.
 */
export default function PartsQuoteEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isNew = !id || id === "new";

  const [savedId, setSavedId] = useState<string | null>(isNew ? null : id!);
  const [loaded, setLoaded] = useState(isNew);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [quoteNumber, setQuoteNumber] = useState("");
  const [quoteDate, setQuoteDate] = useState(kstToday());
  const [assignee, setAssignee] = useState("");
  const [prevAssignee, setPrevAssignee] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [machineId, setMachineId] = useState<string | null>(null);
  const [machineModel, setMachineModel] = useState("");
  const [items, setItems] = useState<EstimateItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [memo, setMemo] = useState("");
  const [saving, setSaving] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [pickCustOpen, setPickCustOpen] = useState(false);

  // 저장 안 한 내용이 있으면 표시하고, 창을 닫을 때 묻는다
  // (사업자·견적번호는 새 견적에서 저절로 채워지므로 비교에서 뺀다)
  const snapshot = JSON.stringify([assignee, customerName, customerPhone, customerAddress, machineModel, items, discount, memo]);
  const savedSnap = useRef<string | null>(null);
  useEffect(() => { if (loaded && savedSnap.current == null) savedSnap.current = snapshot; }, [loaded, snapshot]);
  const dirty = loaded && savedSnap.current != null && savedSnap.current !== snapshot;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  useEffect(() => {
    (async () => {
      const { data: comps } = await db.from("companies").select("*").order("sort_order");
      setCompanies(comps || []);
      if (isNew) {
        const def = (comps || []).find((c: Company) => c.is_default) || comps?.[0];
        if (def) setCompanyId(def.id);
        const { data: num } = await db.rpc("next_quote_number");
        setQuoteNumber(num || "");
      }
    })();
  }, [isNew]);

  useEffect(() => {
    if (isNew || !id) return;
    (async () => {
      const { data: q, error } = await db.from("quotes").select("*").eq("id", id).maybeSingle();
      if (error || !q) { toast.error("견적서를 찾지 못했어요"); navigate("/quotes", { replace: true }); return; }
      if (q.quote_type !== "parts") { navigate(`/quotes/${id}`, { replace: true }); return; }
      const { data: rows } = await db.from("quote_part_items").select("*").eq("quote_id", id).order("sort_order");
      setCompanyId(q.company_id || "");
      setQuoteNumber(q.quote_number || "");
      setQuoteDate(q.quote_date || kstToday());
      setAssignee(q.assignee || "");
      setPrevAssignee(q.assignee || "");
      setCustomerId(q.customer_id);
      setCustomerName(q.customer_name || "");
      setCustomerPhone(q.customer_phone || "");
      setCustomerAddress(q.customer_address || "");
      setMachineId(q.machine_id);
      setMachineModel(q.machine_model || "");
      setDiscount(Number(q.discount_total) || 0);
      setMemo(q.memo || "");
      setItems(itemsFromRows(rows || []));
      savedSnap.current = null;
      setLoaded(true);
    })();
  }, [id, isNew, navigate]);

  // 고른 고객의 기계 (누르면 기계 모델이 들어가고, 도면 고르기·소요 수량이 그 기종에 맞춰진다)
  const { data: custMachines = [] } = useQuery({
    queryKey: ["parts-quote-machines", customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const { data, error } = await db.from("machines").select("id, model_name, serial_number, sale_date")
        .eq("customer_id", customerId).order("sale_date", { ascending: false, nullsFirst: false }).limit(20);
      if (error) throw error;
      return (data ?? []) as { id: string; model_name: string; serial_number: string | null }[];
    },
  });

  const totals = useMemo(() => partsQuoteTotals(items, discount), [items, discount]);
  const odd = oddAmount(totals.total);

  const save = async () => {
    if (!customerName.trim()) { toast.error("고객 이름을 적어 주세요"); return; }
    const lines = itemsPayload(items);
    if (!lines.length) { toast.error("부품이나 공임을 한 줄 이상 넣어 주세요"); return; }
    if (lines.some((l) => l.item_type === "부품" && !l.unit_price)) toast.warning("단가가 비어 있는 부품이 있어요");
    setSaving(true);
    try {
      const { data, error } = await db.rpc("save_parts_quote", {
        p_quote: {
          id: savedId, quote_number: quoteNumber, quote_date: quoteDate, company_id: companyId || null,
          customer_id: customerId, customer_name: customerName, customer_phone: customerPhone, customer_address: customerAddress,
          machine_id: machineId, machine_model: machineModel, memo, assignee, discount_total: totals.discount,
        },
        p_items: lines,
      });
      if (error) throw new Error(error.message);
      const newId = data as string;
      toast.success("저장했어요");
      void notifyAssignees(assignee, prevAssignee, { title: `부품 견적서 담당 · ${customerName}`, body: `${quoteNumber} · ${totals.net.toLocaleString("ko-KR")}원`, url: `/quotes/parts/${newId}`, tag: `quote-${newId}` });
      setPrevAssignee(assignee);
      savedSnap.current = snapshot;
      if (!savedId) { setSavedId(newId); navigate(`/quotes/parts/${newId}`, { replace: true }); }
    } catch (e) {
      toast.error(`저장하지 못했어요: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const selectedCompany = companies.find((c) => c.id === companyId) || null;
  const machineLabel = machineModel.trim() || null;

  if (!loaded) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-24">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full" aria-label="견적서 목록" onClick={() => navigate("/quotes")}><ArrowLeft className="h-5 w-5" /></Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight truncate">{savedId ? "부품 견적서" : "부품 견적서 작성"}</h1>
          <p className="text-xs text-muted-foreground truncate">
            {savedId && quoteNumber ? <span className="font-mono">#{quoteNumber}</span> : null}
            {dirty && <span className="text-amber-600 dark:text-amber-400">{savedId && quoteNumber ? " · " : ""}저장 안 한 내용이 있어요</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="gap-1" disabled={!items.length} onClick={() => setPrintOpen(true)}><Printer className="h-4 w-4" />인쇄</Button>
          <Button className="gap-1" onClick={save} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}저장</Button>
        </div>
      </div>

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold">1. 발행 사업자 · 견적 정보</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>사업자</Label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger><SelectValue placeholder="사업자 선택" /></SelectTrigger>
              <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>견적번호</Label><Input value={quoteNumber} onChange={(e) => setQuoteNumber(e.target.value)} /></div>
          <div><Label>견적일자</Label><Input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} /></div>
          <div><Label>담당자</Label><StaffPicker pushHint value={assignee} onChange={setAssignee} placeholder="견적 담당자" /></div>
        </div>
        {selectedCompany && <p className="text-xs text-muted-foreground">{[selectedCompany.business_number, selectedCompany.address, selectedCompany.phone].filter(Boolean).join(" · ")}</p>}
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">2. 고객 · 기계</h2>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => setPickCustOpen(true)}><Search className="h-4 w-4" />고객 검색</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>성명 *</Label><Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></div>
          <div><Label>전화번호</Label><Input inputMode="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} /></div>
          <div className="sm:col-span-2"><Label>주소</Label><Input value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} /></div>
        </div>
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5"><Tractor className="h-4 w-4 text-muted-foreground" />기계 모델 <span className="font-normal text-xs text-muted-foreground">(도면 고르기와 소요 수량이 이 기종에 맞춰져요)</span></Label>
          {custMachines.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {custMachines.map((m) => (
                <button key={m.id} type="button" onClick={() => { setMachineId(m.id); setMachineModel(m.model_name); }}
                  className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", machineId === m.id ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted")}>
                  {machineChipLabel(m)}
                </button>
              ))}
            </div>
          )}
          <Input value={machineModel} onChange={(e) => { setMachineModel(e.target.value.toUpperCase()); setMachineId(null); }} placeholder="예: YT5113A (모르면 비워 두세요)" className="max-w-xs" />
        </div>
      </Card>

      <InsuranceEstimateEditor
        items={items}
        setItems={setItems}
        machineModel={machineLabel}
        onPrint={() => setPrintOpen(true)}
        title="3. 부품 · 공임"
        subtitle="도면에서 누르거나 부품번호로 찾아 담으면 매출가가 들어가요"
        prefsKey="partsQuote"
        defaultAutoLabor={false}
      />

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold">4. 할인 · 합계 · 비고</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label>비고 (견적서에 그대로 나가요)</Label>
            <Textarea rows={5} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="납기, 주문 방법, 장착 여부 등" />
          </div>
          <div className="space-y-2 text-sm">
            <Row label="부품" value={won(totals.parts)} />
            <Row label="공임" value={won(totals.labor)} />
            {totals.other > 0 && <Row label="기타" value={won(totals.other)} />}
            <div className="flex items-center justify-between gap-2">
              <Label className="whitespace-nowrap">할인</Label>
              <Input inputMode="numeric" className="max-w-[160px] text-right tabular-nums" value={discount ? discount.toLocaleString("ko-KR") : ""} placeholder="0"
                onChange={(e) => setDiscount(Number(digits(e.target.value)) || 0)} />
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {odd > 0 && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setDiscount(odd)}>끝전 {odd.toLocaleString("ko-KR")}원 할인</Button>}
              {discount > 0 && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setDiscount(0)}>할인 없음</Button>}
            </div>
            {discount > totals.total && <p className="text-xs text-destructive text-right">할인이 견적 금액보다 커요</p>}
            <div className="flex justify-between border-t pt-2 text-lg font-bold">
              <span>견적 금액 <span className="text-xs font-normal text-muted-foreground">부가세 포함</span></span>
              <span className="tabular-nums text-primary">{won(totals.net)}</span>
            </div>
          </div>
        </div>
      </Card>

      <CustomerPickerDialog open={pickCustOpen} onOpenChange={setPickCustOpen} onPick={(c) => {
        setCustomerId(c.id); setCustomerName(c.name); setCustomerPhone(c.phone || ""); setCustomerAddress(c.address || "");
        setMachineId(null);
      }} />
      <EstimatePrintDialog
        open={printOpen}
        onOpenChange={setPrintOpen}
        items={items}
        rememberKey="partsQuote.companyId"
        locKey="partsQuote.withLocations"
        preferCompanyId={companyId || null}
        info={{
          kind: "parts",
          customerName: customerName.trim() || "-",
          customerPhone: customerPhone || null,
          customerAddress: customerAddress || null,
          machine: machineLabel,
          technician: assignee || null,
          description: memo,
          docNumber: quoteNumber || null,
          discount: totals.discount,
          printedAt: new Date(`${quoteDate}T00:00:00`),
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
