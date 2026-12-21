import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note, Tile, Warn } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { won } from "@/components/purchases/purchaseData";
import { maskMatches, openingAdvice, planMerge, readBankFile, safeFileName, toUploadRows, type BankExcelResult, type MergePlan } from "@/lib/bankExcel";
import type { BankAccountRow } from "@/lib/bankReconcile";
import { useUserRole } from "@/hooks/useUserRole";
import { cn } from "@/lib/utils";
import { bankRpc, fetchExistingTx, invalidateBank, useSyncRuns } from "./bankData";
import { Chip } from "./BankParts";

const STATE: Record<MergePlan["state"], { label: string; tone: string }> = {
  new: { label: "새로", tone: "text-green-700 dark:text-green-400" }, merge: { label: "문자와 합침", tone: "text-sky-700 dark:text-sky-300" },
  duplicate: { label: "이미 있음", tone: "text-muted-foreground" }, before_opening: { label: "기준일 전", tone: "text-muted-foreground" },
};
type UploadResult = { total: number; inserted: number; merged: number; duplicate: number; file_balance: number | null; book_balance: number | null };
const MAX_ROWS = 3000;

/** NH농협 거래내역 엑셀 올리기: 끌어다 놓기 → 미리보기 → 넣기. 같은 파일을 다시 올려도 늘어나지 않는다 */
export function BankUploadDialog({ accounts, initialFile, onClose }: { accounts: BankAccountRow[]; initialFile?: File | null; onClose: () => void }) {
  const qc = useQueryClient();
  const active = useMemo(() => accounts.filter((a) => a.is_active), [accounts]);
  const [accountId, setAccountId] = useState<string | null>(active.length === 1 ? active[0].id : null);
  const [file, setFile] = useState<{ name: string; data: BankExcelResult } | null>(null);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  const account = active.find((a) => a.id === accountId) ?? null;
  const { data: close } = useCloseState();
  const { data: runs = [] } = useSyncRuns(accountId);
  const { isAdmin } = useUserRole();

  const read = async (f: File | undefined | null) => {
    if (!f) return;
    setReading(true); setErr(null); setFile(null);
    try {
      const data = await readBankFile(f);
      setFile({ name: safeFileName(f.name), data });
      // 파일에 적힌 번호로 통장을 골라 준다
      const hit = data.accountDigits ? active.filter((a) => maskMatches(a.account_number_masked, data.accountDigits!)) : [];
      if (hit.length === 1) setAccountId(hit[0].id);
    } catch (e) { setErr((e as Error).message); } finally { setReading(false); }
  };
  // 화면에 바로 끌어다 놓은 파일은 창이 뜨면서 한 번만 읽는다
  useEffect(() => {
    if (initialFile && !started.current) { started.current = true; void read(initialFile); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const d = file?.data;
  const existing = useQuery({
    queryKey: ["bank-tx", "existing", accountId, d?.fromDate, d?.toDate], enabled: !!accountId && !!d?.fromDate, staleTime: 0,
    queryFn: () => fetchExistingTx(accountId!, d!.fromDate!, d!.toDate!),
  });
  const plan = useMemo(() => (d && account && existing.data ? planMerge(account.id, d.rows, existing.data, account.opening_date, close?.switch_date ?? null) : null), [d, account, existing.data, close]);
  const count = (s: MergePlan["state"]) => plan?.filter((p) => p.state === s).length ?? 0;
  const pre = plan?.filter((p) => p.preSwitch).length ?? 0;
  const mismatch = !!d?.accountDigits && !!account && !maskMatches(account.account_number_masked, d.accountDigits);
  const advice = d && account && !mismatch ? openingAdvice(d, account.opening_date, Number(account.opening_balance), !!account.last_tx_at) : null;

  const problems: string[] = [];
  if (!d) problems.push("거래내역 엑셀을 넣어 주세요");
  if (!account) problems.push("어느 통장인지 골라 주세요");
  if (mismatch) problems.push("파일의 계좌번호가 고른 통장과 달라요");
  if (d && d.rows.length > MAX_ROWS) problems.push("3,000줄이 넘어요. 기간을 나눠 다시 받아 주세요");
  if (d && account && !plan) problems.push("이미 있는 거래와 맞춰 보는 중이에요");
  if (plan && count("new") + count("merge") === 0) problems.push("새로 넣을 거래가 없어요");
  if (advice?.kind === "mismatch") problems.push(isAdmin ? "먼저 「기준일 맞추기」를 눌러 주세요" : "통장 기초 잔액이 파일과 달라요. 관리자에게 기준일을 맞춰 달라고 해 주세요");

  // 기준일·기초 잔액을 파일 첫날에 맞춘다 (관리자, 거래가 아직 없는 통장)
  const align = useMutation({
    mutationFn: () => bankRpc("save_bank_account", { p: {
      id: account!.id, company_id: account!.company_id, branch: account!.branch, nickname: account!.nickname,
      opening_date: advice!.date, opening_balance: advice!.balance, is_active: account!.is_active, sort_order: account!.sort_order,
    } }),
    onSuccess: () => { invalidateBank(qc); toast.success("기준일을 맞췄어요", { description: `${advice!.date} 첫 거래 전 잔액 ${won(advice!.balance)}` }); },
    onError: (e: Error) => toast.error("기준일을 맞추지 못했어요", { description: e.message }),
  });

  const save = useMutation({
    mutationFn: () => bankRpc<UploadResult>("upsert_bank_transactions", { p_account: account!.id, p_rows: toUploadRows(d!.rows), p_file: file!.name, p_source: "excel" }),
    onSuccess: (r) => {
      invalidateBank(qc);
      const off = r.file_balance != null && r.book_balance != null ? r.file_balance - r.book_balance : 0;
      const said = `새로 ${r.inserted}건, 문자와 합친 것 ${r.merged}건, 이미 있던 것 ${r.duplicate}건`;
      if (off) toast.warning(`${account!.nickname}에 넣었어요`, { description: `${said}. 은행 잔액과 ${won(Math.abs(off))} 달라요. 빠진 기간이 있는지, 기초 잔액이 맞는지 확인해 주세요.`, duration: 12_000 });
      else toast.success(`${account!.nickname}에 넣었어요`, { description: `${said}. 은행 잔액과 맞아요.` });
      onClose();
    },
    onError: (e: Error) => toast.error("넣지 못했어요", { description: e.message }),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="NH 엑셀 올리기" onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel="넣기" />
        <DialogDescription className="sr-only">NH농협 거래내역조회 엑셀을 통장 거래로 넣어요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <button type="button" onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}
            className={cn("w-full rounded-2xl border-2 border-dashed px-4 py-6 text-center", over ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
            {reading ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-muted-foreground" /> : file ? <FileSpreadsheet className="mx-auto h-7 w-7 text-primary" /> : <Upload className="mx-auto h-7 w-7 text-muted-foreground" />}
            <span className="block mt-2 font-semibold break-all">{reading ? "읽는 중..." : file ? file.name : "엑셀을 끌어다 놓거나 눌러서 고르기"}</span>
            <span className="block text-xs text-muted-foreground mt-1">{d ? `${d.fromDate ?? ""} ~ ${d.toDate ?? ""} · ${d.rows.length.toLocaleString("ko-KR")}줄 · 다른 파일로 바꾸려면 누르기` : "NH농협 인터넷뱅킹 → 거래내역조회 → 엑셀 저장"}</span>
          </button>
          <input ref={input} type="file" accept=".xls,.xlsx,.csv" className="hidden" aria-label="거래내역 엑셀 파일" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
          {err && <Warn>{err}</Warn>}

          <div className="space-y-1.5">
            <p className="text-sm font-semibold">통장</p>
            <div className="flex flex-wrap gap-1.5">{active.map((a) => <Chip key={a.id} on={accountId === a.id} onClick={() => setAccountId(a.id)}>{a.nickname}</Chip>)}</div>
            {account && <p className="text-xs text-muted-foreground">{account.company_name} · {account.account_number_masked}</p>}
          </div>
          {mismatch && <Warn>파일의 계좌번호가 「{account!.nickname}」과 달라서 넣을 수 없어요. 통장을 다시 고르거나 파일을 확인해 주세요.</Warn>}
          {d && !d.accountDigits && account && <Warn>파일에서 계좌번호를 찾지 못했어요. 「{account.nickname}」 거래가 맞는지 확인해 주세요.</Warn>}
          {existing.error && <Warn>이미 있는 거래를 불러오지 못했어요: {(existing.error as Error).message}</Warn>}

          {d && plan && !mismatch && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Tile label="새로 넣기" value={`${count("new")}건`} sub={pre ? `전환일 전 ${pre}건은 잔액에만` : "정리할 거래로"} />
                <Tile label="문자와 합침" value={`${count("merge")}건`} sub="같은 거래 한 줄로" />
                <Tile label="이미 있음" value={`${count("duplicate")}건`} sub={count("before_opening") ? `기준일 전 ${count("before_opening")}건 뺌` : "그대로 둠"} />
              </div>
              {advice && <OpeningAdviceBox advice={advice} account={account!} isAdmin={isAdmin} saving={align.isPending} onAlign={() => align.mutate()} />}
              {d.breaks.length > 0 && <Warn>잔액이 앞줄과 이어지지 않는 곳이 {d.breaks.length}군데 있어요. 파일에서 지운 줄이 있는지 확인해 주세요.</Warn>}
              {d.skipped.length > 0 && <Warn>읽지 못한 줄이 {d.skipped.length}개 있어요 (엑셀 {d.skipped.slice(0, 8).join(", ")}행). 이 줄은 넣지 않아요.</Warn>}
              <ul className="rounded-2xl border divide-y text-sm">
                {plan.slice(-60).reverse().map((p) => (
                  <li key={p.row.lineNo} className="px-3 py-2">
                    <span className="flex justify-between gap-3"><span className="truncate min-w-0">{p.row.counterparty ?? "이름 없음"}</span><span className="shrink-0 tabular-nums font-semibold">{p.row.direction === "in" ? "+" : "−"}{won(p.row.amount)}</span></span>
                    <span className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="tabular-nums">{p.row.occurredAt.slice(5, p.row.timeKnown ? 16 : 10).replace("T", " ")}</span><span className={STATE[p.state].tone}>{p.preSwitch ? "전환일 전 (잔액에만)" : STATE[p.state].label}</span></span>
                  </li>
                ))}
              </ul>
              {plan.length > 60 && <Note>마지막 60줄만 보여 줘요. 넣기를 누르면 {plan.length.toLocaleString("ko-KR")}줄을 모두 맞춰요.</Note>}
            </>
          )}
          {account && runs.length > 0 && (
            <div className="text-xs text-muted-foreground space-y-0.5">
              <p className="font-semibold">최근 올린 기록</p>
              {runs.map((r) => <p key={r.id}>{new Date(r.created_at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })} {r.created_by_name ?? ""} · {r.from_date} ~ {r.to_date} · 새로 {r.inserted}, 합침 {r.merged}</p>)}
            </div>
          )}
          <Note>파일은 이 화면에서만 읽어요. 계좌번호는 통장이 맞는지 보는 데만 쓰고 저장하지 않아요.</Note>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 처음 넣는 파일과 통장 설정의 기준일·기초 잔액이 어긋날 때 */
function OpeningAdviceBox({ advice: a, account, isAdmin, saving, onAlign }: {
  advice: NonNullable<ReturnType<typeof openingAdvice>>; account: BankAccountRow; isAdmin: boolean; saving: boolean; onAlign: () => void;
}) {
  const at = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
  const wrong = a.kind === "mismatch";
  return (
    <div className={cn("rounded-2xl border p-3 space-y-2 text-sm", wrong ? "border-amber-500/40 bg-amber-500/10" : "bg-muted/40")}>
      {wrong ? (
        <p>통장 설정은 <b>{account.opening_date}</b> 첫 거래 전 잔액이 {won(account.opening_balance)}인데, 이 파일로는 {a.expected != null ? won(a.expected) : "다른 금액"}이에요. 이대로 넣으면 잔액이 은행과 달라져요{a.before ? ` (기준일 전 ${a.before.toLocaleString("ko-KR")}건도 빠져요)` : ""}.</p>
      ) : (
        <p>이 파일에는 기준일({at(account.opening_date)}) 전 거래 {a.before.toLocaleString("ko-KR")}건도 있어요. 기준일을 앞당기면 지난 거래도 같이 넣어요 (장부 전환일 전 거래는 잔액에만 들어가고 정리할 일은 생기지 않아요).</p>
      )}
      {isAdmin ? (
        <>
          <p className="text-xs text-muted-foreground">파일 첫날 {at(a.date)} 첫 거래 전 잔액 {won(a.balance)}으로 맞추면 파일 전체가 들어가고 잔액도 은행과 맞아요.</p>
          <Button size="sm" variant={wrong ? "default" : "outline"} onClick={onAlign} disabled={saving}>{saving ? "맞추는 중..." : `기준일을 ${at(a.date)}로 맞추기`}</Button>
        </>
      ) : wrong ? (
        <p className="text-xs text-muted-foreground">관리자에게 「통장 설정」에서 기준일 {a.date}, 기초 잔액 {won(a.balance)}으로 맞춰 달라고 해 주세요.</p>
      ) : null}
    </div>
  );
}
