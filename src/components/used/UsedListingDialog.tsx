import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ExternalLink, Fuel, Globe, HandCoins, ImagePlus, MapPin, Star, UserRound } from "lucide-react";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import MachinePhotoManager from "@/components/machines/MachinePhotoManager";
import MachineSaleDialog from "@/components/machines/MachineSaleDialog";
import UsedCostSection from "./UsedCostSection";
import { useStockCostSheet } from "@/components/machines/costData";
import { StorageLocationDialog } from "@/components/machines/StorageLocation";
import { storageLocationForSave } from "@/lib/storageLocation";
import { isUnknownSerial } from "@/lib/machineValidation";
import { useHelpForm } from "@/lib/helpContext";
import {
  FUEL_CARD_LABEL, USED_STATUS_LABEL, USED_STATUS_TONE, categoryName, type FuelCardStatus, daysInStock, defaultTitle, marketCategory, marketItem, publishProblems,
  type UsedRow, type UsedStatus,
} from "@/lib/usedMachines";
import { cn } from "@/lib/utils";
import { db, invalidateUsed, kstToday, manwon, useDefaultSeller, useMachinePhotos, won } from "./usedData";

const HIGHLIGHTS = ["캐빈", "에어컨", "로더 포함", "작업기 포함", "정비 완료", "1인 사용", "실내 보관", "GPS·자율주행", "타이어 새것"];
const TIRES = ["양호", "보통", "교체 필요"];
const REGIONS = ["전남 장흥", "전남 강진"];
const digits = (s: string) => s.replace(/[^\d]/g, "");
const num = (s: string) => (digits(s) ? Number(digits(s)) : null);

type Form = {
  status: UsedStatus; publish_market: boolean; title: string; asking_price: string; min_price: string; price_negotiable: boolean;
  model_year: string; hours: string; horsepower: string; rows_count: string; grade: "" | "A" | "B" | "C"; tire_condition: string; region: string;
  description: string; highlights: string[]; photo_ids: string[]; seller_name: string; seller_phone: string; memo: string;
  prev_owner_name: string; prev_owner_phone: string; fuel_card_status: FuelCardStatus;
};
const formOf = (r: UsedRow): Form => ({
  status: r.status, publish_market: r.publish_market, title: r.title ?? "", asking_price: r.asking_price ? String(r.asking_price) : "", min_price: r.min_price ? String(r.min_price) : "",
  price_negotiable: r.price_negotiable, model_year: r.model_year ? String(r.model_year) : "", hours: r.hours != null ? String(r.hours) : "", horsepower: r.horsepower ? String(r.horsepower) : "",
  rows_count: r.rows_count ? String(r.rows_count) : "", grade: r.grade ?? "", tire_condition: r.tire_condition ?? "", region: r.region ?? "", description: r.description ?? "",
  highlights: r.highlights ?? [], photo_ids: r.photo_ids ?? [], seller_name: r.seller_name ?? "", seller_phone: r.seller_phone ?? "", memo: r.memo ?? "",
  prev_owner_name: r.prev_owner_name ?? "", prev_owner_phone: r.prev_owner_phone ?? "", fuel_card_status: r.fuel_card_status ?? "pending",
});

/**
 * 중고 매물 한 대: 판매 상태, 마켓에 보일 정보(제목·가격·연식·시간·마력·조수·등급·타이어·지역·특징·설명·사진), 판매자, 내부 메모(최저가 포함).
 * 「마켓에 올리기」는 판매중·예약중이고 가격·사진이 있을 때만 켤 수 있다. 판매완료는 「판매 처리」(MachineSaleDialog, 여기서 바로 연다)가 정한다.
 */
export default function UsedListingDialog({ row, canEdit, canSeeCosts = false, onOpenChange }: { row: UsedRow; canEdit: boolean; canSeeCosts?: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [sellOpen, setSellOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [f, setF] = useState<Form>(() => formOf(row));
  const [saving, setSaving] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  // 매물 줄이 바뀌었을 때만 칸을 다시 채운다 (원가·매입가를 저장해 목록이 새로 읽혀도 적고 있던 내용은 그대로)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setF(formOf(row)), [row.id, row.updated_at]);
  const { data: photos = [], isFetched: photosLoaded } = useMachinePhotos(row.machine_id);
  const { data: seller } = useDefaultSeller();
  const m = row.machines;
  const machine = { model_name: m?.model_name ?? null, manufacturer: m?.manufacturer ?? null, classification: m?.classification ?? null };
  const cat = marketCategory(machine.classification);
  const hasRows = cat === "combine" || cat === "transplanter";
  const sold = row.status === "sold";

  const draft = useMemo(() => ({
    ...row, status: f.status, publish_market: f.publish_market, title: f.title.trim() || null, asking_price: num(f.asking_price), min_price: num(f.min_price),
    price_negotiable: f.price_negotiable, model_year: num(f.model_year), hours: num(f.hours), horsepower: num(f.horsepower), rows_count: hasRows ? num(f.rows_count) : null,
    grade: f.grade || null, tire_condition: f.tire_condition.trim() || null, region: f.region.trim() || null, description: f.description.trim() || null,
    highlights: f.highlights, photo_ids: f.photo_ids.filter((id) => !photosLoaded || photos.some((p) => p.id === id)), seller_name: f.seller_name.trim() || null,
    seller_phone: f.seller_phone.trim() || null, memo: f.memo.trim() || null,
  }), [f, row, photos, photosLoaded, hasRows]);
  const problems = publishProblems(draft, machine);
  const preview = marketItem(draft, machine, draft.photo_ids.map((id) => photos.find((p) => p.id === id)?.url ?? ""), seller ?? { name: "광문농기", phone: "" });
  const changed = JSON.stringify(formOf(row)) !== JSON.stringify(f);
  const blocked = [
    f.publish_market && problems.length ? `마켓에 올리려면: ${problems.join(" · ")}` : "",
    num(f.model_year) && (num(f.model_year)! < 1960 || num(f.model_year)! > 2100) ? "연식을 확인해 주세요" : "",
  ].filter(Boolean);

  useHelpForm("used-listing", {
    screen: "중고 매물", fields: { 모델: machine.model_name, 상태: USED_STATUS_LABEL[f.status], "마켓에 올리기": f.publish_market, "판매 가격": f.asking_price || "", "고른 사진": f.photo_ids.length, "고칠 권한": canEdit },
    problems: blocked,
  });

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const togglePhoto = (id: string) => set("photo_ids", f.photo_ids.includes(id) ? f.photo_ids.filter((x) => x !== id) : [...f.photo_ids, id]);
  const makeCover = (id: string) => set("photo_ids", [id, ...f.photo_ids.filter((x) => x !== id)]);

  const save = async () => {
    setSaving(true);
    const { error } = await db.from("used_listings").update({
      status: draft.status, publish_market: draft.publish_market, title: draft.title, asking_price: draft.asking_price, min_price: draft.min_price,
      price_negotiable: draft.price_negotiable, model_year: draft.model_year, hours: draft.hours, horsepower: draft.horsepower, rows_count: draft.rows_count,
      grade: draft.grade, tire_condition: draft.tire_condition, region: draft.region, description: draft.description, highlights: draft.highlights,
      photo_ids: draft.photo_ids, seller_name: draft.seller_name, seller_phone: draft.seller_phone, memo: draft.memo,
      prev_owner_name: f.prev_owner_name.trim() || null, prev_owner_phone: f.prev_owner_phone.trim() || null, fuel_card_status: f.fuel_card_status,
    }).eq("id", row.id);
    setSaving(false);
    if (error) { toast.error("저장하지 못했어요", { description: error.message }); return; }
    toast.success(draft.publish_market && !problems.length ? "저장했어요 · 마켓 목록에 올라가요" : "저장했어요");
    invalidateUsed(qc);
    onOpenChange(false);
  };

  // 정비 기록에 적은 사용시간 (가장 나중 것): 매물의 사용시간이 비어 있으면 한 번에 넣는다
  const { data: stockCost } = useStockCostSheet(m?.id, !!m && !sold);
  const repairHours = [...(stockCost?.repairs ?? [])].sort((a, b) => b.repair_date.localeCompare(a.repair_date)).find((r) => Number(r.operating_hours) > 0)?.operating_hours ?? null;

  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <div className="space-y-1 min-w-0"><Label className="text-xs">{label}</Label>{el}{hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}</div>
  );
  const chip = (on: boolean, text: string, onClick: () => void, key?: string) => (
    <button key={key ?? text} type="button" disabled={!canEdit} onClick={onClick}
      className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-primary/15 text-primary font-semibold" : "text-muted-foreground hover:bg-muted", !canEdit && "opacity-70")}>{text}</button>
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent hideClose className={`sm:max-w-3xl max-h-[92vh] flex flex-col ${formDialogContentClass}`} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="중고 매물" onClose={() => onOpenChange(false)} onSave={save} saving={saving}
          saveDisabled={!canEdit || !changed || blocked.length > 0} blockedReasons={canEdit && changed ? blocked : undefined} />
        <div className={`flex-1 overflow-y-auto space-y-5 pb-4 ${formDialogBodyClass}`}>
          <DialogDescription asChild>
            <div className="rounded-2xl bg-muted/60 p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-base font-bold text-foreground">{m?.manufacturer} {m?.model_name}</span>
              <span className="text-xs">{categoryName(cat)} · 제조번호 {m?.serial_number && !isUnknownSerial(m.serial_number) ? m.serial_number : "없음"}</span>
              <span className="text-xs">입고 {m?.entry_date ?? "-"} · {daysInStock(m?.entry_date, m?.sale_date, kstToday()) ?? "-"}일째</span>
              <span className="text-xs">매입가 {won(m?.purchase_price)}</span>
              {/* 보관 위치: 직원 누구나 바로 바꾼다 (마켓에 안 나감, 팔리면 저절로 지워짐) */}
              {m && !sold && m.status === "재고중" && (
                <button type="button" onClick={() => setLocOpen(true)}
                  className={cn("text-xs inline-flex items-center gap-1 rounded-full px-2 py-0.5",
                    storageLocationForSave(m.storage_location) ? "bg-sky-500/15 font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-500/25" : "border border-dashed text-muted-foreground hover:border-primary hover:text-primary")}>
                  <MapPin className="h-3 w-3" />{storageLocationForSave(m.storage_location) ?? "보관 위치 적기"}
                </button>
              )}
              {m && <Link to={`/machines/${m.id}`} onClick={() => onOpenChange(false)} className="text-xs text-primary inline-flex items-center gap-0.5 ml-auto">기계 상세<ExternalLink className="h-3 w-3" /></Link>}
            </div>
          </DialogDescription>
          {!canEdit && <p className="text-xs text-amber-700 dark:text-amber-300">보기만 할 수 있어요. 고치려면 「기계 등록」이나 「기계 수정」 권한이 필요해요.</p>}

          <section className="space-y-2">
            <h3 className="text-sm font-bold">판매 상태</h3>
            {sold ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3 py-2"><p className="min-w-0 flex-1 basis-52 text-sm">판매완료 {row.sold_at?.slice(0, 10)}{m?.customers?.name ? ` · ${m.customers.name}` : ""}{m?.sale_price ? ` · ${won(m.sale_price)}` : ""}. 손님이 쓰다가 다시 파는 거면 기계 상세의 「중고 인수」를 해요.</p>
                {canEdit && m && <Button asChild size="sm" variant="outline" className="text-destructive hover:text-destructive"><Link to={`/machines/${m.id}?cancelsale=1`}>판매 취소</Link></Button>}</div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {(["preparing", "listed", "reserved", "hidden"] as UsedStatus[]).map((s) => chip(f.status === s, USED_STATUS_LABEL[s], () => setF((x) => ({ ...x, status: s, publish_market: s === "listed" || s === "reserved" ? x.publish_market : false })), s))}
                </div>
                {canEdit && m && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
                    <HandCoins className="h-4 w-4 text-primary shrink-0" />
                    <span className="text-sm flex-1 min-w-0">손님이 정해졌으면 판매 처리하세요. 판매 가격·전 주인이 미리 채워지고, 보상으로 받는 손님 기계도 같이 넣을 수 있어요.</span>
                    <Button type="button" size="sm" className="gap-1" onClick={async () => {
                      if (changed && !(await confirmAction("고친 내용을 저장하지 않고 판매 처리할까요?", "discard"))) return;
                      setSellOpen(true);
                    }}>판매 처리</Button>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">판매 처리를 하면 매물이 저절로 판매완료가 되고 마켓에서도 판매완료로 바뀌어요.</p>
              </>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-bold">매물 정보 <span className="font-normal text-xs text-muted-foreground">마켓에 보이는 내용</span></h3>
            {field("제목", <Input disabled={!canEdit} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder={defaultTitle(draft, machine)} maxLength={120} />, "비우면 칸 안의 흐린 글자(자동 제목)로 올라가요")}
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
              {field("판매 가격 (원)", <Input disabled={!canEdit} inputMode="numeric" className="text-right tabular-nums font-semibold" value={f.asking_price ? Number(f.asking_price).toLocaleString("ko-KR") : ""} onChange={(e) => set("asking_price", digits(e.target.value))} placeholder="예: 23,000,000" />, f.asking_price ? manwon(Number(f.asking_price)) : undefined)}
              {field("최저가 (내부만)", <Input disabled={!canEdit} inputMode="numeric" className="text-right tabular-nums" value={f.min_price ? Number(f.min_price).toLocaleString("ko-KR") : ""} onChange={(e) => set("min_price", digits(e.target.value))} placeholder="협상 하한" />, "마켓에 안 나가요")}
              {field("연식", <Input disabled={!canEdit} inputMode="numeric" value={f.model_year} onChange={(e) => set("model_year", digits(e.target.value).slice(0, 4))} placeholder="예: 2019" />)}
              {field("사용시간 (시간)", <>
                <Input disabled={!canEdit} inputMode="numeric" value={f.hours} onChange={(e) => set("hours", digits(e.target.value))} placeholder="예: 820" />
                {canEdit && !f.hours && repairHours && <button type="button" className="min-h-9 text-left text-xs font-semibold text-primary" onClick={() => set("hours", String(repairHours))}>수리 때 적은 {repairHours.toLocaleString("ko-KR")}시간 넣기</button>}
              </>)}
              {field("마력", <Input disabled={!canEdit} inputMode="numeric" value={f.horsepower} onChange={(e) => set("horsepower", digits(e.target.value))} placeholder="예: 113" />)}
              {hasRows && field("조수", <Input disabled={!canEdit} inputMode="numeric" value={f.rows_count} onChange={(e) => set("rows_count", digits(e.target.value).slice(0, 2))} placeholder="예: 6" />)}
              {field("등급", <div className="flex gap-1">{(["A", "B", "C"] as const).map((g) => chip(f.grade === g, g, () => set("grade", f.grade === g ? "" : g), g))}</div>, "A 아주 좋음 · B 보통 · C 손볼 곳 있음")}
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer w-fit"><Checkbox disabled={!canEdit} checked={f.price_negotiable} onCheckedChange={(v) => set("price_negotiable", !!v)} />가격 협의 가능</label>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("타이어·궤도 상태", <div className="flex flex-wrap gap-1">{TIRES.map((t) => chip(f.tire_condition === t, t, () => set("tire_condition", f.tire_condition === t ? "" : t)))}</div>)}
              {field("전시 위치", <div className="flex flex-wrap gap-1 items-center">{REGIONS.map((r) => chip(f.region === r, r.replace("전남 ", ""), () => set("region", f.region === r ? "" : r), r))}
                <Input disabled={!canEdit} className="h-8 w-32" value={REGIONS.includes(f.region) ? "" : f.region} onChange={(e) => set("region", e.target.value)} placeholder="다른 곳" /></div>)}
            </div>
            {field("특징", <div className="flex flex-wrap gap-1.5">{HIGHLIGHTS.map((h) => chip(f.highlights.includes(h), h, () => set("highlights", f.highlights.includes(h) ? f.highlights.filter((x) => x !== h) : [...f.highlights, h])))}</div>)}
            {field("설명", <Textarea disabled={!canEdit} rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="정비한 곳, 바꾼 부품, 포함된 작업기, 사용 이력 등" maxLength={4000} />)}
          </section>

          {canSeeCosts && m && !sold && (
            <UsedCostSection asking={num(f.asking_price)} canEdit={canEdit}
              machine={{ id: m.id, model_name: m.model_name, manufacturer: m.manufacturer, serial_number: m.serial_number, classification: m.classification, entry_date: m.entry_date, purchase_price: m.purchase_price, storage_location: m.storage_location }} />
          )}
          {canSeeCosts && m && sold && (
            <p className="text-xs text-muted-foreground rounded-xl border px-3 py-2">팔린 기계의 원가·손익은 <Link to={`/machines/${m.id}`} onClick={() => onOpenChange(false)} className="text-primary">기계 상세 「원가 · 손익」</Link>이나 위쪽 「손익·매출」에서 봐요.</p>
          )}

          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold flex-1">마켓 사진 <span className="font-normal text-xs text-muted-foreground">누른 순서대로 · 1번이 대표 · {f.photo_ids.length}장</span></h3>
              {canEdit && <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => setShowUpload((v) => !v)}><ImagePlus className="h-4 w-4" />사진 올리기<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showUpload && "rotate-180")} /></Button>}
            </div>
            {photos.length === 0 ? <p className="text-sm text-muted-foreground rounded-2xl border border-dashed p-4 text-center">이 기계 사진이 없어요. 「사진 올리기」로 찍어 올리세요.</p> : (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {photos.map((p) => {
                  const n = f.photo_ids.indexOf(p.id);
                  return (
                    <div key={p.id} className={cn("relative aspect-square rounded-xl overflow-hidden border-2", n >= 0 ? "border-primary" : "border-transparent")}>
                      <button type="button" disabled={!canEdit} className="h-full w-full bg-muted" onClick={() => togglePhoto(p.id)} aria-label={n >= 0 ? `${n + 1}번 사진 빼기` : "마켓 사진으로 고르기"}>
                        {p.url && <img src={p.url} alt="" className={cn("h-full w-full object-cover", n < 0 && "opacity-60")} loading="lazy" />}
                      </button>
                      {n >= 0 && <span className="absolute top-1 left-1 rounded-full bg-primary text-primary-foreground text-xs font-bold h-6 min-w-6 px-1.5 flex items-center justify-center">{n + 1}</span>}
                      {n > 0 && canEdit && <button type="button" onClick={() => makeCover(p.id)} className="absolute bottom-1 right-1 rounded-full bg-background/85 p-1" aria-label="대표 사진으로"><Star className="h-3.5 w-3.5" /></button>}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">고른 사진만 마켓에 나가요. 사람 얼굴·차 번호판·고객 집이 보이는 사진은 고르지 마세요.</p>
            {showUpload && <div className="rounded-2xl border p-3"><MachinePhotoManager machineId={row.machine_id} /></div>}
          </section>

          <section className="space-y-3 rounded-2xl border p-3">
            <h3 className="text-sm font-bold flex items-center gap-1.5"><UserRound className="h-4 w-4" />전 주인 · 면세유 <span className="font-normal text-xs text-muted-foreground">우리끼리만 봐요</span></h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("전 주인 이름", <Input disabled={!canEdit} value={f.prev_owner_name} onChange={(e) => set("prev_owner_name", e.target.value)} placeholder="예: 김영수" maxLength={40} />,
                row.prev_owner_customer_id ? "중고 인수한 고객에서 가져왔어요" : "사 온 중고면 판 사람 이름을 적어 주세요")}
              {field("전 주인 연락처", <Input disabled={!canEdit} inputMode="tel" value={f.prev_owner_phone} onChange={(e) => set("prev_owner_phone", e.target.value)} placeholder="010-" maxLength={30} />)}
            </div>
            {row.prev_owner_customer_id && <Link to={`/customers/${row.prev_owner_customer_id}`} onClick={() => onOpenChange(false)} className="text-xs text-primary inline-flex items-center gap-0.5">전 주인 고객 정보<ExternalLink className="h-3 w-3" /></Link>}
            {field("면세유 카드", <div className="flex flex-wrap gap-1.5 items-center"><Fuel className="h-4 w-4 text-muted-foreground" />{(["pending", "done", "na"] as FuelCardStatus[]).map((s) => chip(f.fuel_card_status === s, FUEL_CARD_LABEL[s].replace("면세유 ", ""), () => set("fuel_card_status", s), s))}</div>,
              "전 주인 면세유 카드에서 이 기계를 빼야 새 주인에게 넘길 수 있어요")}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-bold">판매자 · 내부 메모</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("판매자 이름", <Input disabled={!canEdit} value={f.seller_name} onChange={(e) => set("seller_name", e.target.value)} placeholder={seller?.name ?? "광문농기"} maxLength={40} />)}
              {field("연락처", <Input disabled={!canEdit} value={f.seller_phone} onChange={(e) => set("seller_phone", e.target.value)} placeholder={seller?.phone || "대표 번호"} maxLength={30} />, "비우면 대표 사업자 번호로 나가요")}
            </div>
            {field("내부 메모", <Textarea disabled={!canEdit} rows={2} value={f.memo} onChange={(e) => set("memo", e.target.value)} placeholder="정비할 것, 손님 문의, 흥정 내용 (마켓에 안 나가요)" maxLength={2000} />)}
          </section>

          <section className={cn("rounded-2xl border p-3 space-y-3", f.publish_market && !problems.length ? "border-emerald-500/40 bg-emerald-500/5" : "")}>
            <div className="flex items-center gap-3">
              <Globe className="h-5 w-5 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">market.gwangmun.com에 올리기</p>
                <p className="text-[11px] text-muted-foreground">켜면 공개 매물 목록에 나가요. 팔리면 판매완료로 바뀌고 30일 뒤 목록에서 빠져요.</p>
              </div>
              <Switch disabled={!canEdit || sold} checked={f.publish_market} onCheckedChange={(v) => set("publish_market", v)} aria-label="마켓에 올리기" />
            </div>
            {f.publish_market && problems.length > 0 && <ul className="text-xs text-amber-700 dark:text-amber-300 space-y-0.5">{problems.map((p) => <li key={p}>• {p}</li>)}</ul>}
            <div className="rounded-xl border bg-card overflow-hidden flex">
              <div className="w-28 sm:w-36 shrink-0 bg-muted">{preview.images[0] ? <img src={preview.images[0]} alt="" className="h-full w-full object-cover aspect-[4/3]" /> : <div className="aspect-[4/3] flex items-center justify-center text-xs text-muted-foreground">사진 없음</div>}</div>
              <div className="p-2.5 min-w-0 text-sm space-y-0.5">
                <p className="text-[11px] text-muted-foreground">마켓에 보이는 모습</p>
                <p className="font-bold truncate">{preview.title}</p>
                <p className="text-primary font-extrabold">{preview.price ? manwon(preview.price) : "가격 미정"}{preview.price_negotiable ? <span className="ml-1 text-[11px] font-normal text-muted-foreground">협의 가능</span> : null}</p>
                <p className="text-xs text-muted-foreground truncate">{[preview.year && `${preview.year}년식`, preview.hours ? `${preview.hours.toLocaleString("ko-KR")}시간` : "", preview.horsepower ? `${preview.horsepower}마력` : "", preview.rows_count ? `${preview.rows_count}조` : "", preview.region].filter(Boolean).join(" · ")}</p>
                <p className="text-[11px] text-muted-foreground truncate">{preview.seller_name} {preview.seller_phone} · 사진 {preview.images.length}장</p>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">매입가·최저가·내부 메모·제조번호·고객 정보는 마켓에 나가지 않아요.</p>
          </section>
        </div>
        {m && <StorageLocationDialog open={locOpen} onOpenChange={setLocOpen} machineId={m.id} value={storageLocationForSave(m.storage_location) ?? ""} />}
        {m && sellOpen && (
          <MachineSaleDialog open={sellOpen} onOpenChange={setSellOpen} initialPrice={draft.asking_price ? String(draft.asking_price) : ""}
            machine={{ id: m.id, model_name: m.model_name, serial_number: m.serial_number, manufacturer: m.manufacturer, machine_type: "중고기계", entry_date: m.entry_date, purchase_price: m.purchase_price }}
            onSold={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
