import { useState, useEffect } from "react";
import { SheetRow } from "@/types/operations";
import { supabase } from "@/integrations/supabase/client";
import { StaffPicker } from "@/components/StaffPicker";
import { notifyAssignees } from "@/lib/assignments";
import { useToast } from "@/hooks/use-toast";
import { CustomerSearchInput } from "@/components/CustomerSearchInput";
import { MachineSearchInput } from "@/components/MachineSearchInput";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Check, ShieldCheck, Trash2, UserRound, Warehouse, Wrench } from "lucide-react";
import { kindsLabel, mentionsInsurance, toggleKind, workKinds, type WorkKinds } from "@/lib/boardInsurance";
import { mirrorToSheet, localRowIndex, sheetNameOf, recordToSheetValues, sheetRowIndexFrom } from "@/lib/operationRows";
import { OP_STATUS_META, OP_STATUS_ORDER, boardStatus, oddStatusLabel, sheetDateToday } from "@/lib/operationStatus";
import { RowAuthorship } from "@/components/operations/RowAuthorship";
import { cn } from "@/lib/utils";
import { StockMachineField, useBoardMachine } from "@/components/operations/StockMachineField";
import { BuyerLine, buyerOfRow, type BoardBuyer } from "@/components/operations/BoardPrepDialog";
import { setBoardBuyer } from "@/components/operations/stockBoardData";
import { CustomerPickerDialog } from "@/components/quotes/PickerDialogs";
import { BOARD_MACHINE_TYPES, stockRowFields, type BoardStockMachine } from "@/lib/stockBoard";
import { boardOtherMachine } from "@/lib/otherMachine";
import { HoursInput, KindPick, WaitField } from "@/components/operations/BoardKindFields";
import { autoKind, hoursOf, type WorkKind } from "@/lib/boardKind";
import { useOtherMachines } from "@/components/machines/otherMachineData";
import { OtherMachineNote } from "@/components/StatusBadge";

const MACHINE_TYPES = BOARD_MACHINE_TYPES;
const GONE = "이 작업을 찾지 못했어요. 다른 사람이 지웠거나 옮겼을 수 있으니 새로고침해 주세요.";

interface FormData {
  status: string;
  name: string;
  machine: string;      // 기계 종류 (농업용 트랙터 / 콤바인 / 이앙기 / 기타)
  model: string;        // 품목 (모델명, 예: YR60DZ-F)
  serial_number: string; // 제조번호
  phone: string;
  address: string;
  location: string;
  technician: string;
  request: string;
  entryDate: string;
  repairStart: string;
  repairDone: string;
  exitDate: string;
  contact: string;
  contactNote: string;
  note: string;
}

function rowToForm(row?: SheetRow): FormData {
  if (!row) return {
    status: "입고대기", name: "", machine: "", model: "", serial_number: "",
    phone: "", address: "", location: "", technician: "", request: "",
    entryDate: "", repairStart: "", repairDone: "", exitDate: "",
    contact: "", contactNote: "", note: "",
  };
  return {
    // 적힌 글자 그대로 둔다 (「입고대기중」「부품대기」 등). 단계를 누를 때만 바뀐다
    status: row.status_label || "",
    name: row.손님성명,
    machine: row.기계,
    model: row.품목,
    serial_number: row.제조번호 || "",
    phone: row.전화번호,
    address: row.주소,
    location: row.위치,
    technician: row.수리기사,
    request: row.손님요구사항,
    entryDate: row.입고일,
    repairStart: row.수리시작일,
    repairDone: row.수리완료일,
    exitDate: row.출고일,
    contact: row.연락여부,
    contactNote: row.연락사항,
    note: row.비고,
  };
}

/** 날짜 칸: 시트와 같은 모양(2026. 12. 4)으로 「오늘」을 한 번에 넣는다 */
function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="relative">
        <Input value={value} onChange={e => onChange(e.target.value)} placeholder="날짜 없음" className={cn(!value && "pr-16")} aria-label={label} />
        {!value && (
          <button
            type="button"
            onClick={() => onChange(sheetDateToday())}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-lg text-xs font-semibold text-primary hover:bg-primary/10"
          >오늘</button>
        )}
      </div>
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  row?: SheetRow | null;
  branch: "장흥" | "강진";
  /** 새 작업을 이 재고 기계로 미리 채워 연다 (중고 매물·기계 상세의 「작업현황판에 올리기」) */
  stockMachineId?: string | null;
}

export function RowFormModal({ open, onClose, onSuccess, row, branch, stockMachineId }: Props) {
  const [form, setForm] = useState<FormData>(rowToForm(row || undefined));
  const [formBranch, setFormBranch] = useState<"장흥" | "강진">(branch);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  // 재고 기계 작업: 손님 대신 우리 재고(중고·새) 기계를 고친다 → 수리이력으로 넘기면 청구 없는 재고 수리
  const [stockMode, setStockMode] = useState(false);
  const [stockMachine, setStockMachine] = useState<BoardStockMachine | null>(null);
  // 재고 기계를 살 손님 (출고 손님): 정해 두면 현황판에 「손님 님께 출고」, 출고 완료 때 이 손님으로 판매 처리 (그 전엔 바꿀 수 있음)
  const [buyer, setBuyer] = useState<BoardBuyer | null>(null);
  const [buyerPick, setBuyerPick] = useState(false);
  // 이 작업에 들어 있는 수리: 보험수리(보험사 청구) / 일반 수리(손님 청구) — 둘 다일 수 있다
  const [kinds, setKinds] = useState<WorkKinds>({ insurance: false, general: true });
  // 기계 사용시간 · 하는 일(안 고르면 재고 새 기계는 세팅, 나머지는 수리) · 기다리는 부품
  const [hours, setHours] = useState(""), [workKind, setWorkKind] = useState<WorkKind | null>(null), [waiting, setWaiting] = useState("");
  const presetId = row ? null : stockMachineId ?? null;
  const { data: linkedMachine } = useBoardMachine(open ? row?._machineId ?? presetId : null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { toast } = useToast();
  const isEdit = !!row;
  // 등록된 타사기계(다른 곳에서 산 손님 기계)와 맞으면 접수 때 바로 알린다
  const { data: otherMachines = [] } = useOtherMachines(open);
  const otherHit = !stockMode && otherMachines.length > 0
    ? boardOtherMachine({ customerId: selectedCustomerId, customerName: form.name, phone: form.phone, model: form.model, serial: form.serial_number }, otherMachines)
    : null;

  useEffect(() => {
    if (open) {
      setForm(rowToForm(row || undefined));
      setFormBranch(row?._branch as "장흥" | "강진" ?? branch);
      setSelectedCustomerId(null);
      setConfirmDelete(false);
      setStockMode(!!row?._machineId || !!presetId);
      setStockMachine(null);
      setBuyer(row ? buyerOfRow(row) : null);
      setKinds(row ? workKinds(row) : { insurance: false, general: true });
      setHours(row?._hours ? String(row._hours) : ""); setWorkKind(row?._workKind ?? null); setWaiting(row?._waitingFor ?? "");
    }
  }, [open, row, branch, presetId]);

  // 이어 둔 재고 기계는 따로 읽어 온다 (지워진 기계면 손님 기계 작업으로 돌아감)
  useEffect(() => {
    if (open && row?._machineId && linkedMachine !== undefined) {
      if (linkedMachine) setStockMachine((cur) => cur ?? linkedMachine);
      else setStockMode(false);
    }
  }, [open, row, linkedMachine]);

  const pickStock = (m: BoardStockMachine) => {
    setStockMachine(m);
    setForm((prev) => ({ ...prev, ...stockRowFields(m, prev.location) }));
  };
  // 재고 기계를 정해 놓고 연 새 작업: 그 기계로 칸을 채운다
  useEffect(() => {
    if (open && presetId && linkedMachine?.id === presetId) { setStockMachine(linkedMachine); setForm((prev) => ({ ...prev, ...stockRowFields(linkedMachine, prev.location) })); }
  }, [open, presetId, linkedMachine]);
  const switchMode = (stock: boolean) => {
    if (stock === stockMode) return;
    setStockMode(stock);
    if (!stock) {
      // 손님 기계로 돌아가면 재고 기계로 채운 이름만 비운다 (기계·모델은 남겨 둔다)
      setStockMachine(null);
      setForm((prev) => ({ ...prev, name: prev.name.startsWith("재고 ") ? "" : prev.name }));
    }
  };

  const set = (key: keyof FormData, val: string) => setForm(prev => ({ ...prev, [key]: val }));

  const handleSave = async () => {
    if (stockMode && !stockMachine) {
      toast({ title: "재고 기계를 골라 주세요", description: "손님 기계면 위에서 「손님 기계」를 눌러 주세요.", variant: "destructive" });
      return;
    }
    if (!form.name.trim()) {
      toast({ title: "이름을 입력하세요", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const sheetName = sheetNameOf(formBranch);
      // 입력자(올린 사람)·마지막 수정한 사람은 DB가 로그인한 계정으로 적는다 — 여기서 보내지 않는다
      const record = {
        branch: formBranch,
        source_tab: "active" as const,
        status_label: form.status || null,
        customer_name: form.name.trim(),
        machine: form.machine || null,
        model: form.model || null,
        phone: form.phone || null,
        address: form.address || null,
        location: form.location || null,
        technician: form.technician || null,
        requirements: form.request || null,
        serial_number: form.serial_number.trim() || null,
        entry_date: form.entryDate || null,
        repair_start_date: form.repairStart || null,
        repair_done_date: form.repairDone || null,
        dispatch_date: form.exitDate || null,
        contacted: form.contact || null,
        contact_note: form.contactNote || null,
        notes: form.note || null,
        // 앱 전용: 재고 기계 작업이면 그 기계 (시트에는 안 간다)
        machine_id: stockMode && stockMachine ? stockMachine.id : null,
        // 앱 전용: 재고 기계를 살 손님 (판매 처리는 출고할 때)
        buyer_customer_id: stockMode && stockMachine ? buyer?.id ?? null : null,
        // 앱 전용: 보험수리 / 일반 수리 (재고 기계는 일반). 보험을 끄면 보험수리 건 연결도 끊긴다(DB)
        insurance_work: !stockMode && kinds.insurance,
        general_work: stockMode || !kinds.insurance ? true : kinds.general,
        machine_hours: hoursOf(hours), work_kind: workKind, waiting_for: waiting.trim() || null,
      };
      const values = recordToSheetValues(record);

      let backupOk = true;
      let savedId: string | undefined;
      if (isEdit && row) {
        if (row._branch !== formBranch) {
          // 지점 옮기기: 지우고 새로 넣지 않고 같은 작업을 옮긴다 (변경 기록·조달 메모·수리내역이 따라감).
          // 시트 백업은 새 지점에 붙인 뒤, 앱 저장이 되면 옛 지점 줄을 비운다.
          const add = await mirrorToSheet({ action: "addRow", sheetName, values });
          const sheetIdx = add.ok ? sheetRowIndexFrom(add.data) : undefined;
          const dropNewSheetRow = async () => { if (sheetIdx && sheetIdx > 0) await mirrorToSheet({ action: "clearRow", sheetName, rowIndex: sheetIdx }); };
          backupOk = add.ok;
          const move = (ri: number) => (supabase as any).from("operation_rows").update({ ...record, row_index: ri })
            .eq("branch", row._branch).eq("source_tab", "active").eq("row_index", row._rowIndex).select("id");
          let { data: moved, error } = await move(sheetIdx ?? localRowIndex());
          // 새 지점에서 그 행 번호를 다른 작업이 쓰고 있으면 앱 전용 번호로 옮긴다 (시트 줄은 비움)
          if (error?.code === "23505" && sheetIdx) {
            await dropNewSheetRow();
            backupOk = false;
            ({ data: moved, error } = await move(localRowIndex()));
          }
          if (!error && !moved?.length) error = { message: GONE };
          savedId = moved?.[0]?.id;
          if (error) {
            if (backupOk) await dropNewSheetRow();
            throw new Error(error.message);
          }
          if (row._rowIndex > 0) await mirrorToSheet({ action: "clearRow", sheetName: sheetNameOf(row._branch), rowIndex: row._rowIndex });
        } else {
          const { data: updated, error } = await (supabase as any).from("operation_rows").update(record)
            .eq("branch", row._branch).eq("source_tab", "active").eq("row_index", row._rowIndex).select("id");
          if (error) throw new Error(error.message);
          if (!updated?.length) throw new Error(GONE);
          savedId = updated[0].id;
          if (row._rowIndex > 0) {
            backupOk = (await mirrorToSheet({ action: "updateRowWithoutSerial", sheetName, rowIndex: row._rowIndex, values })).ok;
          }
        }
        // 다른 재고 기계로 바꾸면 DB가 출고 준비·손님을 새로 시작한다 → 고른 손님은 다시 걸어 둔다
        if (stockMode && buyer && savedId && row._machineId && stockMachine && row._machineId !== stockMachine.id) {
          await setBoardBuyer(savedId, buyer.id).catch(() => undefined);
        }
        toast({ title: "수정 완료", description: backupOk ? undefined : "앱에는 저장됐고, 구글시트 백업만 실패했어요." });
      } else {
        const add = await mirrorToSheet({ action: "addRow", sheetName, values });
        const sheetIdx = add.ok ? sheetRowIndexFrom(add.data) : undefined;
        const dropNewSheetRow = async () => { if (sheetIdx && sheetIdx > 0) await mirrorToSheet({ action: "clearRow", sheetName, rowIndex: sheetIdx }); };
        backupOk = add.ok;
        const insert = (ri: number) => (supabase as any).from("operation_rows").insert({ ...record, row_index: ri });
        let { error } = await insert(sheetIdx ?? localRowIndex());
        // 같은 행 번호가 앱에 이미 있으면(시트를 손으로 고친 경우) 남의 작업을 덮어쓰지 않고 앱 전용 번호로 넣는다 (시트 줄은 비움)
        if (error?.code === "23505" && sheetIdx) {
          await dropNewSheetRow();
          backupOk = false;
          ({ error } = await insert(localRowIndex()));
        }
        if (error) {
          if (backupOk) await dropNewSheetRow();
          throw new Error(error.message);
        }
        toast(backupOk ? { title: "추가 완료" } : { title: "앱에 저장됐어요", description: "구글시트 백업은 실패했어요." });
        if (!stockMode && kinds.insurance) {
          toast({ title: "보험수리 건도 이어 주세요", description: "작업현황판에서 이 작업의 「보험」 표시를 누르면 보험수리 건을 잇거나 새로 만들 수 있어요." });
        }
      }

      void notifyAssignees(form.technician, isEdit ? row?.수리기사 : null, {
        title: `작업 배정 · ${form.name}`,
        body: [form.machine, form.model, form.request].filter(Boolean).join(" · ").slice(0, 160),
        url: "/dashboard/operations",
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      toast({ title: "오류", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!row) return;
    setDeleting(true);
    try {
      const { error: operationDeleteError } = await supabase
        .from("operation_rows")
        .delete()
        .eq("branch", row._branch)
        .eq("source_tab", "active")
        .eq("row_index", row._rowIndex);
      if (operationDeleteError) throw operationDeleteError;
      if (row._rowIndex > 0) await mirrorToSheet({ action: "clearRow", sheetName: sheetNameOf(row._branch), rowIndex: row._rowIndex });
      toast({ title: "삭제 완료", description: "누가 지웠는지는 「변경 기록」에 남고, 거기서 되살릴 수 있어요." });
      onSuccess();
      onClose();
    } catch (err: any) {
      toast({ title: "삭제 오류", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  // 판에서 보일 단계: 적힌 글자(「입고대기중」「부품대기」…)와 날짜로 판과 같은 규칙
  const shownStatus = boardStatus(form.status, { 입고일: form.entryDate, 수리시작일: form.repairStart, 수리완료일: form.repairDone, 출고일: form.exitDate });
  const oddLabel = oddStatusLabel(form.status);

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "작업 수정" : "새 작업 추가"}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">

          {/* 지점 선택 */}
          <div className="col-span-2">
            <Label>지점</Label>
            <div className="flex gap-2 mt-1">
              {(["장흥", "강진"] as const).map(b => (
                <Button key={b} type="button" size="sm"
                  variant={formBranch === b ? "default" : "outline"}
                  onClick={() => setFormBranch(b)} className="flex-1"
                >{b}</Button>
              ))}
            </div>
          </div>

          {/* 진행상태: 판 위 상태 카드와 같은 6단계·같은 색. 판에서 보이는 단계가 골라진 채로 열린다 */}
          <div className="col-span-2">
            <Label id="op-status-label">진행상태</Label>
            <div role="radiogroup" aria-labelledby="op-status-label" className="mt-1 grid grid-cols-3 gap-1.5">
              {OP_STATUS_ORDER.map(st => {
                const m = OP_STATUS_META[st];
                const on = shownStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set("status", st)}
                    className={cn(
                      "h-11 rounded-xl text-sm flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors",
                      on ? cn(m.badge, "ring-2 ring-inset font-bold") : "border border-border/70 bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {on ? <Check className="h-3.5 w-3.5" /> : <i className="w-2 h-2 rounded-full shrink-0" style={{ background: m.color }} />}
                    {st}
                  </button>
                );
              })}
            </div>
            {oddLabel && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                지금 적힌 상태: 「{oddLabel}」 — 판에서는 「{shownStatus}」 칸에 보여요. 맞는 단계를 누르면 바뀌어요.
              </p>
            )}
          </div>

          {/* 누구 기계인지: 손님 기계 / 재고 기계(중고·새) */}
          <div className="col-span-2">
            <Label id="op-owner-label">누구 기계예요?</Label>
            <div role="radiogroup" aria-labelledby="op-owner-label" className="mt-1 grid grid-cols-2 gap-1.5">
              {([[false, "손님 기계", UserRound], [true, "재고 기계 (중고·새)", Warehouse]] as const).map(([stock, label, Icon]) => (
                <button key={label} type="button" role="radio" aria-checked={stockMode === stock} onClick={() => switchMode(stock)}
                  className={cn("h-11 rounded-xl text-sm flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors",
                    stockMode === stock ? "bg-primary/10 text-primary ring-2 ring-inset ring-primary/60 font-bold" : "border border-border/70 bg-card text-muted-foreground hover:text-foreground")}>
                  <Icon className="h-4 w-4" />{label}
                </button>
              ))}
            </div>
            {stockMode && (
              <div className="mt-2 space-y-1.5">
                <StockMachineField value={stockMachine} onPick={pickStock} onClear={() => setStockMachine(null)} />
                <p className="text-xs text-muted-foreground">팔려고 고치는 우리 기계예요. 「수리이력으로 전환」하면 손님 청구 없이 그 기계의 정비 원가로 들어가요.</p>
                <div className="rounded-xl border p-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">살 손님 (출고 손님)</span>
                    {buyer ? <BuyerLine name={buyer.name} /> : <span className="text-xs text-muted-foreground">아직 안 정함</span>}
                    <div className="ml-auto flex gap-1.5">
                      <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setBuyerPick(true)}>{buyer ? "바꾸기" : "손님 고르기"}</Button>
                      {buyer && <Button type="button" size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => setBuyer(null)}>지우기</Button>}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">팔린 기계면 손님을 골라 두세요. 현황판에 누구에게 나갈 기계인지 보이고, <b className="text-foreground">출고 완료 때 이 손님으로 판매 처리</b>해요. 그 전에 손님이 바뀌면 여기서 바꾸면 돼요.</p>
                </div>
              </div>
            )}
          </div>

          {/* 수리 구분: 보험수리 / 일반 수리 (둘 다 가능) — 재고 기계는 일반만 */}
          {!stockMode && (
            <div className="col-span-2">
              <Label id="op-kind-label">수리 구분</Label>
              <div role="group" aria-labelledby="op-kind-label" className="mt-1 grid grid-cols-2 gap-1.5">
                {([["insurance", "보험수리", ShieldCheck], ["general", "일반 수리 (손님 청구)", Wrench]] as const).map(([which, label, Icon]) => {
                  const on = kinds[which];
                  return (
                    <button key={which} type="button" role="checkbox" aria-checked={on}
                      onClick={() => setKinds((k) => toggleKind(k, which))}
                      className={cn("h-11 rounded-xl text-sm flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors",
                        on ? (which === "insurance" ? "bg-sky-500/15 text-sky-800 dark:text-sky-200 ring-2 ring-inset ring-sky-500/50 font-bold" : "bg-primary/10 text-primary ring-2 ring-inset ring-primary/60 font-bold")
                          : "border border-border/70 bg-card text-muted-foreground hover:text-foreground")}>
                      {on ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}{label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {kindsLabel(kinds)}{kinds.insurance && kinds.general ? " — 보험이랑 일반 수리를 같이 해요. 수리내역에서 부품마다 나누면 일반만 손님에게 청구돼요." : kinds.insurance ? " — 손님 청구(수리이력)로는 안 넘어가요." : ""}
              </p>
              {!kinds.insurance && mentionsInsurance(form.request, form.note) && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  요구사항·비고에 「보험」이 있어요.{" "}
                  <button type="button" className="font-semibold underline" onClick={() => setKinds((k) => ({ ...k, insurance: true }))}>보험수리 켜기</button>
                </p>
              )}
            </div>
          )}

          {!stockMode && <>
          {/* 손님 성함 */}
          <div>
            <Label>손님 성함 *</Label>
            <CustomerSearchInput
              value={form.name}
              onChange={v => set("name", v)}
              onSelect={c => {
                set("name", c.name);
                set("phone", c.phone || "");
                set("address", c.address || "");
                setSelectedCustomerId(c.id);
              }}
            />
          </div>

          {/* 전화번호 */}
          <div>
            <Label>전화번호</Label>
            <Input value={form.phone} onChange={e => set("phone", e.target.value)} />
          </div>
          </>}

          {/* 기계 종류 — Select */}
          <div>
            <Label>기계</Label>
            <Select value={form.machine} onValueChange={v => set("machine", v)}>
              <SelectTrigger>
                <SelectValue placeholder="기계 선택" />
              </SelectTrigger>
              <SelectContent>
                {MACHINE_TYPES.map(t => (
                  <SelectItem key={t} value={t}>{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 품목 (모델명) — 검색 지원 */}
          <div>
            <Label>품목 (모델명)</Label>
            <MachineSearchInput
              value={form.model}
              customerId={selectedCustomerId}
              onChange={v => set("model", v)}
              onSelect={m => {
                set("model", m.model_name);
              }}
              placeholder="모델명 검색 또는 직접 입력"
            />
          </div>

          {/* 접수할 때 타사기계(다른 곳에서 산 손님 기계)인지 바로 보이게 */}
          {otherHit && <OtherMachineNote className="col-span-2 mt-0" />}

          {/* S/N — 앱 내부에서만 관리 */}
          <div className="col-span-2">
            <Label>S/N (앱 전용)</Label>
            <Input
              value={form.serial_number}
              onChange={e => set("serial_number", e.target.value)}
              placeholder="비워 두거나 번호 입력"
              className="font-mono"
            />
            <p className="mt-1 text-xs text-muted-foreground">구글 시트에는 저장되지 않습니다.</p>
          </div>

          {/* 기계 사용시간 · 하는 일 · 기다리는 부품 (앱 전용) */}
          <div className="col-span-2">
            <Label htmlFor="op-hours">기계 사용시간</Label>
            <HoursInput id="op-hours" value={hours} onChange={setHours} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label>하는 일</Label>
            <KindPick value={workKind ?? autoKind(form.name)} onPick={setWorkKind} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label>기다리는 부품</Label>
            <WaitField value={waiting} onChange={setWaiting} />
          </div>

          {/* 주소 (재고 기계는 없음) */}
          {!stockMode && (
            <div>
              <Label>주소</Label>
              <Input value={form.address} onChange={e => set("address", e.target.value)} />
            </div>
          )}

          {/* 위치 */}
          <div className={cn(stockMode && "col-span-2")}>
            <Label>위치</Label>
            <Input value={form.location} onChange={e => set("location", e.target.value)} />
          </div>

          {/* 수리기사 */}
          <div>
            <Label>수리기사</Label>
            <StaffPicker pushHint multiple value={form.technician} onChange={v => set("technician", v)} placeholder="기사 선택 (여러 명 가능)" />
          </div>

          {/* 연락여부 */}
          <div>
            <Label>연락여부</Label>
            <Input value={form.contact} onChange={e => set("contact", e.target.value)} />
          </div>

          {/* 손님 요구사항 */}
          <div className="col-span-2">
            <Label>손님 요구사항</Label>
            <Textarea value={form.request} onChange={e => set("request", e.target.value)} rows={2} />
          </div>

          {/* 날짜 필드들 */}
          <DateField label="입고일" value={form.entryDate} onChange={v => set("entryDate", v)} />
          <DateField label="수리시작일" value={form.repairStart} onChange={v => set("repairStart", v)} />
          <DateField label="수리완료일" value={form.repairDone} onChange={v => set("repairDone", v)} />
          <DateField label="출고일" value={form.exitDate} onChange={v => set("exitDate", v)} />

          {/* 연락사항 / 견적 */}
          <div className="col-span-2">
            <Label>연락사항 / 견적</Label>
            <Input value={form.contactNote} onChange={e => set("contactNote", e.target.value)} />
          </div>

          {/* 비고 */}
          <div className="col-span-2">
            <Label>비고</Label>
            <Input value={form.note} onChange={e => set("note", e.target.value)} />
          </div>

          {/* 입력자: 직접 쓰지 않고 자동 — 올린 사람·마지막 수정·변경 기록 */}
          <div className="col-span-2">
            <RowAuthorship row={isEdit ? row ?? null : null} />
          </div>
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          {isEdit && !confirmDelete && (
            <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}
              disabled={saving || deleting} className="sm:mr-auto">
              <Trash2 className="h-4 w-4 mr-1" /> 삭제
            </Button>
          )}
          {confirmDelete && (
            <div className="flex items-center gap-2 sm:mr-auto">
              <span className="text-sm text-destructive font-medium">정말 삭제하시겠습니까?</span>
              <Button size="sm" variant="destructive" onClick={handleDelete} disabled={deleting}>
                {deleting ? "삭제 중..." : "확인"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>취소</Button>
            </div>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving || deleting}>취소</Button>
          <Button onClick={handleSave} disabled={saving || deleting}>
            {saving ? "저장 중..." : isEdit ? "수정" : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <CustomerPickerDialog open={buyerPick} onOpenChange={setBuyerPick}
        onPick={(c) => { setBuyerPick(false); setBuyer({ id: c.id, name: c.name, phone: c.phone }); }} />
    </Dialog>
  );
}
