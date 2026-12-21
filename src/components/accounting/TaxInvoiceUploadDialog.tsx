import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Chip } from "@/components/bank/BankParts";
import { won } from "@/components/purchases/purchaseData";
import {
  fmtBizNo, guessDirection, otherSide, ownGroups, ownKey, ownSide, pickableCompanies, readHometaxFile, safeInvoiceFileName, toInvoiceRows,
  type Direction, type HometaxFile, type TaxCompany,
} from "@/lib/hometaxExcel";
import { TAX_TYPE_LABEL } from "@/lib/taxType";
import { cn } from "@/lib/utils";
import { Note, Tile, Warn } from "./AccParts";
import { fetchExistingNums, invalidateTax, taxRpc } from "./taxInvoiceData";

type UploadResult = { inserted: number; duplicate: number; other_side: number; changed: number };
const MAX_ROWS = 3000;

/** 홈택스 매출·매입 목록 엑셀 올리기: 끌어다 놓기 → 사업장·새 건·중복 미리보기 → 넣기. 매입·지출은 만들지 않는다 */
export function TaxInvoiceUploadDialog({ companies, onClose, onDone }: { companies: TaxCompany[]; onClose: () => void; onDone?: (d: Direction, lastDate: string) => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; data: HometaxFile } | null>(null);
  const [direction, setDirection] = useState<Direction | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const read = async (f: File | undefined | null) => {
    if (!f) return;
    setReading(true); setErr(null); setFile(null); setPicked({});
    try {
      const data = await readHometaxFile(f);
      setFile({ name: safeInvoiceFileName(f.name), data });
      setDirection(guessDirection(data, companies));
    } catch (e) { setErr((e as Error).message); } finally { setReading(false); }
  };

  const d = file?.data;
  const groups = useMemo(() => (d && direction ? ownGroups(d.rows, direction, companies) : []), [d, direction, companies]);
  const companyOf = useMemo(() => Object.fromEntries(groups.map((g) => [g.key, g.companyId ?? picked[g.key] ?? null])), [groups, picked]);
  const missing = groups.filter((g) => !companyOf[g.key]);
  const existing = useQuery({
    queryKey: ["tax-invoices", "existing", d?.fromDate, d?.toDate], enabled: !!d?.fromDate, staleTime: 0,
    queryFn: () => fetchExistingNums(d!.fromDate!, d!.toDate!),
  });
  const plan = useMemo(() => {
    if (!d || !direction || !existing.data) return null;
    return d.rows.map((row) => {
      const e = existing.data.get(row.confirmNum);
      const state = !e ? "new" as const : e.direction === direction && e.company_id === companyOf[ownKey(ownSide(row, direction))] ? "duplicate" as const : "other" as const;
      return { row, state };
    });
  }, [d, direction, existing.data, companyOf]);
  const count = (s: "new" | "duplicate" | "other") => plan?.filter((p) => p.state === s).length ?? 0;
  const minus = d?.rows.filter((r) => r.total < 0) ?? [];

  const problems: string[] = [];
  if (!d) problems.push("홈택스 엑셀을 넣어 주세요");
  if (d && !d.rows.length) problems.push("읽을 수 있는 세금계산서가 없어요");
  if (d && !direction) problems.push("매출인지 매입인지 골라 주세요");
  if (missing.length) problems.push("사업장을 모르는 계산서가 있어요. 어느 사업장인지 골라 주세요");
  if (d && d.rows.length > MAX_ROWS) problems.push("3,000건이 넘어요. 기간을 나눠 다시 받아 주세요");
  if (d && !plan) problems.push(existing.error ? "이미 있는 계산서를 불러오지 못했어요" : "이미 있는 계산서와 맞춰 보는 중이에요");

  const save = useMutation({
    mutationFn: () => taxRpc<UploadResult>("upsert_hometax_invoices", { p_rows: toInvoiceRows(d!.rows, direction!, companyOf), p_file: file!.name }),
    onSuccess: (r) => {
      invalidateTax(qc);
      const said = [`새로 ${r.inserted}건`, `이미 있던 것 ${r.duplicate}건`, r.other_side ? `반대쪽으로 이미 있어 뺀 것 ${r.other_side}건` : "", r.changed ? `금액이 전과 다른 것 ${r.changed}건 (전 금액 그대로)` : ""].filter(Boolean).join(", ");
      (r.other_side || r.changed ? toast.warning : toast.success)("세금계산서를 넣었어요", { description: said, duration: r.other_side || r.changed ? 12_000 : undefined });
      onDone?.(direction!, d!.toDate!);
      onClose();
    },
    onError: (e: Error) => toast.error("넣지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="홈택스 엑셀 올리기" onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="넣기" />
        <DialogDescription className="sr-only">홈택스에서 받은 매출·매입 세금계산서 목록을 넣어요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <button type="button" onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}
            className={cn("w-full rounded-2xl border-2 border-dashed px-4 py-6 text-center", over ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
            {reading ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" /> : file ? <FileSpreadsheet className="mx-auto h-7 w-7 text-primary" /> : <Upload className="mx-auto h-7 w-7 text-muted-foreground" />}
            <span className="block mt-2 font-semibold break-all">{reading ? "읽는 중..." : file ? file.name : "엑셀을 끌어다 놓거나 눌러서 고르기"}</span>
            <span className="block text-xs text-muted-foreground mt-1">{d ? `${d.fromDate ?? ""} ~ ${d.toDate ?? ""} · ${d.rows.length.toLocaleString("ko-KR")}건 · 다른 파일로 바꾸려면 누르기` : "홈택스 → 전자(세금)계산서 목록조회 → 매출 또는 매입 → 엑셀 내려받기"}</span>
          </button>
          <input ref={input} type="file" accept=".xls,.xlsx" className="hidden" aria-label="홈택스 엑셀 파일" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
          {err && <Warn>{err}</Warn>}

          {d && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">어떤 목록이에요?</p>
              <div className="flex gap-1.5">
                <Chip on={direction === "sales"} onClick={() => { setDirection("sales"); setPicked({}); }}>매출 (우리가 끊음)</Chip>
                <Chip on={direction === "purchase"} onClick={() => { setDirection("purchase"); setPicked({}); }}>매입 (우리가 받음)</Chip>
              </div>
            </div>
          )}

          {d && direction && (
            <div className="space-y-2">
              <p className="text-sm font-semibold">사업장</p>
              {groups.map((g) => {
                const c = companies.find((x) => x.id === companyOf[g.key]);
                return (
                  <div key={g.key} className={cn("rounded-2xl border px-3 py-2.5 space-y-1.5", !companyOf[g.key] && "border-amber-500/50")}>
                    <div className="flex items-start justify-between gap-2 text-sm">
                      <span className="min-w-0"><span className="block font-semibold break-words">{c ? c.company_name : "어느 사업장인지 몰라요"}</span>
                        <span className="block text-xs text-muted-foreground tabular-nums break-words">{[g.name, fmtBizNo(g.bizNo), g.sub && `종사업장 ${g.sub}`].filter(Boolean).join(" · ")}</span></span>
                      <span className="shrink-0 tabular-nums">{g.count.toLocaleString("ko-KR")}건</span>
                    </div>
                    {!g.companyId && (pickableCompanies(g, companies).length
                      ? <div className="flex flex-wrap gap-1.5">{pickableCompanies(g, companies).map((x) => <Chip key={x.id} on={picked[g.key] === x.id} onClick={() => setPicked({ ...picked, [g.key]: x.id })}>{x.company_name}</Chip>)}</div>
                      : <Warn>이 사업자번호를 쓰는 사업장이 없어요. 매출·매입을 바꿔 고르거나, 견적서 관리 → 사업자 관리의 사업자번호를 확인해 주세요.</Warn>)}
                  </div>
                );
              })}
              {missing.length > 0 && missing.some((g) => pickableCompanies(g, companies).length) && <Warn>사업자번호로 사업장을 찾지 못했어요. 맞는 사업장을 직접 골라 주세요. 견적서 관리 → 사업자 관리에 번호(지점이면 종사업장번호도)를 적어 두면 다음부터 저절로 골라져요.</Warn>}
            </div>
          )}

          {existing.error && <Warn>이미 있는 계산서를 불러오지 못했어요: {(existing.error as Error).message}</Warn>}
          {d && d.skipped.length > 0 && <Warn>넣지 않는 줄이 {d.skipped.length}개 있어요: {d.skipped.slice(0, 5).map((s) => `${s.line}행 ${s.reason}`).join(" / ")}{d.skipped.length > 5 ? " …" : ""}</Warn>}
          {d && plan && direction && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Tile label="새로 넣기" value={`${count("new")}건`} sub="대사할 계산서로" />
                <Tile label="이미 있음" value={`${count("duplicate")}건`} sub="연결은 그대로 둠" />
                <Tile label="음수 수정" value={`${minus.length}건`} sub={minus.length ? won(minus.reduce((s, r) => s + r.total, 0)) : "없어요"} />
              </div>
              {count("other") > 0 && <Warn>승인번호가 다른 사업장이나 반대쪽(매출↔매입)으로 이미 들어 있는 계산서가 {count("other")}건 있어요. 우리 사업장끼리 주고받은 계산서면 먼저 올린 쪽만 남아요.</Warn>}
              <p className="flex gap-1.5 text-xs text-green-700 dark:text-green-400"><ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>{d.maskedCount ? `주민등록번호 ${d.maskedCount}건을 뒤 6자리 가렸어요. 가린 번호만 저장해요.` : "주민등록번호가 들어 있는 계산서는 없어요."}</span></p>
              <ul className="rounded-2xl border divide-y text-sm">
                {plan.slice(0, 60).map(({ row, state }) => {
                  const o = otherSide(row, direction);
                  return (
                    <li key={row.confirmNum} className="px-3 py-2">
                      <span className="flex justify-between gap-3"><span className="min-w-0 truncate">{o.name || o.ceo || "상호 없음"}</span><span className={cn("shrink-0 tabular-nums font-semibold", row.total < 0 && "text-sky-700 dark:text-sky-300")}>{won(row.total)}</span></span>
                      <span className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="min-w-0 truncate tabular-nums">{row.writeDate} · {TAX_TYPE_LABEL[row.taxType]} · {o.id.type === "biz_no" ? fmtBizNo(o.id.no) : o.id.no ?? "번호 없음"}</span>
                        <span className={cn("shrink-0", state === "new" ? "text-green-700 dark:text-green-400" : state === "other" && "text-amber-700 dark:text-amber-300")}>{state === "new" ? "새로" : state === "duplicate" ? "이미 있음" : "다른 쪽에 있음"}</span></span>
                    </li>
                  );
                })}
              </ul>
              {plan.length > 60 && <Note>처음 60건만 보여 줘요. 넣기를 누르면 {plan.length.toLocaleString("ko-KR")}건을 모두 맞춰요.</Note>}
            </>
          )}
          <Note>올려도 매입·지출·매출은 생기지 않아요. 넣은 뒤 목록에서 하나씩 확인하고 연결해 주세요. 파일 자체는 서버로 보내지 않아요.</Note>
        </div>
      </DialogContent>
    </Dialog>
  );
}
