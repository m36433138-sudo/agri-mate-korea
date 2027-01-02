import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Plus, Pencil, Trash2, Star, Stamp, Upload } from "lucide-react";

/**
 * 직인 사진 → 견적서에 찍을 투명 PNG (데이터 주소로 저장).
 * 300px로 줄이고 흰 종이 부분을 투명하게 만들어 글자 위에 자연스럽게 겹치게 한다.
 */
async function stampToDataUrl(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 300 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < px.data.length; i += 4) {
    const [r, g, b] = [px.data[i], px.data[i + 1], px.data[i + 2]];
    if (r > 215 && g > 215 && b > 215) px.data[i + 3] = 0;
  }
  ctx.putImageData(px, 0, 0);
  return c.toDataURL("image/png");
}
import { toast } from "sonner";
import { PageHeader } from "@/components/page/PageParts";
import { CompanyRulesCard } from "@/components/vat/CompanyRulesCard";
import type { Company } from "@/lib/quoteTypes";

/** 세금계산서에만 쓰는 칸. 0114 적용 전에는 칸이 없으니 고친 것만 보낸다 */
const TAX_FIELDS = [["sub_business_no", "종사업장번호", "지점이면 4자리"], ["tax_email", "세금계산서 이메일", ""], ["biz_type", "업태", "도소매"], ["biz_class", "종목", "농기계"]] as const;

export default function QuoteCompanies() {
  const [items, setItems] = useState<Company[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Company> | null>(null);

  const load = async () => {
    const { data } = await (supabase as any).from("companies").select("*").order("sort_order");
    setItems(data || []);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!editing?.company_name) return toast.error("회사명을 입력하세요");
    const payload = {
      company_name: editing.company_name,
      business_number: editing.business_number || null,
      ceo_name: editing.ceo_name || null,
      address: editing.address || null,
      phone: editing.phone || null,
      fax: editing.fax || null,
      stamp_url: editing.stamp_url || null,
      sort_order: editing.sort_order ?? 99,
      ...(editing.entity_type !== undefined ? { entity_type: editing.entity_type } : {}),
      ...Object.fromEntries(TAX_FIELDS.filter(([k]) => editing[k] !== undefined).map(([k]) => [k, editing[k]?.trim() || null])),
    };
    const { error } = editing.id
      ? await (supabase as any).from("companies").update(payload).eq("id", editing.id)
      : await (supabase as any).from("companies").insert(payload);
    if (error) return toast.error(error.message);
    toast.success("저장되었습니다");
    setOpen(false); setEditing(null); load();
  };

  const remove = async (id: string) => {
    if (!(await confirmAction("삭제하시겠습니까?", "delete"))) return;
    const { error } = await (supabase as any).from("companies").delete().eq("id", id);
    if (error) return toast.error(error.code === "23503" ? "이 사업자를 쓰는 기록(통장·견적서·세금계산서)이 있어서 지울 수 없어요" : error.message);
    load();
  };

  const setDefault = async (id: string) => {
    await (supabase as any).from("companies").update({ is_default: false }).neq("id", "00000000-0000-0000-0000-000000000000");
    await (supabase as any).from("companies").update({ is_default: true }).eq("id", id);
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader title="사업자 관리" sub="견적서·명세서에 찍히는 우리 회사 정보예요. 직인을 올리면 (인) 자리에 찍혀요. 거래처는 업체관리에서 봐요" actions={
        <Button className="h-11 rounded-xl px-5" onClick={() => { setEditing({}); setOpen(true); }}><Plus className="h-4 w-4" /> 사업자 추가</Button>
      } />

      <div className="grid gap-3">
        {items.map((c) => (
          <Card key={c.id} className="p-4 flex items-start justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-lg">{c.company_name}</h3>
                {c.is_default && <span className="text-xs bg-primary/20 text-primary px-2 py-0.5 rounded">기본</span>}
                {c.entity_type && <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded">{c.entity_type === "corp" ? "법인" : "개인사업자"}</span>}
              </div>
              <div className="text-sm text-muted-foreground space-y-0.5">
                {c.business_number && <div>사업자번호: {c.business_number}</div>}
                {c.ceo_name && <div>대표: {c.ceo_name}</div>}
                {c.address && <div>주소: {c.address}</div>}
                {c.phone && <div>전화: {c.phone}</div>}
              </div>
            </div>
            {c.stamp_url && <img src={c.stamp_url} alt="직인" className="h-12 w-12 object-contain ml-auto mr-2 shrink-0" />}
            <div className="flex gap-1">
              {!c.is_default && (
                <Button size="sm" variant="ghost" onClick={() => setDefault(c.id)} title="기본으로">
                  <Star className="w-4 h-4" />
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => { setEditing(c); setOpen(true); }}>
                <Pencil className="w-4 h-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => remove(c.id)}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <CompanyRulesCard />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing?.id ? "사업자 수정" : "사업자 추가"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>회사명 *</Label><Input value={editing?.company_name || ""} onChange={(e) => setEditing({ ...editing, company_name: e.target.value })} /></div>
            <div><Label>사업자번호</Label><Input value={editing?.business_number || ""} onChange={(e) => setEditing({ ...editing, business_number: e.target.value })} placeholder="000-00-00000" /></div>
            <div>
              <Label>사업자 구분</Label>
              <div className="flex gap-2 mt-1">
                {([["corp", "법인 (본점·지점)"], ["sole", "개인사업자"]] as const).map(([v, label]) => (
                  <Button key={v} type="button" size="sm" variant={editing?.entity_type === v ? "default" : "outline"} className="rounded-full" aria-pressed={editing?.entity_type === v}
                    onClick={() => setEditing({ ...editing, entity_type: editing?.entity_type === v ? null : v })}>{label}</Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-1">통장·자금에서 법인과 개인 사이에 옮긴 돈을 알려 줄 때 써요</p>
            </div>
            <div><Label>대표자명</Label><Input value={editing?.ceo_name || ""} onChange={(e) => setEditing({ ...editing, ceo_name: e.target.value })} /></div>
            <div><Label>주소</Label><Input value={editing?.address || ""} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></div>
            <div className="rounded-2xl border p-3 space-y-2">
              <p className="text-sm font-semibold">세금계산서</p>
              <div className="grid grid-cols-2 gap-2">
                {TAX_FIELDS.map(([k, label, hint]) => (
                  <div key={k} className="min-w-0"><Label htmlFor={`co-${k}`}>{label}</Label><Input id={`co-${k}`} value={editing?.[k] || ""} placeholder={hint} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} /></div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">세무·마감 → 세금계산서에서 사업장을 찾고 일괄발급 초안 엑셀을 채울 때 써요. 위의 사업자번호가 홈택스 파일과 똑같아야 올릴 수 있어요. 본점과 사업자번호가 같은 지점은 종사업장번호로 구분해요.</p>
            </div>
            <div className="rounded-2xl border p-3 flex items-center gap-3">
              <div className="h-16 w-16 rounded-xl bg-muted/60 flex items-center justify-center shrink-0 overflow-hidden">
                {editing?.stamp_url ? <img src={editing.stamp_url} alt="직인" className="h-full w-full object-contain" /> : <Stamp className="h-6 w-6 text-muted-foreground" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">직인 (도장)</p>
                <p className="text-xs text-muted-foreground">흰 종이에 찍은 도장을 사진으로 올리면 흰 부분은 지워져요</p>
                <div className="flex gap-2 mt-2">
                  <Button asChild size="sm" variant="outline" className="rounded-full">
                    <label className="cursor-pointer"><Upload className="w-3.5 h-3.5 mr-1" />{editing?.stamp_url ? "바꾸기" : "올리기"}
                      <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                        const f = e.target.files?.[0]; e.target.value = "";
                        if (!f) return;
                        try { setEditing({ ...editing, stamp_url: await stampToDataUrl(f) }); } catch { toast.error("그림을 읽지 못했어요"); }
                      }} />
                    </label>
                  </Button>
                  {editing?.stamp_url && <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setEditing({ ...editing, stamp_url: null })}>지우기</Button>}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>전화</Label><Input value={editing?.phone || ""} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
              <div><Label>팩스</Label><Input value={editing?.fax || ""} onChange={(e) => setEditing({ ...editing, fax: e.target.value })} /></div>
            </div>
          </div>
          <DialogFooter><Button onClick={save}>저장</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
