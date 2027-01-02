import { confirmAction } from "@/components/ui/confirmAction";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { SheetRow } from "@/types/operations";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Check, ExternalLink, Link2, Link2Off, Plus, ShieldCheck, Wrench } from "lucide-react";
import { useInsuranceRepairs, type InsuranceRepair } from "@/hooks/useInsurance";
import InsuranceRepairModal, { type InsurancePrefill } from "@/components/insurance/InsuranceRepairModal";
import { insuranceCandidates, kindsLabel, mentionsInsurance, toggleKind, workKinds, type WorkKinds } from "@/lib/boardInsurance";
import {
  insurancePrefillFromRow, linkRowInsurance, saveRowKinds, useInsuranceBoardLinks, useRefreshBoardInsurance,
} from "./boardInsuranceData";

const won = (n?: number | null) => (n == null ? "-" : `${n.toLocaleString()}원`);

/** 보험수리 건 한 줄 (고르기 목록·이어진 건 공통) */
function InsuranceLine({ r, action }: { r: InsuranceRepair; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border/70 bg-card px-3 py-2.5 flex items-start gap-2">
      <div className="flex-1 min-w-0 text-sm">
        <p className="font-semibold truncate">
          {r.customers?.name || "고객 미지정"}
          <span className="ml-1.5 text-xs font-medium text-muted-foreground">{r.machines?.model_name || "기계 미지정"}</span>
        </p>
        <p className="text-xs text-muted-foreground truncate">
          <span className="font-semibold text-sky-700 dark:text-sky-300">{r.status}</span>
          {r.insurance_companies?.name ? ` · ${r.insurance_companies.name}` : ""}
          {r.estimate_amount ? ` · 견적 ${won(r.estimate_amount)}` : ""}
          {` · ${r.created_at.slice(0, 10)} 등록`}
        </p>
        {r.description && <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{r.description}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * 작업현황판 한 작업의 보험수리 · 일반 수리.
 * 구분을 켜고 끄고, 보험수리 건을 잇거나(같은 손님 건 먼저) 작업 내용으로 새로 만든다.
 */
export function BoardInsuranceDialog({
  row, open, onOpenChange, onChanged,
}: {
  row: SheetRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const { data: repairs = [] } = useInsuranceRepairs();
  const { data: links } = useInsuranceBoardLinks();
  const refreshIns = useRefreshBoardInsurance();
  const [kinds, setKinds] = useState<WorkKinds>({ insurance: false, general: true });
  const [linkId, setLinkId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [modal, setModal] = useState<{ repair: InsuranceRepair | null; prefill: InsurancePrefill | null } | null>(null);

  useEffect(() => {
    if (open && row) {
      setKinds(workKinds(row));
      setLinkId(row._insuranceRepairId ?? null);
      setShowOthers(false);
    }
  }, [open, row]);

  const linked = useMemo(() => (linkId ? repairs.find((r) => r.id === linkId) ?? null : null), [repairs, linkId]);
  const { mine, others } = useMemo(() => {
    const elsewhere = new Set<string>();
    links?.forEach((l, insId) => { if (l.id !== row?._id) elsewhere.add(insId); });
    return insuranceCandidates({ customerName: row?.손님성명, phone: row?.전화번호 }, repairs, elsewhere);
  }, [links, repairs, row]);

  if (!row) return null;

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast({ title: ok });
      refreshIns();
      onChanged();
    } catch (e: any) {
      toast({ title: "저장하지 못했어요", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const flip = async (which: keyof WorkKinds) => {
    const next = toggleKind(kinds, which);
    if (next === kinds) {
      toast({ title: "하나는 켜 두어야 해요", description: "보험수리와 일반 수리 중 이 작업에 들어 있는 것을 골라 주세요." });
      return;
    }
    if (!next.insurance && linkId && !(await confirmAction("보험수리를 끄면 이어 둔 보험수리 건과의 연결도 끊어요. 보험수리 건 자체는 그대로 남아요. 끌까요?", "discard"))) return;
    void run(async () => {
      await saveRowKinds(row, next);
      setKinds(next);
      if (!next.insurance) setLinkId(null);
    });
  };

  const link = (id: string | null) =>
    run(async () => {
      await linkRowInsurance(row, id);
      setLinkId(id);
      if (id) setKinds((k) => ({ ...k, insurance: true }));
    }, id ? "보험수리 건과 이었어요" : "연결을 끊었어요");

  const createNew = async () => {
    setBusy(true);
    const prefill = await insurancePrefillFromRow(row);
    setBusy(false);
    setModal({ repair: null, prefill });
  };

  const KindButton = ({ which, icon: Icon, label, sub }: { which: keyof WorkKinds; icon: typeof ShieldCheck; label: string; sub: string }) => {
    const on = kinds[which];
    return (
      <button
        type="button" role="checkbox" aria-checked={on} disabled={busy} onClick={() => flip(which)}
        className={cn("rounded-xl px-3 py-2.5 text-left transition-colors border",
          on ? (which === "insurance" ? "bg-sky-500/15 border-sky-500/50 ring-1 ring-inset ring-sky-500/40" : "bg-primary/10 border-primary/50 ring-1 ring-inset ring-primary/40")
            : "bg-card border-border/70 text-muted-foreground hover:text-foreground")}
      >
        <span className={cn("flex items-center gap-1.5 text-sm font-bold", on && (which === "insurance" ? "text-sky-800 dark:text-sky-200" : "text-primary"))}>
          {on ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}{label}
        </span>
        <span className="block text-[11px] mt-0.5 text-muted-foreground">{sub}</span>
      </button>
    );
  };

  const hint = !kinds.insurance && mentionsInsurance(row.손님요구사항, row.비고);

  return (
    <>
      <Dialog open={open && !modal} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-sky-600" />
              <span className="truncate">보험수리 · 일반 수리 — {row.손님성명}</span>
            </DialogTitle>
            <p className="text-xs text-muted-foreground text-left">{[row._branch, row.기계, row.품목].filter(Boolean).join(" · ")}</p>
          </DialogHeader>

          <section className="space-y-2">
            <p className="text-sm font-semibold">이 작업에 들어 있는 수리</p>
            <div className="grid grid-cols-2 gap-2">
              <KindButton which="insurance" icon={ShieldCheck} label="보험수리" sub="보험사에 청구" />
              <KindButton which="general" icon={Wrench} label="일반 수리" sub="손님에게 청구" />
            </div>
            <p className="text-xs text-muted-foreground">
              지금: <b className="text-foreground">{kindsLabel(kinds)}</b>.{" "}
              {kinds.insurance && kinds.general
                ? "수리내역에서 부품마다 「보험」「일반」을 나눠 적으면, 일반 수리만 수리이력(손님 청구)으로 넘어가고 보험 부품은 보험 견적에 넣어요."
                : kinds.insurance
                ? "손님 청구(수리이력)로는 넘기지 않아요. 수리내역의 부품은 보험 견적에 넣어요."
                : "수리내역을 다 적으면 수리이력(손님 청구)으로 넘겨요."}
            </p>
            {hint && (
              <p className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                요구사항·비고에 「보험」이 적혀 있어요. 보험수리면 위에서 「보험수리」를 켜 주세요.
              </p>
            )}
          </section>

          {kinds.insurance && (
            <section className="space-y-2 pt-1">
              <p className="text-sm font-semibold">보험수리 건</p>
              {linkId ? (
                linked ? (
                  <InsuranceLine
                    r={linked}
                    action={
                      <div className="flex flex-col gap-1 shrink-0">
                        <Button size="sm" className="h-8" onClick={() => setModal({ repair: linked, prefill: null })}>
                          <ExternalLink className="h-3.5 w-3.5 mr-1" />열기
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" disabled={busy}
                          onClick={async () => { if (await confirmAction("이 보험수리 건과의 연결을 끊을까요? 보험수리 건은 그대로 남아요.", "discard")) void link(null); }}>
                          <Link2Off className="h-3.5 w-3.5 mr-1" />끊기
                        </Button>
                      </div>
                    }
                  />
                ) : <p className="text-xs text-muted-foreground">이어 둔 보험수리 건을 불러오는 중…</p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">아직 보험수리 건과 이어지지 않았어요. 이 손님 건이 있으면 잇고, 없으면 새로 만들어요.</p>
                  {mine.map((r) => (
                    <InsuranceLine key={r.id} r={r} action={
                      <Button size="sm" variant="outline" className="h-8 shrink-0" disabled={busy} onClick={() => void link(r.id)}>
                        <Link2 className="h-3.5 w-3.5 mr-1" />잇기
                      </Button>
                    } />
                  ))}
                  <Button className="w-full h-11 gap-1.5" disabled={busy} onClick={() => void createNew()}>
                    <Plus className="h-4 w-4" />이 작업으로 보험수리 새로 만들기
                  </Button>
                  {others.length > 0 && (
                    <div>
                      <button type="button" className="text-xs text-primary font-medium" onClick={() => setShowOthers((v) => !v)}>
                        {showOthers ? "다른 보험수리 건 접기" : `다른 보험수리 건에서 고르기 (${others.length})`}
                      </button>
                      {showOthers && (
                        <div className="mt-2 space-y-1.5">
                          {others.map((r) => (
                            <InsuranceLine key={r.id} r={r} action={
                              <Button size="sm" variant="outline" className="h-8 shrink-0" disabled={busy}
                                onClick={async () => { if (await confirmAction(`「${r.customers?.name || "고객 미지정"}」 보험수리 건을 「${row.손님성명}」 작업과 이을까요?`)) void link(r.id); }}>
                                <Link2 className="h-3.5 w-3.5 mr-1" />잇기
                              </Button>
                            } />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </DialogContent>
      </Dialog>

      <InsuranceRepairModal
        open={!!modal}
        onOpenChange={(v) => { if (!v) setModal(null); }}
        repair={modal?.repair ?? null}
        prefill={modal?.prefill ?? null}
        notice={modal && !modal.repair ? <>작업현황판 「{row.손님성명}」 작업과 이어져요. 저장하면 작업현황판에 <b>보험</b> 표시와 진행 단계가 보여요.</> : undefined}
        onSaved={(id, isNew) => {
          if (isNew && !linkId) void link(id);
          else refreshIns();
        }}
      />
    </>
  );
}
