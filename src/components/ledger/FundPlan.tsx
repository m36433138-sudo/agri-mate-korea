import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Note, Retry, Tile, Warn } from "@/components/accounting/AccParts";
import { FilterPick } from "@/components/page/PageParts";
import { SRC_LABEL, addDays, daysBetween, flowLink, md, missingText, outlookFrom, outlookStart, outlookView, weekday, type FundFlow, type FundPlan as Plan } from "@/lib/funds";
import { BOOK_KEYS, BookBar, BookShell, BookTable, GuidePanel, GuideSection, Money, bookExcel, bookSheet, money, printBook, useBookKeys, useBookPick, type BookCol, type RowKind } from "./frame";
import { useFundOutlook, useFundPlans } from "./fund/fundData";
import { PlanDialog } from "./fund/PlanDialog";
import { fundError } from "./fund/parts";

/** fund_outlook 이 한 번에 주는 날 수 */
const MAX = 180;
type How = "each" | "sum" | "list";
type Src = "all" | "plan" | "known";
type Row = { id: string; kind?: RowKind; on: string; day: string; dir: string; item: string; title: string; in: number | null; out: number | null; bal: number | null; by: string; flow?: FundFlow; late?: boolean };
const won = (v: number | null) => (v === null ? "모름" : `${money(v, "0")}원`);
const dayText = (d: string) => `${md(d)}(${weekday(d)})`;

/**
 * 자금계획: 날짜마다 들어올 돈·나갈 돈·예상 잔액을 표로 본다. 손으로 적은 계획(직접입력)과 전산이 다른 화면에서 아는 것(입금 약속, 거래처 결제일, 어음, 정산서, 대출 이자)을 함께 놓되 구분해 보인다.
 * 모두 예상: 오늘 가진 돈에서 적혀 있는 것만 더하고 뺀다. 월급·세금·앞으로 팔 것은 적지 않으면 들어 있지 않다.
 */
export function FundPlan() {
  const pick = useBookPick(), nav = useNavigate(), today = pick.today;
  const [params, setParams] = useSearchParams();
  const how = (["each", "sum", "list"].includes(params.get("how") ?? "") ? params.get("how") : "each") as How, src = (["plan", "known"].includes(params.get("by") ?? "") ? params.get("by") : "all") as Src;
  const swap = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v === null) n.delete(k); else n.set(k, v); return n; }, { replace: true });
  const past = pick.to < today, from = pick.from < today ? today : pick.from, to = past ? addDays(today, 30) : daysBetween(from, pick.to) > MAX ? addDays(from, MAX) : pick.to, cut = !past && to !== pick.to;
  const q = useFundOutlook(outlookFrom(from, to, today), to), plans = useFundPlans();
  const canWrite = !!plans.data?.can_write;
  const [edit, setEdit] = useState<{ plan: Plan | null; day: string; dir?: "in" | "out" } | null>(null);
  const company = pick.company && pick.company !== "none" ? pick.company : undefined;
  const v = useMemo(() => (q.data ? outlookView(q.data, from, to, { company, src: src === "plan" ? ["plan"] : src === "known" ? ["promise", "vendor", "bill", "settle", "loan_interest", "loan_due"] : undefined }) : undefined), [q.data, from, to, company, src]);
  const marks = useMemo(() => new Set(v?.days.map((d) => d.on) ?? []), [v]);
  const add = canWrite ? () => setEdit({ plan: null, day: from }) : undefined;
  useBookKeys({ [BOOK_KEYS.insRow.keys]: add }, !edit);

  const rows: Row[] | undefined = useMemo(() => v?.days.flatMap((d) => {
    const head: Row = { id: d.on, kind: how === "each" ? "group" : undefined, on: d.on, day: dayText(d.on), dir: "", item: "", title: `${d.rows.length}건${d.late ? `, 기한 지난 것 ${d.late}건` : ""}`, in: d.in, out: d.out, bal: d.balance, by: "" };
    return how === "sum" ? [head] : [head, ...d.rows.map((r, i): Row => ({ id: `${d.on}|${i}`, on: r.on, day: r.on < d.on ? md(r.on) : "", dir: r.dir === "in" ? "입금" : "지급", item: r.grp ?? (r.src === "plan" ? "" : SRC_LABEL[r.src]), title: r.title, in: r.dir === "in" ? r.amount : null, out: r.dir === "out" ? r.amount : null, bal: null, by: r.src === "plan" ? "직접입력" : "전산", flow: r, late: r.on < d.on }))];
  }), [v, how]);
  const cols: BookCol<Row>[] = useMemo(() => [
    { key: "day", head: "일자", width: "5.5rem", value: (r) => r.day, cell: (r) => (r.late ? <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">{r.day} 지남</span> : r.day), card: "sub" },
    { key: "dir", head: "구분", width: "3rem", value: (r) => r.dir, card: "sub" },
    { key: "item", head: "자금항목", width: "6.5rem", value: (r) => r.item, card: "sub" },
    { key: "title", head: "적요", grow: true, value: (r) => r.title },
    { key: "in", head: "들어올 돈", num: true, width: "7rem", value: (r) => r.in, foot: v?.in ?? null, card: "value" },
    { key: "out", head: "나갈 돈", num: true, width: "7rem", value: (r) => r.out, foot: v?.out ?? null, card: "value" },
    { key: "bal", head: "예상 잔액", num: true, width: "8rem", value: (r) => (r.flow ? null : r.bal === null ? "모름" : r.bal), cell: (r) => (r.flow ? null : <Money v={r.bal} unknown="모름" zero="0" tone="minus" />), foot: v ? (v.end === null ? "모름" : v.end) : null, card: "main" },
    { key: "by", head: "입력방식", width: "5rem", value: (r) => r.by, cell: (r) => (r.by === "직접입력" ? <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">직접입력</span> : <span className="text-muted-foreground">{r.by}</span>), card: "sub" },
  ], [v]);

  const list = plans.data?.rows;
  const planCols: BookCol<Plan>[] = useMemo(() => [
    { key: "on", head: "일자", width: "6.5rem", value: (p) => p.on, card: "sub" },
    { key: "dir", head: "구분", width: "3.5rem", value: (p) => (p.dir === "in" ? "입금" : "지급"), card: "sub" },
    { key: "grp", head: "자금항목", width: "8rem", value: (p) => p.grp ?? "", card: "sub" },
    { key: "title", head: "적요", grow: true, value: (p) => p.title, cell: (p) => <span className={p.done ? "text-muted-foreground line-through" : undefined}>{p.title}</span> },
    { key: "amount", head: "금액", num: true, width: "9rem", value: (p) => p.amount, card: "main" },
    { key: "repeat", head: "정기", width: "7.5rem", value: (p) => (p.repeat === "monthly" ? `매달${p.until ? ` ~${p.until.slice(2).replace(/-/g, ".")}` : ""}` : ""), card: "sub" },
    { key: "done", head: "상태", width: "4.5rem", value: (p) => (p.done ? "끝냄" : p.repeat === "none" && p.on < today ? "지남" : ""), card: "sub" },
    { key: "who", head: "적은 사람", width: "6rem", value: (p) => p.created_by_name ?? "", card: "hide" },
  ], [today]);

  const top = { title: "자금계획 (예상)", company: pick.companyName, period: `${from.replace(/-/g, ".")} ~ ${to.replace(/-/g, ".")}` };
  const kind = (r: Row) => r.kind, indent = (r: Row) => (how === "each" && r.flow ? 1 : 0);
  const missing = q.data ? missingText(q.data.missing) : null;
  const notes = v ? [v.partial ? "사업자나 종류를 골라 보는 중이라 예상 잔액은 셈하지 않았어요. 전체로 보면 나와요." : `오늘(${md(today)}) 가진 돈 ${won(q.data ? outlookStart(q.data) : null)}에서 적혀 있는 것만 더하고 뺀 예상이에요. 월급, 세금, 앞으로 팔 것은 적어 두지 않으면 들어 있지 않아요.`, ...(v.maturities.length ? [`대출 만기 원금 ${v.maturities.map((m) => `${m.title} ${md(m.on)} ${money(m.amount)}원`).join(", ")}은 대개 연장하므로 잔액에서 빼지 않았어요.`] : []), ...(missing ? [missing] : [])] : [];
  const can = how === "list" ? !!list?.length : !!rows?.length;
  const excel = can ? () => bookExcel(`자금계획_${from}_${to}`, how === "list" ? [bookSheet("적어 둔 계획", { cols: planCols, rows: list ?? [] }, { ...top, title: "적어 둔 자금계획" })] : [bookSheet("자금계획", { cols, rows: rows ?? [], kind, indent }, top)]) : undefined;
  const print = can ? () => void (how === "list" ? printBook({ ...top, title: "적어 둔 자금계획", period: "", cols: planCols, rows: list ?? [] }) : printBook({ ...top, sub: src === "plan" ? "직접 적은 계획만" : src === "known" ? "전산이 아는 것만" : undefined, notes, cols, rows: rows ?? [], kind, indent })) : undefined;
  // 휴대폰 카드: 날짜 줄은 날짜와 그날 끝 예상 잔액, 그 아래 줄은 무슨 돈인지와 금액 (들어올 돈은 푸르게, 나갈 돈은 붉게)
  const card = (r: Row) => (r.flow ? (
    <>
      <span className="min-w-0 flex-1 pl-3"><span className="block truncate text-xs text-muted-foreground">{[r.late ? `${r.day} 기한 지남` : "", r.dir, r.item, r.by].filter(Boolean).join(" · ")}</span><span className="block font-medium [overflow-wrap:anywhere]">{r.title}</span></span>
      <span className={r.in ? "shrink-0 font-semibold tabular-nums text-sky-700 dark:text-sky-300" : "shrink-0 font-semibold tabular-nums text-rose-600 dark:text-rose-400"}>{r.in ? "+" : "−"}{money(r.in ?? r.out)}</span>
    </>
  ) : (
    <>
      <span className="min-w-0 flex-1"><span className="block font-bold">{r.day} <span className="text-sm font-semibold text-muted-foreground">{r.title}</span></span>
        <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">{!!r.in && <span>들어올 돈 <span className="font-medium text-foreground tabular-nums">{money(r.in)}</span></span>}{!!r.out && <span>나갈 돈 <span className="font-medium text-foreground tabular-nums">{money(r.out)}</span></span>}</span></span>
      <span className="shrink-0 text-right font-bold"><span className="block text-[11px] font-normal text-muted-foreground">예상 잔액</span><Money v={r.bal} unknown="모름" zero="0" tone="minus" /></span>
    </>
  ));
  const open = (r: Row) => {
    if (!r.flow) { swap("how", how === "sum" ? null : "sum"); return; }
    if (r.flow.src === "plan") { const p = list?.find((x) => x.id === r.flow!.id); if (p) setEdit({ plan: p, day: p.on }); return; }
    const link = flowLink(r.flow); if (link) nav(link);
  };

  return (
    <BookShell
      actions={[{ key: "new", label: "계획 적기", icon: Plus, tone: "primary", onClick: () => add?.(), disabled: !add, why: plans.isLoading ? "읽는 중이에요" : "통장·자금을 고칠 권한이 있어야 적을 수 있어요", hint: BOOK_KEYS.insRow.keys }]}
      more={[{ key: "list", label: how === "list" ? "예상 표로 돌아가기" : "적어 둔 계획 보기 (정기자금 포함)", onClick: () => swap("how", how === "list" ? null : "list") }, { key: "daily", label: "일일자금명세 보기", onClick: () => nav(pick.link("fund")) }, { key: "due", label: "다가오는 기한 열기", onClick: () => nav("/due") }]}
      bar={<>
      <BookBar pick={pick} onExcel={excel} onPrint={print} keys={canWrite ? [{ ...BOOK_KEYS.insRow, label: "계획 적기" }] : []}>
        <FilterPick<How> label="보는 방법" value={how} onChange={(x) => swap("how", x === "each" ? null : x)} options={[{ value: "each", label: "날마다 펼쳐" }, { value: "sum", label: "날짜 합계" }, { value: "list", label: "적어 둔 계획" }]} />
        {how !== "list" && <FilterPick<Src> label="입력방식" value={src} onChange={(x) => swap("by", x === "all" ? null : x)} options={[{ value: "all", label: "전체" }, { value: "plan", label: "직접입력" }, { value: "known", label: "전산이 아는 것" }]} />}
      </BookBar>
      </>}
      guide={<GuidePanel date={from} onDate={canWrite ? (d) => setEdit({ plan: null, day: d < today ? today : d }) : undefined} marks={marks}>
        <GuideSection title="자금계획 적는 법">
          <ul className="space-y-1.5 text-xs text-muted-foreground">
            <li>구분은 0 지급(나갈 돈), 1 입금(들어올 돈)이에요.</li>
            <li>입력방식 「직접입력」은 여기서 적은 것, 나머지는 전산이 다른 화면에서 아는 것이에요(입금 약속, 거래처 결제일, 얀마 어음과 정산서, 대출 이자).</li>
            <li>전산이 아는 것은 다시 적지 않아요. 두 번 세요.</li>
            <li>달력의 날을 누르면 그 날짜로 계획을 적어요. 점은 돈이 움직이는 날이에요.</li>
          </ul>
        </GuideSection>
      </GuidePanel>}>
    <div className="space-y-3">
      {how !== "list" && (past
        ? <Warn>고른 기간이 이미 지났어요. 자금계획은 앞날만 보여서 오늘부터 30일({md(from)} ~ {md(to)})을 보이고 있어요. 지난 날의 실제 돈은 「일일자금명세」에서 봐요.</Warn>
        : (pick.from < today || cut) && <Note>{pick.from < today ? `오늘(${md(today)})부터 보여요. ` : ""}{cut ? `한 번에 ${MAX}일까지만 보여서 ${md(to)}까지예요.` : ""}</Note>)}
      {how !== "list" && <div className="flex flex-wrap gap-1.5" role="group" aria-label="앞으로 며칠">{[7, 30, 60, 90].map((n) => <Button key={n} type="button" variant="outline" size="sm" className="h-9 rounded-full px-3 text-[13px]" aria-pressed={from === today && to === addDays(today, n)} onClick={() => pick.set({ from: today, to: addDays(today, n) })}>앞으로 {n}일</Button>)}</div>}
      {q.error && !q.data && how !== "list" ? <Retry busy={q.isFetching} onRetry={() => void q.refetch()}>자금계획을 읽지 못했어요. {fundError(q.error as Error)}</Retry> : how === "list" ? (
        <>
          <Note>손으로 적어 둔 계획이에요. 끝낸 것과 지난 것도 남아 있어요. 줄을 누르면 고치거나 지울 수 있어요.</Note>
          <BookTable<Plan> label="적어 둔 자금계획" cols={planCols} rows={list} rowKey={(p) => p.id} loading={plans.isLoading} fetching={plans.isFetching} error={plans.error as Error | null} onRetry={() => void plans.refetch()}
            onOpen={(p) => setEdit({ plan: p, day: p.on })} empty={canWrite ? "적어 둔 계획이 없어요. 「계획 적기」로 임차료나 세금처럼 전산이 모르는 돈을 적어 보세요." : "적어 둔 계획이 없어요."} />
        </>
      ) : (
        <>
          {v && (
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Tile label={from === today ? "오늘 가진 돈" : `${md(from)} 시작 예상`} value={won(v.start)} sub={v.partial ? "골라 보는 중이라 셈하지 않아요" : q.data?.bal === null ? "통장을 못 봐서 몰라요" : v.start === null ? "너무 먼 앞날이라 셈하지 않아요" : q.data?.cash === null ? "통장만 (현금 출납부를 안 써요)" : "통장 + 현금"} />
              <Tile label="들어올 돈 (예상)" value={won(v.in)} sub={`${v.days.filter((d) => d.in > 0).length}일`} valueTone="text-sky-700 dark:text-sky-300" />
              <Tile label="나갈 돈 (예상)" value={won(v.out)} sub={`직접 적은 것 ${v.planned}건, 전산이 아는 것 ${v.known}건`} valueTone="text-rose-600 dark:text-rose-400" />
              <Tile label={`${md(to)} 예상 잔액`} value={won(v.end)} sub={v.low ? `가장 적은 날 ${md(v.low.on)} ${won(v.low.balance)}` : v.partial ? "전체로 보면 나와요" : v.end === null ? "시작 잔액을 몰라요" : "기간 안에 줄지 않아요"} valueTone={v.end !== null && v.end < 0 ? "text-rose-600 dark:text-rose-400" : undefined} />
            </div>
          )}
          {v?.low && (v.low.balance ?? 0) < 0 && <Warn>{dayText(v.low.on)}쯤 가진 돈이 모자랄 수 있어요. 예상 잔액 {won(v.low.balance)}. 적혀 있는 것만 셈한 예상이니 들어올 돈을 더 적거나 나갈 날을 미룰 수 있는지 봐 주세요.</Warn>}
          {v && v.maturities.length > 0 && <Note>대출 만기가 있어요: {v.maturities.map((m) => `${m.title} ${md(m.on)} ${money(m.amount)}원`).join(", ")}. 대개 연장하므로 예상 잔액에서 빼지 않았어요. 갚을 것이면 「계획 적기」로 나갈 돈에 적어 주세요.</Note>}
          {missing && <Note>{missing}</Note>}
          <BookTable<Row> label="자금계획" cols={cols} rows={rows} rowKey={(r) => r.id} kind={kind} indent={indent} loading={q.isLoading} fetching={q.isFetching} error={q.error as Error | null} onRetry={() => void q.refetch()}
            canOpen={(r) => !!r.flow || how === "sum" || r.kind === "group"} onOpen={open} footLabel="기간 합계와 끝 예상 잔액" renderCard={card}
            empty={`이 기간에는 들어오거나 나가기로 적힌 돈이 없어요.${canWrite ? " 「계획 적기」로 적어 보세요." : ""}`} />
          <Note>예상이에요. 오늘 가진 돈에서 적혀 있는 약속·기한·계획만 더하고 빼요. 기한이 지났는데 아직 안 나간 돈은 오늘 나가는 것으로 쳐요. 월급과 세금은 금액을 전산이 넣지 않으니 필요하면 직접 적어 주세요.</Note>
        </>
      )}
      {edit && <PlanDialog plan={edit.plan} day={edit.day} dir={edit.dir} today={today} companies={pick.companies} canWrite={canWrite} onClose={() => setEdit(null)} />}
    </div>
    </BookShell>
  );
}
