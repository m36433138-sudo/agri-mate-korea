import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Trash2, Search, ListChecks, Check, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { PageHeader, SearchField } from "@/components/page/PageParts";
import { useDiagramModelOptions, useMachineProducts } from "@/components/machines/modelData";
import {
  TEMPLATE_CATEGORIES, TEMPLATE_MACHINE_TYPES, matchesTemplate, modelsLabel, seriesOptions, templateFit, type SeriesOption,
} from "@/lib/repairTemplates";
import { cn } from "@/lib/utils";

/** 부품 도면 기종 + 카탈로그 모델 → 템플릿에 체크할 모델 계열 */
function useSeriesOptions(): SeriesOption[] {
  const diagram = useDiagramModelOptions();
  const products = useMachineProducts();
  return useMemo(() => seriesOptions(diagram, products), [diagram, products]);
}

const chip = (on: boolean) => cn("h-9 px-3 rounded-full border text-sm flex items-center gap-1 transition-colors",
  on ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:text-foreground");

type TemplateWithItems = {
  id: string;
  template_name: string;
  description: string | null;
  created_at: string;
  machine_types: string[];
  models: string[];
  category: string | null;
  repair_template_items: {
    id: string;
    quantity: number;
    notes: string | null;
    part_id: string;
    parts: { part_name: string; part_number: string; unit: string | null } | null;
  }[];
};

export default function RepairTemplates() {
  const [editId, setEditId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: templates, isLoading } = useQuery({
    queryKey: ["repair-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repair_templates")
        .select("*, repair_template_items(*, parts(part_name, part_number, unit))")
        .order("template_name");
      if (error) throw error;
      return data as unknown as TemplateWithItems[];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("repair_templates").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["repair-templates"] });
      toast({ title: "템플릿이 삭제되었습니다." });
      setDeleteId(null);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const series = useSeriesOptions();
  const [q, setQ] = useState("");
  const [type, setType] = useState<string>("전체");
  const [cat, setCat] = useState<string>("");
  const modelQuery = /^[A-Z]{1,5}\d/i.test(q.trim()) ? q.trim().toUpperCase() : "";
  const shown = useMemo(() => (templates ?? [])
    .filter((t) => type === "전체" || t.machine_types.includes(type) || t.machine_types.length === 0)
    .filter((t) => !cat || t.category === cat)
    .filter((t) => matchesTemplate(t, q, series))
    .sort((a, b) => (modelQuery ? templateFit(b, modelQuery, series) - templateFit(a, modelQuery, series) : 0) || a.template_name.localeCompare(b.template_name, "ko")),
  [templates, type, cat, q, series, modelQuery]);
  const typeCount = (ty: string) => (templates ?? []).filter((t) => t.machine_types.includes(ty)).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="수리 템플릿"
        sub="자주 하는 수리의 부품 묶음 · 맞는 기종·모델을 체크해 두면 수리 등록 때 그 기계에 맞는 템플릿부터 보여요"
        actions={<Button className="h-11 rounded-full px-5" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4 mr-1" /> 템플릿 추가</Button>}
      />

      <div className="space-y-3">
        <SearchField value={q} onChange={setQ} placeholder="이름·부품·품번·모델로 찾기 (예: 앞차축, 시일, YT5113A)" className="max-w-xl" />
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="기종">
          {["전체", ...TEMPLATE_MACHINE_TYPES].map((ty) => (
            <button key={ty} type="button" aria-pressed={type === ty} onClick={() => setType(ty)} className={cn(chip(type === ty), "shrink-0")}>
              {ty}{ty !== "전체" && <span className="text-xs opacity-60 tabular-nums">{typeCount(ty)}</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="부위">
          {TEMPLATE_CATEGORIES.filter((c) => (templates ?? []).some((t) => t.category === c)).map((c) => (
            <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(cat === c ? "" : c)}
              className={cn("h-8 px-3 rounded-full border text-xs", cat === c ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{c}</button>
          ))}
        </div>
        {modelQuery && <p className="text-xs text-muted-foreground">{modelQuery}에 맞는 템플릿을 위에 보여요 (모델 계열이 맞으면 「맞는 모델」).</p>}
      </div>

      {isLoading ? (
        <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : templates?.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            등록된 템플릿이 없습니다. 자주 사용하는 수리 부품 조합을 템플릿으로 등록하세요.
          </CardContent>
        </Card>
      ) : shown.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-12 rounded-3xl border border-dashed">조건에 맞는 템플릿이 없어요</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shown.map((t) => {
            const fit = modelQuery ? templateFit(t, modelQuery, series) : 1;
            return (
            <Card key={t.id} className={cn("hover:shadow-md transition-shadow cursor-pointer", modelQuery && fit === 0 && "opacity-60")} onClick={() => setEditId(t.id)}>
              <CardHeader className="pb-2 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base font-semibold flex items-center gap-2 min-w-0">
                    <ListChecks className="h-4 w-4 text-primary shrink-0" />
                    <span className="break-words">{t.template_name}</span>
                  </CardTitle>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label="템플릿 삭제"
                    onClick={(e) => { e.stopPropagation(); setDeleteId(t.id); }}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {modelQuery && fit === 3 && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">맞는 모델</span>}
                  {modelQuery && fit === 2 && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-700 dark:text-sky-300">기종 공통</span>}
                  {t.category && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">{t.category}</span>}
                  {t.machine_types.length ? t.machine_types.map((ty) => <span key={ty} className="rounded-full bg-muted px-2 py-0.5">{ty}</span>)
                    : <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">모든 기종</span>}
                </div>
                <p className="text-xs text-muted-foreground">{t.models.length ? `맞는 모델 ${modelsLabel(t.models, 8)}` : t.machine_types.length ? "모델 상관없음" : ""}</p>
                {t.description && <p className="text-sm text-muted-foreground">{t.description}</p>}
              </CardHeader>
              <CardContent>
                <div className="space-y-1">
                  {t.repair_template_items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-muted-foreground min-w-0 truncate">{item.parts?.part_name} <span className="font-mono text-[11px]">{item.parts?.part_number}</span></span>
                      <span className="font-mono text-xs shrink-0">{item.quantity} {item.parts?.unit || "개"}</span>
                    </div>
                  ))}
                  {t.repair_template_items.length === 0 && (
                    <p className="text-xs text-muted-foreground">부품이 없습니다</p>
                  )}
                </div>
              </CardContent>
            </Card>
            );
          })}
        </div>
      )}

      <TemplateDialog
        open={addOpen || !!editId}
        onOpenChange={(v) => { if (!v) { setAddOpen(false); setEditId(null); } }}
        templateId={editId}
      />

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>템플릿 삭제</AlertDialogTitle>
            <AlertDialogDescription>이 템플릿을 삭제하시겠습니까?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteId && deleteMutation.mutate(deleteId)}>삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type PartRow = {
  part_id: string;
  part_name: string;
  part_number: string;
  unit: string;
  quantity: number;
  notes: string;
};

function TemplateDialog({ open, onOpenChange, templateId }: { open: boolean; onOpenChange: (v: boolean) => void; templateId: string | null }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const [partRows, setPartRows] = useState<PartRow[]>([]);
  const [partSearch, setPartSearch] = useState("");
  const [partResults, setPartResults] = useState<any[]>([]);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  // Load template data if editing
  useQuery({
    queryKey: ["template-detail", templateId],
    enabled: !!templateId && open && loadedId !== templateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repair_templates")
        .select("*, repair_template_items(*, parts(part_name, part_number, unit))")
        .eq("id", templateId!)
        .single();
      if (error) throw error;
      setName(data.template_name);
      setDescription(data.description || "");
      setTypes(data.machine_types ?? []);
      setModels(data.models ?? []);
      setCategory(data.category ?? "");
      setPartRows(
        (data.repair_template_items as any[]).map((item: any) => ({
          part_id: item.part_id,
          part_name: item.parts?.part_name || "",
          part_number: item.parts?.part_number || "",
          unit: item.parts?.unit || "개",
          quantity: item.quantity,
          notes: item.notes || "",
        }))
      );
      setLoadedId(templateId);
      return data;
    },
  });

  // Reset on close
  const handleClose = () => {
    onOpenChange(false);
    setName("");
    setDescription("");
    setTypes([]);
    setModels([]);
    setCategory("");
    setPartRows([]);
    setPartSearch("");
    setLoadedId(null);
  };

  // Part search — searches inventory table (부품관리)
  const searchParts = async (q: string) => {
    setPartSearch(q);
    if (!q.trim()) { setPartResults([]); return; }
    const like = `%${q}%`;
    const { data } = await supabase
      .from("inventory")
      .select("id, part_code, part_name, quantity, branch")
      .or(`part_code.ilike.${like},part_name.ilike.${like}`)
      .order("part_code")
      .limit(15);
    setPartResults(data || []);
  };

  const addPart = async (inv: any) => {
    // Find or create a matching record in the parts table (needed for FK)
    const { data: existing } = await supabase
      .from("parts")
      .select("id, part_name, part_number, unit")
      .eq("part_number", inv.part_code)
      .maybeSingle();

    let partRecord: { id: string; part_name: string; part_number: string; unit: string };
    if (existing) {
      partRecord = { id: existing.id, part_name: existing.part_name, part_number: existing.part_number, unit: existing.unit || "개" };
    } else {
      const { data: created, error } = await supabase
        .from("parts")
        .insert({ part_name: inv.part_name, part_number: inv.part_code })
        .select("id, part_name, part_number, unit")
        .single();
      if (error || !created) {
        toast({ title: "부품 등록 오류", description: error?.message, variant: "destructive" });
        return;
      }
      partRecord = { id: created.id, part_name: created.part_name, part_number: created.part_number, unit: created.unit || "개" };
    }

    if (partRows.some((r) => r.part_id === partRecord.id)) {
      toast({ title: "이미 추가된 부품입니다." });
      return;
    }
    setPartRows((prev) => [
      ...prev,
      { part_id: partRecord.id, part_name: partRecord.part_name, part_number: partRecord.part_number, unit: partRecord.unit, quantity: 1, notes: "" },
    ]);
    setPartSearch("");
    setPartResults([]);
  };

  const updatePartRow = (i: number, field: keyof PartRow, value: any) => {
    setPartRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  };

  const removePartRow = (i: number) => setPartRows((prev) => prev.filter((_, idx) => idx !== i));

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (templateId) {
        // Update
        const { error: updateError } = await supabase
          .from("repair_templates")
          .update({ template_name: name, description: description || null, machine_types: types, models, category: category || null, updated_at: new Date().toISOString() })
          .eq("id", templateId);
        if (updateError) throw updateError;

        // Delete old items and re-insert
        await supabase.from("repair_template_items").delete().eq("template_id", templateId);
        if (partRows.length > 0) {
          const { error: itemsError } = await supabase.from("repair_template_items").insert(
            partRows.map((r) => ({
              template_id: templateId,
              part_id: r.part_id,
              quantity: r.quantity,
              notes: r.notes || null,
            }))
          );
          if (itemsError) throw itemsError;
        }
      } else {
        // Create
        const { data, error } = await supabase
          .from("repair_templates")
          .insert({ template_name: name, description: description || null, machine_types: types, models, category: category || null })
          .select("id")
          .single();
        if (error) throw error;

        if (partRows.length > 0) {
          const { error: itemsError } = await supabase.from("repair_template_items").insert(
            partRows.map((r) => ({
              template_id: data.id,
              part_id: r.part_id,
              quantity: r.quantity,
              notes: r.notes || null,
            }))
          );
          if (itemsError) throw itemsError;
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["repair-templates"] });
      toast({ title: templateId ? "템플릿이 수정되었습니다." : "템플릿이 등록되었습니다." });
      handleClose();
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[90vh] flex flex-col overflow-x-hidden" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{templateId ? "템플릿 수정" : "템플릿 추가"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 flex-1 overflow-y-auto">
          <div>
            <Label>템플릿명 *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 엔진오일 교체" />
          </div>
          <div>
            <Label>설명</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="선택사항 (예: 왼쪽·오른쪽 같이, 공임 2시간)" />
          </div>

          <div className="space-y-1.5">
            <Label>부위</Label>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_CATEGORIES.map((c) => (
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? "" : c)}
                  className={cn("h-8 px-3 rounded-full border text-xs", category === c ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>{c}</button>
              ))}
            </div>
          </div>

          <TemplateFitPicker types={types} models={models} onTypes={setTypes} onModels={setModels} />

          <div>
            <Label className="mb-2 block">포함 부품</Label>

            {/* Part search */}
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="부품 검색 (품명 또는 부품번호)..."
                value={partSearch}
                onChange={(e) => searchParts(e.target.value)}
                className="pl-9"
              />
              {partResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                  {partResults.map((p: any) => (
                    <button
                      key={p.id}
                      onClick={() => addPart(p)}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex items-center justify-between"
                    >
                      <span>
                        <span className="font-mono text-xs text-muted-foreground">[{p.part_code}]</span>{" "}
                        <span className="font-medium">{p.part_name}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">재고: {p.quantity ?? 0} ({p.branch})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Parts list */}
            {partRows.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">부품을 검색하여 추가하세요.</p>
            ) : (
              <div className="space-y-2">
                {partRows.map((row, i) => (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-md bg-muted/50">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{row.part_name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{row.part_number}</p>
                    </div>
                    <Input
                      type="number"
                      value={row.quantity}
                      onChange={(e) => updatePartRow(i, "quantity", Number(e.target.value) || 1)}
                      className="w-20 h-8 text-sm text-center"
                      min={1}
                    />
                    <span className="text-xs text-muted-foreground w-8">{row.unit}</span>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => removePartRow(i)}>
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>취소</Button>
          <Button onClick={() => saveMutation.mutate()} disabled={!name || saveMutation.isPending}>
            {saveMutation.isPending ? "저장 중..." : "저장"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 맞는 기종(여러 개)과 모델 계열 체크. 모델을 하나도 안 고르면 고른 기종 전체에 맞는 템플릿이다.
 * 목록에 없는 모델은 직접 적어 넣는다.
 */
function TemplateFitPicker({ types, models, onTypes, onModels }: {
  types: string[]; models: string[]; onTypes: (v: string[]) => void; onModels: (v: string[]) => void;
}) {
  const series = useSeriesOptions();
  const [find, setFind] = useState("");
  const [custom, setCustom] = useState("");
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const groups = (types.length ? types : [...TEMPLATE_MACHINE_TYPES]).map((g) => ({
    g, items: series.filter((o) => o.group === g && (!find.trim() || o.series.includes(find.trim().toUpperCase()))),
  })).filter((x) => x.items.length);
  const extra = models.filter((m) => !series.some((o) => o.series === m));
  const addCustom = () => {
    const v = custom.trim().toUpperCase().replace(/\s+/g, "");
    if (v && !models.includes(v)) onModels([...models, v]);
    setCustom("");
  };

  return (
    <div className="space-y-3 rounded-2xl border p-3">
      <div className="space-y-1.5">
        <Label>맞는 기종</Label>
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATE_MACHINE_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={types.includes(t)} onClick={() => onTypes(toggle(types, t))} className={chip(types.includes(t))}>
              {types.includes(t) && <Check className="h-3.5 w-3.5" />}{t}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <Label>맞는 모델 <span className="font-normal text-muted-foreground">{models.length ? `${models.length}개 골랐어요` : "안 고르면 기종 전체"}</span></Label>
          {models.length > 0 && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => onModels([])}>모두 빼기</button>}
        </div>
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="모델 찾기 (예: 5113)" className="h-9" />
        <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
          {groups.map(({ g, items }) => {
            const all = items.every((o) => models.includes(o.series));
            return (
              <div key={g} className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  {g}
                  <button type="button" className="font-normal underline" onClick={() => onModels(all ? models.filter((m) => !items.some((o) => o.series === m)) : [...new Set([...models, ...items.map((o) => o.series)])])}>
                    {all ? "이 기종 빼기" : "이 기종 모두"}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {items.map((o) => (
                    <button key={o.series} type="button" aria-pressed={models.includes(o.series)} onClick={() => onModels(toggle(models, o.series))}
                      className={cn("h-8 px-2.5 rounded-full border text-xs font-mono flex items-center gap-1", models.includes(o.series) ? "border-primary bg-primary/10 text-primary font-semibold" : "text-muted-foreground")}>
                      {models.includes(o.series) && <Check className="h-3 w-3" />}{o.series}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {groups.length === 0 && <p className="text-xs text-muted-foreground py-2">목록에 없어요. 아래에 직접 적어 넣어 주세요.</p>}
        </div>
        {extra.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {extra.map((m) => (
              <span key={m} className="h-8 pl-2.5 pr-1 rounded-full border border-primary bg-primary/10 text-primary text-xs font-mono font-semibold flex items-center gap-1">
                {m}<button type="button" aria-label={`${m} 빼기`} onClick={() => onModels(models.filter((x) => x !== m))} className="rounded-full p-0.5 hover:bg-primary/20"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} placeholder="목록에 없는 모델 직접 넣기" className="h-9" />
          <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={addCustom} disabled={!custom.trim()}>넣기</Button>
        </div>
        <p className="text-[11px] text-muted-foreground">모델은 계열로 맞춰요: YT5113을 고르면 YT5113A·YT5113A-G에도 떠요. 수리 등록 때 그 기계에 맞는 템플릿이 먼저 나와요.</p>
      </div>
    </div>
  );
}
