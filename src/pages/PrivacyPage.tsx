import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, SectionTabs } from "@/components/page/PageParts";
import { Card, Chip, DocDialog, Field, Go, Note, Pick, RowButton, Src } from "@/components/docs/DocParts";
import { dropFiles, invalidateDocs, useDocCall, usePrivacy, usePrivacyRows } from "@/components/docs/docsData";
import { callRpc } from "@/lib/callRpc";
import { daysText, koTime, purgeProblems, ymd, type PrivacyHome, type PrivacyItem, type PrivacyProcessor } from "@/lib/documents";

/** 개인정보 정리 (관리자): 어디에 무엇이 얼마나 있는지 보고, 기간이 지난 것을 골라 지운다. 저절로 지우는 것은 없다 */
export default function PrivacyPage() {
  const { data, error } = usePrivacy();
  const [tab, setTab] = useState<"items" | "out" | "log">("items"), [open, setOpen] = useState<string | null>(null), [proc, setProc] = useState<PrivacyProcessor | "new" | null>(null);
  const item = data?.items.find((i) => i.key === open);
  return (
    <div className="space-y-4" data-help-private>
      <PageHeader title="개인정보 정리" sub="어디에 무엇이 남아 있는지 보고, 정한 기간이 지난 것을 골라 지워요" />
      <SectionTabs label="개인정보 화면" value={tab} onChange={(v) => setTab(v as typeof tab)} options={[{ value: "items", label: "무엇이 있나" }, { value: "out", label: "맡긴 곳" }, { value: "log", label: "지운 기록" }]} />
      {error ? <Card><p className="text-sm text-destructive">{(error as Error).message}</p></Card> : !data ? <Skeleton className="h-72 rounded-3xl" />
        : tab === "items" ? <Items d={data} onOpen={setOpen} /> : tab === "out" ? <Processors d={data} onOpen={setProc} />
        : <Card className="px-2 py-2 sm:px-2 sm:py-2">{data.runs.length ? <ul>{data.runs.map((r) => <li key={r.id} className="px-3 py-3 text-sm"><b>{r.title} {r.removed.toLocaleString("ko-KR")}건</b> {r.reason}<span className="block text-[13px] text-muted-foreground">{koTime(r.at)} · {r.by}{r.detail && ` · ${r.detail.replace(/-/g, ".")} 자료`}</span></li>)}</ul> : <p className="py-8 text-center text-sm text-muted-foreground">아직 지운 것이 없어요.</p>}</Card>}
      {item && <ItemDialog key={item.key} item={item} onClose={() => setOpen(null)} />}
      {proc && <ProcessorDialog p={proc === "new" ? null : proc} onClose={() => setProc(null)} />}
    </div>
  );
}

function Items({ d, onOpen }: { d: PrivacyHome; onOpen: (k: string) => void }) {
  const groups = [{ l: "지울 때가 된 것", list: d.items.filter((i) => i.action === "pick" && (i.past ?? 0) > 0) }, { l: "아직 갖고 있어도 되는 것", list: d.items.filter((i) => i.action === "pick" && !i.past) }, { l: "여기서 지우지 않는 것", list: d.items.filter((i) => i.action !== "pick") }];
  return <>
    <Note>저절로 지우지 않아요. 골라서 지운 것만 없어지고, 지우면 되살릴 수 없어요.</Note>
    {(d.no_consent.finger > 0 || d.no_consent.location > 0) && <Note tone="warn">동의서 기록 없이 {[d.no_consent.finger && `지문을 찍는 직원 ${d.no_consent.finger}명`, d.no_consent.location && `위치를 나눈 직원 ${d.no_consent.location}명`].filter(Boolean).join(", ")}이 있어요. <Go to="/hr?tab=papers">직원 서류 보기</Go></Note>}
    {groups.map((g) => g.list.length > 0 && <Card key={g.l} className="px-2 pb-2 sm:px-2"><h2 className="px-3 pb-1 text-[15px] font-bold">{g.l}</h2><ul>{g.list.map((i) => <li key={i.key}><RowButton title={i.title} sub={`모두 ${i.n.toLocaleString("ko-KR")}건${i.from ? ` · ${ymd(i.from)}부터` : ""}`} onClick={() => onOpen(i.key)} right={<>{i.past ? <Chip tone="amber">{i.past.toLocaleString("ko-KR")}건 지남</Chip> : i.action === "auto" ? <Chip>저절로 비움</Chip> : null}<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} /></li>)}</ul></Card>)}
  </>;
}

function ItemDialog({ item, onClose }: { item: PrivacyItem; onClose: () => void }) {
  const qc = useQueryClient(), { data: rows, error } = usePrivacyRows(item.key), purpose = useDocCall<unknown>("set_resident_purpose", { ok: "적었어요" });
  const [picked, setPicked] = useState<Set<string>>(new Set()), [typed, setTyped] = useState(""), [why, setWhy] = useState(""), [busy, setBusy] = useState(false), [rule, setRule] = useState(false), [step, setStep] = useState(false);
  const can = useMemo(() => (rows ?? []).filter((r) => r.ok), [rows]), names = item.action === "pick";
  const problems = step ? purgeProblems(picked.size, typed, why) : names && picked.size === 0 && can.length > 0 ? ["지울 것을 골라 주세요"] : [], total = can.filter((r) => picked.has(r.id)).reduce((n, r) => n + r.n, 0);
  const purge = async () => {
    setBusy(true);
    try {
      const r = await callRpc<{ removed: number; skipped: number; paths: string[] }>("privacy_purge", { p_item: item.key, p_ids: [...picked], p_count: Number(typed), p_reason: why });
      const ok = await dropFiles(r.paths);
      invalidateDocs(qc);
      if (ok) toast.success(`${r.removed.toLocaleString("ko-KR")}건을 지웠어요`, r.skipped ? { description: `${r.skipped}개는 그사이 달라져서 안 지웠어요` } : undefined); else toast.warning("기록은 지웠는데 파일이 남았어요", { description: "「주인 없는 파일」에서 내일 다시 지워 주세요" });
      onClose();
    } catch (e) { toast.error("지우지 못했어요", { description: (e as Error).message }); setBusy(false); }
  };
  if (rule) return <RuleDialog item={item} onClose={() => setRule(false)} />;
  if (step) return (
    <DocDialog title="정말 지울까요?" onClose={() => setStep(false)} saving={busy} blocked={problems} saveLabel="지우기" onSave={() => void purge()}>
      <Note tone="bad">{item.title} {picked.size}개{total !== picked.size && ` (기록 ${total.toLocaleString("ko-KR")}건)`}를 지워요. 휴지통에도 안 남고 되살릴 수 없어요.</Note>
      <Field label={`확인하려고 개수를 적어 주세요 (${picked.size})`}><Input inputMode="numeric" className="h-12 rounded-xl text-center text-lg font-bold" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 4))} /></Field>
      <Field label="왜 지우나요?"><Input className="h-11 rounded-xl" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-1.5">{["정한 기간이 지남", "더 쓸 일이 없음", "본인이 지워 달라고 함"].map((x) => <Pick key={x} on={why === x} onClick={() => setWhy(x)}>{x}</Pick>)}</div>
    </DocDialog>
  );
  return (
    <DocDialog title={item.title} onClose={onClose} blocked={problems} saveLabel={names && can.length ? "고른 것 지우기" : "닫기"} onSave={names && can.length ? () => setStep(true) : onClose}>
      <dl className="divide-y rounded-2xl border px-3.5 text-sm">{([["무엇", item.what], ["있는 곳", item.place], ["쓰는 까닭", item.purpose], ["얼마나", `${item.n.toLocaleString("ko-KR")}건${item.from ? ` · ${ymd(item.from)}부터` : ""}`], ["보관", <>{item.keep_days != null && <b>{daysText(item.keep_days)}. </b>}{item.keep_note} <Src url={item.source_url} />{(item.decided_by || item.checked) && <span className="block text-muted-foreground">{item.decided_by ? `${item.decided_by} · ${ymd(item.decided_on)} 정함` : item.checked}</span>}</>]] as const).map(([k, v]) => <div key={k} className="flex gap-3 py-2.5"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 [word-break:keep-all]">{v}</dd></div>)}</dl>
      <div className="flex flex-wrap gap-2">{item.url && <Button asChild variant="outline" className="h-11 rounded-xl"><Link to={item.url}>그 화면 열기</Link></Button>}{names && item.keep_days != null && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setRule(true)}>기간 정하기</Button>}</div>
      {names && (error ? <p className="text-sm text-destructive">{(error as Error).message}</p> : !rows ? <Skeleton className="h-32 rounded-2xl" /> : !rows.length ? <Note tone="good">지금 지울 때가 된 것이 없어요.</Note> : (
        <div className="space-y-1">
          {can.length > 0 && <div className="flex items-center justify-between gap-2"><p className="text-sm font-bold">지울 때가 된 것 {can.length}개 · 고른 것 {picked.size}개</p><Button variant="ghost" className="h-11" onClick={() => setPicked(picked.size ? new Set() : new Set(can.slice(0, 500).map((r) => r.id)))}>{picked.size ? "모두 풀기" : can.length > 500 ? "앞 500개 고르기" : "모두 고르기"}</Button></div>}
          <ul className="divide-y rounded-2xl border px-3">{rows.map((r) => <li key={r.id} className="flex min-h-14 items-center gap-3 py-1.5"><label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"><Checkbox className="h-5 w-5" disabled={!r.ok} checked={picked.has(r.id)} onCheckedChange={(v) => setPicked((o) => { const n = new Set(o); if (v) n.add(r.id); else n.delete(r.id); return n; })} /><span className="min-w-0 flex-1 text-sm"><b className="block truncate">{r.label}</b><span className="block truncate text-[13px] text-muted-foreground">{[r.sub, r.at && ymd(r.at), r.n > 1 && `${r.n}건`].filter(Boolean).join(" · ")}</span></span></label>
            {item.key === "customer_resident" && <Button variant="outline" className="h-10 shrink-0 rounded-xl" disabled={purpose.isPending} onClick={() => { const v = window.prompt("어떤 서류에 필요한가요? 비워 두면 까닭을 지워요.", ""); if (v !== null) purpose.mutate({ p_customer: r.id, p_purpose: v }); }}>까닭</Button>}</li>)}</ul>
        </div>
      ))}
    </DocDialog>
  );
}
function RuleDialog({ item, onClose }: { item: PrivacyItem; onClose: () => void }) {
  const save = useDocCall<unknown>("set_privacy_item", { ok: "기간을 정했어요" }), [days, setDays] = useState(String(item.keep_days ?? "")), [by, setBy] = useState(item.decided_by ?? "");
  const n = Number(days), problems = [...(n >= (item.min_days ?? 0) && n <= 7300 && days ? [] : [`${item.min_days ?? 0}일보다 길게 적어 주세요`]), ...(by.trim().length < 2 ? ["누가 정했는지 적어 주세요"] : [])];
  return (
    <DocDialog title="보관 기간 정하기" onClose={onClose} saving={save.isPending} blocked={problems} onSave={() => save.mutate({ p_key: item.key, p_days: n, p_by: by }, { onSuccess: onClose })}>
      <Note>기간이 지나도 저절로 지워지지 않아요. 「지울 때가 된 것」에 나올 뿐이에요. {item.keep_note}</Note>
      <Field label="며칠 동안 갖고 있을까요?" hint={n ? daysText(n) : undefined}><Input inputMode="numeric" className="h-12 rounded-xl text-right text-lg" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 4))} /></Field>
      <Field label="정한 사람"><Input className="h-11 rounded-xl" maxLength={40} value={by} placeholder="예: 대표" onChange={(e) => setBy(e.target.value)} /></Field>
    </DocDialog>
  );
}

function Processors({ d, onOpen }: { d: PrivacyHome; onOpen: (p: PrivacyProcessor | "new") => void }) {
  return <>
    <Note>우리 자료를 맡기거나 넘겨주는 곳이에요. 맡긴 계약이 있는지, 어느 나라에 두는지 하나씩 확인해 적어 주세요.</Note>
    <Card className="px-2 pb-2 sm:px-2"><ul>{d.processors.map((p) => <li key={p.id}><RowButton title={p.name} sub={`${p.work} · ${p.data}`} onClick={() => onOpen(p)} right={<>{p.place === "국외" && <Chip tone="blue">국외</Chip>}<Chip tone={p.contract === true ? "green" : "amber"}>{p.contract === true ? "계약 있음" : p.contract === false ? "계약 없음" : "확인 전"}</Chip></>} /></li>)}</ul>
      <Button variant="outline" className="mx-3 mb-2 mt-2 h-11 gap-1.5 rounded-xl" onClick={() => onOpen("new")}><Plus className="h-4 w-4" />맡긴 곳 더하기</Button></Card>
  </>;
}
function ProcessorDialog({ p, onClose }: { p: PrivacyProcessor | null; onClose: () => void }) {
  const save = useDocCall("save_privacy_processor", { ok: "저장했어요" });
  const [f, setF] = useState(() => ({ id: p?.id ?? crypto.randomUUID(), name: p?.name ?? "", work: p?.work ?? "", data: p?.data ?? "", place: p?.place ?? "모름", keep_note: p?.keep_note ?? "", contract: p?.contract ?? null as boolean | null, note: p?.note ?? "", is_active: true }));
  const problems = [...(f.name.trim().length < 2 ? ["맡긴 곳 이름을 적어 주세요"] : []), ...(f.work.trim() ? [] : ["무슨 일을 맡겼는지 적어 주세요"]), ...(f.data.trim() ? [] : ["어떤 자료가 넘어가는지 적어 주세요"])];
  const box = (k: "name" | "work" | "data" | "keep_note" | "note", l: string, hint?: string) => <Field label={l} hint={hint}><Input className="h-11 rounded-xl" maxLength={k === "name" ? 60 : 200} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <DocDialog title={p ? "맡긴 곳 고치기" : "맡긴 곳 더하기"} onClose={onClose} saving={save.isPending} blocked={problems} onSave={() => save.mutate({ p: f }, { onSuccess: onClose })}>
      {box("name", "맡긴 곳")}{box("work", "맡긴 일")}{box("data", "넘어가는 자료")}
      <div><p className="mb-1 text-sm font-medium">자료를 두는 곳</p><div className="flex flex-wrap gap-1.5">{["국내", "국외", "회사 안", "모름"].map((x) => <Pick key={x} on={f.place === x} onClick={() => setF({ ...f, place: x })}>{x}</Pick>)}</div></div>
      <div><p className="mb-1 text-sm font-medium">맡긴 계약서가 있나요?</p><div className="flex flex-wrap gap-1.5">{([[true, "있어요"], [false, "없어요"], [null, "모름"]] as const).map(([v, l]) => <Pick key={l} on={f.contract === v} onClick={() => setF({ ...f, contract: v })}>{l}</Pick>)}</div><p className="mt-1.5 text-xs text-muted-foreground">계약서는 <Go to="/documents?up=trust">문서함</Go>에 넣어 두면 좋아요.</p></div>
      {box("keep_note", "언제 지우나요")}{box("note", "메모")}
      {p && <Button variant="ghost" className="h-11 text-destructive" disabled={save.isPending} onClick={async () => { if (await confirmAction("이제 안 맡기는 곳인가요? 목록에서 빼요.", "discard")) save.mutate({ p: { ...f, is_active: false } }, { onSuccess: onClose }); }}>이제 안 맡겨요</Button>}
    </DocDialog>
  );
}
