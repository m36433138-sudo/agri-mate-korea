import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Loader2, PencilLine, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Note, Warn } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { useGlStatus } from "@/components/books/booksData";
import { useManualSave } from "@/components/ledger/frame/bookData";
import { useChart } from "@/components/ledger/frame/useChart";
import { won } from "@/components/purchases/purchaseData";
import { BOOK_SCREENS, type WordsReply } from "@/lib/aiBooks";
import { todayKst } from "@/lib/kstDate";
import { saveErrorText, useEditKey } from "@/lib/saveKey";
import { newLine, submitProblems, toPayload, type EntryForm } from "@/lib/voucherEntry";
import { cn } from "@/lib/utils";
import { askAiBooks } from "./aiBooksData";

const IDEAS = ["12월 전기요금 35만원이 나왔는데 1월에 낼 거예요", "1년치 자동차보험 120만원을 냈는데 내년 것이 6개월이에요", "금고 돈이 장부보다 3만원 모자라요"];

/** 말로 적으면 AI가 전표 초안을 만들거나, 다른 화면에서 적을 일이면 그 화면으로 안내한다. 눌러야 저장되고, 관리자가 승인해야 장부에 들어간다 */
export function Words() {
  const today = todayKst(), { chart, error: chartError } = useChart(), { data: status } = useGlStatus(), { data: close } = useCloseState();
  const companies = status?.companies ?? [];
  const [text, setText] = useState(""), [asked, setAsked] = useState(""), [reply, setReply] = useState<WordsReply | null>(null), [answer, setAnswer] = useState("");
  const [company, setCompany] = useState(""), [saved, setSaved] = useState<{ no: string } | null>(null);
  const co = company || (companies.length === 1 ? companies[0].id : "");
  const save = useManualSave(), key = useEditKey();
  const ask = useMutation({
    mutationFn: (said: string) => askAiBooks<{ reply: WordsReply }>({ action: "words", text: said, today, accounts: [...(chart?.byCode.values() ?? [])].map((a) => `${a.code} ${a.name}`) }),
    onMutate: (said) => { setAsked(said); setReply(null); setSaved(null); setAnswer(""); }, onSuccess: (r) => setReply(r.reply),
    onError: (e: Error) => toast.error("AI가 답하지 못했어요", { description: e.message }),
  });
  const form = useMemo<EntryForm | null>(() => (reply?.kind === "voucher" ? {
    id: null, rev: null, d: reply.d, company_id: co, branch: "", memo: reply.memo, lines: reply.lines.map((l) => newLine(l.s, { code: l.code, partner: l.partner, memo: l.memo, amount: l.amount })),
  } : null), [reply, co]);
  const problems = form && chart ? submitProblems(form, { chart, today, startOn: close?.switch_date, closedThrough: close?.closed_through }) : [];
  const put = (mode: "submit" | "draft") => {
    if (!form || save.isPending) return;
    save.mutate({ p: toPayload(form, mode, key({ form: [form.d, form.company_id, form.memo, reply], mode })) }, {
      onSuccess: (v) => { key.done(); setSaved({ no: String(v.no) }); setReply(null); setText(""); toast.success(mode === "submit" ? "승인을 올렸어요" : "쓰는 중으로 저장했어요"); },
      onError: (e) => toast.error("저장하지 못했어요", { description: saveErrorText(e) }),
    });
  };
  if (chartError) return <Warn>계정 목록을 읽지 못했어요: {chartError.message}</Warn>;
  const answerNow = (a: string) => { if (a.trim()) ask.mutate(`${asked}\n(질문: ${reply?.kind === "ask" ? reply.question : ""} 답: ${a.trim()})`.slice(0, 1000)); };

  return (
    <div className="space-y-3">
      <section className="space-y-3 rounded-3xl border bg-card p-4">
        <label htmlFor="said" className="font-bold">무슨 일이 있었나요?</label>
        <Textarea id="said" value={text} onChange={(e) => setText(e.target.value)} maxLength={800} rows={3} placeholder="말하듯이 적어 주세요" className="text-base" />
        {!text && !reply && <div className="flex flex-col items-start gap-1.5">{IDEAS.map((x) => <button key={x} type="button" onClick={() => setText(x)} className="rounded-xl border px-3 py-2 text-left text-sm text-muted-foreground hover:text-foreground">{x}</button>)}</div>}
        <Button className="h-11 rounded-xl" disabled={text.trim().length < 2 || ask.isPending || !chart} onClick={() => ask.mutate(text.trim())}>
          {ask.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}{ask.isPending ? "AI가 읽고 있어요" : "AI에게 맡기기"}
        </Button>
        <Note>이름과 금액은 꼭 필요한 것만 적어 주세요. 주민등록번호와 통장 번호는 적지 마세요.</Note>
      </section>

      {reply?.kind === "screen" && (
        <section className="space-y-3 rounded-3xl border bg-card p-4">
          <p className="[word-break:keep-all]">{reply.say}</p>
          <p className="text-sm text-muted-foreground">그 화면에 적으면 장부에는 저절로 들어가요. 여기서 또 적으면 두 번 적혀요.</p>
          <Button asChild className="h-11 rounded-xl"><Link to={BOOK_SCREENS[reply.screen].to}>{BOOK_SCREENS[reply.screen].title} 열기<ArrowRight className="ml-1.5 h-4 w-4" /></Link></Button>
        </section>
      )}
      {reply?.kind === "ask" && (
        <section className="space-y-3 rounded-3xl border bg-card p-4">
          {reply.say && <p className="text-sm text-muted-foreground">{reply.say}</p>}
          <p className="text-[15px] font-semibold [word-break:keep-all]">{reply.question}</p>
          {reply.choices.length > 0 && <div className="flex flex-wrap gap-2">{reply.choices.map((c) => <Button key={c} variant="outline" className="h-auto min-h-11 whitespace-normal rounded-xl text-left" onClick={() => answerNow(c)}>{c}</Button>)}</div>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); answerNow(answer); }}>
            <input aria-label="답" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={120} className="h-11 min-w-0 flex-1 rounded-xl border bg-background px-3 text-base" placeholder="직접 적기" />
            <Button type="submit" className="h-11 rounded-xl" disabled={!answer.trim()}>답하기</Button>
          </form>
        </section>
      )}
      {reply?.kind === "voucher" && form && chart && (
        <section className="space-y-3 rounded-3xl border bg-card p-4">
          <p className="text-[15px] [word-break:keep-all]">{reply.say}</p>
          <div className="rounded-2xl border">
            <p className="border-b px-3 py-2 text-sm text-muted-foreground">{reply.d} · {reply.memo || "적요 없음"}</p>
            <ul className="divide-y">{reply.lines.map((l, i) => (
              <li key={i} className={cn("flex items-baseline gap-3 px-3 py-2.5 text-sm", l.s === "C" && "pl-8")}>
                <span className="w-9 shrink-0 text-xs text-muted-foreground">{l.s === "D" ? "차변" : "대변"}</span>
                <span className="min-w-0 flex-1 break-words"><b className="font-medium">{chart.byCode.get(l.code)?.name ?? l.code}</b>{l.partner && <span className="text-muted-foreground"> · {l.partner}</span>}</span>
                <span className="shrink-0 tabular-nums">{won(l.amount)}</span>
              </li>
            ))}</ul>
          </div>
          {reply.check && <Warn>{reply.check}</Warn>}
          {companies.length > 1 && (
            <fieldset className="space-y-1.5"><legend className="text-sm font-semibold">어느 사업자 일이에요?</legend>
              <div className="flex flex-wrap gap-2">{companies.map((c) => <Button key={c.id} type="button" variant={co === c.id ? "default" : "outline"} aria-pressed={co === c.id} className="h-10 rounded-xl" onClick={() => setCompany(c.id)}>{c.name}</Button>)}</div>
            </fieldset>
          )}
          {problems.length > 0 && <p className="text-sm text-muted-foreground">{problems[0].text}</p>}
          <div className="flex flex-wrap gap-2">
            <Button className="h-11 rounded-xl" disabled={problems.length > 0 || save.isPending} onClick={() => put("submit")}><Check className="mr-1.5 h-4 w-4" />맞아요, 승인 올리기</Button>
            <Button variant="outline" className="h-11 rounded-xl" disabled={!co || save.isPending} onClick={() => put("draft")}><PencilLine className="mr-1.5 h-4 w-4" />저장하고 나중에 고치기</Button>
            <Button variant="ghost" className="h-11 rounded-xl text-muted-foreground" onClick={() => setReply(null)}>아니에요</Button>
          </div>
          <Note>관리자가 회계 장부에서 승인해야 장부에 들어가요.</Note>
        </section>
      )}
      {saved && <p role="status" className="rounded-2xl border bg-card px-4 py-3 text-sm">{saved.no}번 전표로 저장했어요. <Link to="/books?tab=approve" className="text-primary underline underline-offset-2">전표 보기</Link></p>}
    </div>
  );
}
