import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Note, Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { AccountPick, Money } from "@/components/ledger/frame";
import { ShowMore } from "@/components/page/PageParts";
import type { Chart } from "@/lib/chart";
import type { OpeningLine } from "@/lib/ledgerBooks";
import { matchSummary, matchTrial, parseTrialSheet, parseTrialText, readTrialFile, reasonText, toOpeningLines, trialSheets, TRIAL_ISSUE_LABEL, TRIAL_SKIP_LABEL, type MatchState, type TrialMatch, type TrialResult } from "@/lib/openingSheet";
import { dayText, lineName } from "@/lib/statements";
import { cn } from "@/lib/utils";

const shell = `sm:max-w-3xl max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`;
const STATE: Record<MatchState, { label: string; tone: string }> = {
  ok: { label: "이어짐", tone: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" }, name: { label: "이름 다름", tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  pick: { label: "골라 주세요", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-300" }, none: { label: "표에 없음", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-300" }, dup: { label: "두 번 나옴", tone: "bg-rose-500/15 text-rose-800 dark:text-rose-300" },
};
const MODE = {
  balance: "「잔액」 칸을 읽었어요.", sum: "「잔액」 칸이 없어서 차변 합계에서 대변 합계를 뺀 값을 잔액으로 넣었어요.", plain: "머리글이 「차변」「대변」뿐이에요. 잔액이 아니라 합계라면 차변에서 대변을 뺀 값이 잔액이 돼요.",
};

/**
 * 세무사 시산표 읽기: 붙여넣기나 파일 → 미리보기 → 「이 줄로 채우기」. 여기서는 저장하지 않고 기초 잔액 화면의 줄만 채운다.
 * 읽지 못한 줄과 잇지 못한 계정은 까닭과 함께 보이고, 사람이 고르거나 확인하기 전에는 넘어가지 않는다 (src/lib/openingSheet.ts)
 */
export function TrialImportDialog({ chart, hasLines, onApply, onClose }: { chart: Chart; hasLines: boolean; onApply: (lines: OpeningLine[], asOf: string | null) => void; onClose: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<{ name: string; values: unknown[][] }[]>([]), [at, setAt] = useState(0), [source, setSource] = useState("");
  const [read, setRead] = useState<TrialResult | null>(null), [picks, setPicks] = useState<Record<number, string>>({});
  const [nameOk, setNameOk] = useState(false), [plainOk, setPlainOk] = useState(false), [issuesOk, setIssuesOk] = useState(""), [shown, setShown] = useState(100);
  const file = useRef<HTMLInputElement>(null);
  const open = (values: unknown[][]) => { setRead(parseTrialSheet(values)); setPicks({}); setNameOk(false); setPlainOk(false); setIssuesOk(""); setShown(100); };
  const run = (f: () => void) => { setError(null); try { f(); } catch (e) { setRead(null); setError((e as Error).message); } };
  const readText = () => run(() => { setSheets([]); setSource("붙여 넣은 표"); open(parseTrialText(text)); });
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setError(null);
    try {
      const all = await readTrialFile(f), ok = trialSheets(all);
      if (!ok.length) throw new Error(all.length > 1 ? "이 파일의 어느 시트에서도 시산표 머리글을 찾지 못했어요. 「계정과목」과 「차변」「대변」 칸이 있는 시트가 있어야 해요." : "시산표의 머리글을 찾지 못했어요. 「계정과목」 칸과 「차변」「대변」(또는 「잔액」) 칸이 있는 표를 넣어 주세요.");
      setSheets(ok); setAt(0); setSource(f.name.replace(/\d[\d-]{8,}\d/g, "번호")); open(ok[0].values);
    } catch (e) { setRead(null); setError((e as Error).message); } finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  const matched = useMemo(() => (read ? matchTrial(read.rows, chart, picks) : []), [read, chart, picks]);
  const sum = matchSummary(matched), issueSig = read ? read.issues.map((i) => `${i.row}${i.reason}`).join("|") : "";
  const lines = useMemo(() => toOpeningLines(matched, nameOk), [matched, nameOk]);
  const dr = lines.reduce((n, l) => n + l.dr, 0), cr = lines.reduce((n, l) => n + l.cr, 0);
  const problems = !read ? ["먼저 표를 붙여 넣거나 파일을 골라 주세요."] : [
    ...(!read.rows.length ? ["읽은 줄이 없어요."] : []),
    ...(sum.pick ? [`같은 이름의 계정이 여럿인 줄 ${sum.pick}개에서 계정을 골라 주세요.`] : []),
    ...(sum.none ? [`계정과목표에 없는 줄 ${sum.none}개에서 계정을 고르거나, 계정과목에 그 계정을 먼저 더해 주세요.`] : []),
    ...(sum.dup ? [`같은 계정이 두 번 나온 줄이 ${sum.dup}개 있어요. 표에서 하나로 합치거나 다른 계정을 골라 주세요.`] : []),
    ...(sum.name && !nameOk ? ["이름이 다른 계정을 확인했다고 표시해 주세요."] : []),
    ...(read.mode === "plain" && !plainOk ? ["「차변」「대변」 칸이 잔액인지 확인해 주세요."] : []),
    ...(read.issues.length && issuesOk !== issueSig ? ["읽지 못한 줄을 빼고 넣을지 표시해 주세요."] : []),
  ];
  const apply = async () => { if (!read || problems.length) return; if (hasLines && !(await confirmAction("지금 적어 둔 줄을 지우고 이 표로 바꿀까요?", "discard"))) return; onApply(lines, read.asOf); };
  const setPick = (row: number, code: string) => setPicks((p) => { const n = { ...p }; if (code) n[row] = code; else delete n[row]; return n; });
  const sheetGap = read?.sheetTotal && (read.sheetTotal.dr !== read.dr || read.sheetTotal.cr !== read.cr);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="시산표 읽어 오기" onClose={onClose} onSave={apply} saveLabel="이 줄로 채우기" saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 space-y-4 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          <DialogDescription className="text-xs [word-break:keep-all]">세무사가 준 합계잔액시산표(또는 잔액시산표)를 엑셀에서 머리글까지 복사해 붙여 넣거나 파일을 골라 주세요. 여기서는 읽기만 하고, 기초 잔액 화면에서 「저장」을 눌러야 저장돼요. 파일은 올리지 않아요.</DialogDescription>
          <section className="space-y-2">
            <Textarea aria-label="시산표 붙여넣기" value={text} onChange={(e) => setText(e.target.value)} placeholder={"엑셀에서 머리글 줄부터 끝까지 고른 뒤 복사해서 여기에 붙여 넣어요\n예) 차변잔액  차변합계  계정과목  대변합계  대변잔액"} className="h-28 font-mono text-xs" spellCheck={false} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" className="h-11 rounded-xl" disabled={!text.trim()} onClick={readText}>붙여 넣은 표 읽기</Button>
              <Button type="button" variant="outline" className="h-11 gap-1.5 rounded-xl" disabled={busy} onClick={() => file.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}엑셀·CSV 파일 고르기</Button>
              <input ref={file} type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" aria-label="시산표 파일" onChange={(e) => void readFile(e.target.files?.[0])} />
            </div>
            {sheets.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="시트 고르기"><span className="text-muted-foreground">시트</span>
                {sheets.map((s, i) => <button key={s.name} type="button" aria-pressed={i === at} onClick={() => run(() => { setAt(i); open(s.values); })} className={cn("min-h-9 rounded-full border px-3", i === at ? "border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground")}>{s.name}</button>)}
              </div>
            )}
            {error && <Warn>{error}</Warn>}
          </section>
          {read && (
            <>
              <section className="space-y-2 rounded-2xl border bg-card p-3 text-sm">
                <h3 className="font-bold">이렇게 읽었어요 <span className="font-normal text-muted-foreground">({source})</span></h3>
                <p className="text-xs text-muted-foreground [word-break:keep-all]">{read.columns.map((c) => `${c.label} ← ${c.from}`).join(", ")}</p>
                <p className="[word-break:keep-all]">{MODE[read.mode]}{read.bySide && " 머리글에 차변·대변이 적혀 있지 않아 계정과목의 왼쪽을 차변, 오른쪽을 대변으로 읽었어요."}</p>
                {read.asOf && <p className="text-muted-foreground">표에 적힌 날짜: {dayText(read.asOf)} (기준 날짜가 비어 있으면 이 날짜를 넣어요)</p>}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="min-w-0 rounded-xl bg-muted/50 px-2 py-1.5 [container-type:inline-size]"><p className="text-xs text-muted-foreground">넣을 줄 차변 합</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold"><Money v={dr} /></p></div>
                  <div className="min-w-0 rounded-xl bg-muted/50 px-2 py-1.5 [container-type:inline-size]"><p className="text-xs text-muted-foreground">넣을 줄 대변 합</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold"><Money v={cr} /></p></div>
                  <div className={cn("min-w-0 rounded-xl px-2 py-1.5 [container-type:inline-size]", dr === cr ? "bg-emerald-500/10" : "bg-rose-500/10")}><p className="text-xs text-muted-foreground">차액</p><p className="whitespace-nowrap text-[clamp(0.6875rem,12cqw,1rem)] font-bold">{dr === cr ? "없음" : <Money v={dr - cr} tone="minus" />}</p></div>
                </div>
                {dr !== cr && <Warn>넣을 줄의 차변 합과 대변 합이 달라요. 이대로 채워도 되지만 저장은 두 합이 같아야 할 수 있어요. 빠진 줄이 없는지 봐 주세요.</Warn>}
                {sheetGap && <Warn>표의 합계 줄(차변 {read.sheetTotal!.dr.toLocaleString("ko-KR")}, 대변 {read.sheetTotal!.cr.toLocaleString("ko-KR")})과 읽은 줄의 합(차변 {read.dr.toLocaleString("ko-KR")}, 대변 {read.cr.toLocaleString("ko-KR")})이 달라요. 읽지 못했거나 빠진 줄이 있어요.</Warn>}
                {read.sheetTotal && !sheetGap && <Note>표의 합계 줄과 읽은 줄의 합이 같아요.</Note>}
                {read.skipped.length > 0 && <p className="text-xs text-muted-foreground [word-break:keep-all]">넣지 않은 줄: {reasonText(read.skipped, TRIAL_SKIP_LABEL)}</p>}
                {read.rows.some((r) => r.flipped) && <p className="text-xs text-muted-foreground">음수로 적힌 잔액 {read.rows.filter((r) => r.flipped).length}줄은 반대쪽 잔액으로 옮겼어요.</p>}
              </section>
              {read.issues.length > 0 && (
                <section className="space-y-2 rounded-2xl border border-amber-500/50 bg-amber-500/5 p-3 text-sm">
                  <h3 className="font-bold">읽지 못한 줄 {read.issues.length}개</h3>
                  <ul className="space-y-0.5 text-xs">{read.issues.slice(0, 30).map((i) => <li key={i.row}><span className="tabular-nums text-muted-foreground">{i.row}행</span> {TRIAL_ISSUE_LABEL[i.reason]}{i.text && <span className="text-muted-foreground"> ({i.text})</span>}</li>)}</ul>
                  {read.issues.length > 30 && <p className="text-xs text-muted-foreground">그 밖에 {read.issues.length - 30}줄</p>}
                  <p className="text-xs text-muted-foreground [word-break:keep-all]">짐작해서 넣지 않아요. 표를 고쳐 다시 읽거나, 이 줄은 빼고 넣은 뒤 화면에서 손으로 더해 주세요.</p>
                  <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={issuesOk === issueSig} onChange={(e) => setIssuesOk(e.target.checked ? issueSig : "")} />이 줄들은 빼고 넣을게요</label>
                </section>
              )}
              {read.mode === "plain" && <label className="flex min-h-11 items-center gap-2 rounded-2xl border px-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={plainOk} onChange={(e) => setPlainOk(e.target.checked)} />이 표의 숫자가 그날의 잔액(또는 합계)이 맞아요</label>}
              {sum.name > 0 && <label className="flex min-h-11 items-center gap-2 rounded-2xl border border-amber-500/50 px-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={nameOk} onChange={(e) => setNameOk(e.target.checked)} />번호는 같고 이름이 다른 계정 {sum.name}개를 확인했어요 (우리 표의 이름으로 넣어요)</label>}
              <section className="space-y-2">
                <h3 className="text-sm font-bold">읽은 줄 {read.rows.length}개 <span className="font-normal text-muted-foreground">이어짐 {sum.ok}{sum.name ? `, 이름 다름 ${sum.name}` : ""}{sum.pick + sum.none + sum.dup ? `, 골라야 함 ${sum.pick + sum.none + sum.dup}` : ""}</span></h3>
                <ul aria-label="읽은 줄" className="divide-y overflow-hidden rounded-2xl border bg-card text-sm">
                  {[...matched].sort((a, b) => Number(isBad(b)) - Number(isBad(a)) || a.row - b.row).slice(0, shown).map((m) => <MatchRow key={m.row} m={m} chart={chart} picked={!!picks[m.row]} onPick={(c) => setPick(m.row, c)} />)}
                </ul>
                <ShowMore shown={Math.min(shown, matched.length)} total={matched.length} onMore={() => setShown((n) => n + 100)} />
                {sum.none > 0 && <p className="text-xs text-muted-foreground [word-break:keep-all]">우리 계정과목표에 없는 번호예요. 세무사가 쓰는 계정이면 <Link to="/books?tab=chart" className="underline">계정과목</Link>에 먼저 더한 뒤 다시 읽어 주세요.</p>}
              </section>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
const isBad = (m: TrialMatch) => m.state === "pick" || m.state === "none" || m.state === "dup";

function MatchRow({ m, chart, picked, onPick }: { m: TrialMatch; chart: Chart; picked: boolean; onPick: (code: string) => void }) {
  const s = STATE[m.state], hint = m.suggest ? chart.byCode.get(m.suggest) : null;
  return (
    <li className="space-y-1.5 px-3 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block [overflow-wrap:anywhere]"><span className="mr-1 text-xs tabular-nums text-muted-foreground">{m.row}행</span>{m.code && <span className="mr-1 tabular-nums text-muted-foreground">{m.code}</span>}{m.name || "(이름 없음)"}</span>
          {m.account && <span className="block text-xs text-muted-foreground">→ {m.account.code} {lineName(m.account, chart)}{picked && " (고른 계정)"}</span>}
        </span>
        <span className="shrink-0 text-right tabular-nums">{m.dr ? <span className="block"><span className="text-[11px] text-muted-foreground">차변 </span><Money v={m.dr} /></span> : <span className="block"><span className="text-[11px] text-muted-foreground">대변 </span><Money v={m.cr} /></span>}</span>
        <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium", s.tone)}>{s.label}</span>
      </div>
      {(isBad(m) || picked) && (
        <div className="flex flex-wrap items-center gap-2">
          <AccountPick chart={chart} value={picked ? m.account?.code ?? "" : ""} onChange={(code) => onPick(code)} label={`${m.row}행 계정 고르기`} placeholder="계정 번호나 이름" className="min-w-0 flex-1 sm:max-w-xs" />
          {hint && !picked && <Button type="button" variant="outline" className="h-11 rounded-xl text-xs md:h-9" onClick={() => onPick(hint.code)}>{hint.code} {lineName(hint, chart)}</Button>}
          {m.state === "dup" && <span className="text-xs text-muted-foreground">위에서 이미 나온 계정이에요</span>}
        </div>
      )}
    </li>
  );
}
