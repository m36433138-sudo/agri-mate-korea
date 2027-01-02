import { confirmAction } from "@/components/ui/confirmAction";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, Check, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Chip } from "@/components/bank/BankParts";
import { Note, Retry, Section, Warn } from "@/components/accounting/AccParts";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { SearchField, ShowMore } from "@/components/page/PageParts";
import { useUserRole } from "@/hooks/useUserRole";
import { supabase } from "@/integrations/supabase/client";
import { shrinkPhoto } from "@/lib/partHolds";
import { todayKst } from "@/lib/kstDate";
import { TableOut } from "@/components/accounting/TableOut";
import { BookTable, bookExcel, bookSheet, printBook, type BookCol } from "@/components/ledger/frame";
import { FARM_KINDS, monthlyZero, vatLabel, type ZeroData } from "@/lib/vatPrep";
import { VatPick } from "./VatPick";
import { keyRange, md, useRulesBoard, useVatPick, useVatSave, useZeroRate, won } from "./vatData";

type Person = ZeroData["people"][number];
type Rule = ZeroData["rules"][number];

type ZeroMonth = ReturnType<typeof monthlyZero>[number];
const zeroCols = (rows: ZeroMonth[]): BookCol<ZeroMonth>[] => [
  { key: "ym", head: "달", width: "5.5rem", value: (m) => m.달, className: "tabular-nums" },
  { key: "cls", head: "종류", grow: true, value: (m) => m.종류 },
  { key: "n", head: "건수", width: "5rem", align: "right", value: (m) => m.건수, cell: (m) => <span className="tabular-nums">{m.건수.toLocaleString("ko-KR")}</span> },
  { key: "qty", head: "수량", width: "6rem", align: "right", value: (m) => m.수량, cell: (m) => <span className="tabular-nums">{m.수량.toLocaleString("ko-KR")}</span> },
  { key: "amt", head: "금액", num: true, value: (m) => m.금액, foot: rows.reduce((s, m) => s + m.금액, 0) },
];

/** 세무·마감 「영세율·농민」: 부가세 없이 판 고객의 농민 확인, 달마다 판 금액, 영세율 품목 */
export function FarmBoard() {
  const { company, key, set } = useVatPick();
  const [from, to] = keyRange(key);
  const { data: b } = useRulesBoard();
  const { data: z, isLoading, error, refetch, isFetching } = useZeroRate(company, from, to);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(30);
  const [edit, setEdit] = useState<Person | null>(null);
  const [rule, setRule] = useState<Rule | null>(null);
  const { isAdmin } = useUserRole();
  const people = useMemo(() => (z?.people ?? []).filter((p) => (all || !p.proof) && (!q.trim() || (p.name ?? "").includes(q.trim()))), [z, all, q]);
  // 사업자를 고르면 그 사업자 것만 센다. 아직 모르는 거래는 따로 적는다
  const months = useMemo(() => monthlyZero((z?.rows ?? []).filter((r) => !company || r.company_id === company)), [z, company]);
  const loose = (z?.rows ?? []).filter((r) => company && !r.company_id);
  const mCols = useMemo(() => zeroCols(months), [months]);
  const looseText = `어느 사업자 일인지 몰라 뺀 것이 ${loose.length}건(${won(loose.reduce((s, r) => s + r.supply, 0))}) 있어요. 「사업자」 탭에서 정해 주세요.`;
  const top = { title: "달마다 영세율로 판 금액", company: b?.companies.find((c) => c.id === company)?.name ?? "모든 사업자", period: vatLabel(key) };
  const none = (z?.people ?? []).filter((p) => !p.proof).length;
  return (
    <div className="space-y-4">
      <VatPick companies={b?.companies ?? []} company={company} periodKey={key} set={set} all />
      {error ? <Retry busy={isFetching} onRetry={() => void refetch()}>{(error as Error).message}</Retry> : isLoading || !z ? <Skeleton className="h-72 rounded-3xl" /> : (
        <>
          <Section title="농민 확인">
            <p className="text-sm text-muted-foreground [word-break:keep-all]">부가세 없이 산 고객이 농민인지 서류를 보고 한 번만 적어 두면 돼요. 농업경영체 등록 확인서나 농업인 확인서면 돼요.</p>
            <div className="flex flex-wrap items-center gap-1.5"><Chip on={!all} onClick={() => setAll(false)}>확인할 고객 {none}</Chip><Chip on={all} onClick={() => setAll(true)}>모두 {z.people.length}</Chip></div>
            {z.people.length > 8 && <SearchField value={q} onChange={setQ} placeholder="고객 이름" />}
            {!people.length ? <p className="py-6 text-center text-sm text-muted-foreground">{q.trim() ? "맞는 고객이 없어요." : z.people.length ? "모두 확인했어요." : "이 기간에 영세율로 판 고객이 없어요."}</p> : (
              <ul className="divide-y rounded-2xl border">{people.slice(0, limit).map((p) => (
                <li key={p.id}><button type="button" onClick={() => setEdit(p)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/40">
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.name}</span><span className="block text-xs text-muted-foreground">{[p.branch, `${p.n}건 ${won(p.supply)}`].filter(Boolean).join(" · ")}</span></span>
                  {p.proof ? <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><ShieldCheck className="h-4 w-4" />확인함</span> : <span className="shrink-0 rounded-xl bg-primary/10 px-3 py-2 text-xs font-semibold text-primary">확인하기</span>}
                </button></li>
              ))}</ul>
            )}
            <ShowMore shown={Math.min(limit, people.length)} total={people.length} onMore={() => setLimit((l) => l + 100)} />
          </Section>
          <Section title="달마다 영세율로 판 금액" action={months.length > 0 ? <TableOut label="달마다 영세율로 판 금액" onExcel={() => bookExcel(`영세율판매_${from}_${to}`, [bookSheet("달마다", { cols: mCols, rows: months }, top)])} onPrint={() => printBook({ ...top, cols: mCols, rows: months, notes: loose.length ? [looseText] : [] })} /> : undefined}>
            {!months.length ? <p className="text-sm text-muted-foreground">없어요.</p> : (
              <BookTable<ZeroMonth> label="달마다 영세율로 판 금액" cols={mCols} rows={months} rowKey={(m) => m.달 + m.종류} maxHeight="none"
                renderCard={(m) => <><span className="min-w-0 flex-1 text-sm">{Number(m.달.slice(5))}월 {m.종류}<span className="ml-1.5 text-xs text-muted-foreground">{m.건수}건 · 수량 {m.수량.toLocaleString("ko-KR")}</span></span><b className="shrink-0 text-sm tabular-nums">{won(m.금액)}</b></>} />
            )}
            {loose.length > 0 && <Warn>{looseText}</Warn>}
            <Note>품목마다 적은 표는 「부가세」 탭의 「세무사 엑셀」에 들어 있어요. 판매기록표와 월별 판매액 표의 자세한 칸은 세무사에게 맞춰 달라고 해 주세요.</Note>
          </Section>
          <Section title="영세율로 팔 수 있는 품목">
            {z.rules.some((r) => !r.basis) && <Warn>아직 세무사 확인을 받지 않은 품목이 있어요. 지금은 예전처럼 영세율 고객에게 판 것을 모두 영세율로 두고 있어요.</Warn>}
            <ul className="divide-y rounded-2xl border">{z.rules.map((r) => (
              <li key={`${r.item_class}|${r.valid_from}`} className="flex min-h-14 items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{r.item_class}</span><span className="block text-xs text-muted-foreground [word-break:keep-all]">{r.basis ? `${r.basis}${r.by ? ` · ${r.by}` : ""}` : "세무사 확인 전"}{r.valid_from > "2000-01-01" ? ` · ${r.valid_from.replace(/-/g, ".")}부터` : ""}</span></span>
                <span className="shrink-0 text-sm font-semibold">{r.zero_ok ? "영세율" : "과세"}</span>
                {isAdmin && <Button size="sm" variant="outline" className="h-10 rounded-xl" onClick={() => setRule(r)}>고치기</Button>}</li>
            ))}</ul>
          </Section>
        </>
      )}
      {edit && z && <FarmProofDialog person={edit} old={z.proofs.filter((p) => p.customer_id === edit.id)} onClose={() => setEdit(null)} />}
      {rule && <ZeroRuleDialog rule={rule} onClose={() => setRule(null)} />}
    </div>
  );
}

const shell = `sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden ${formDialogContentClass}`;
const BUCKET = "farm-proofs";

function FarmProofDialog({ person, old, onClose }: { person: Person; old: ZeroData["proofs"]; onClose: () => void }) {
  const save = useVatSave<{ p: unknown }>("save_farm_proof"), del = useVatSave<{ p_id: string }, string | null>("delete_farm_proof");
  const [kind, setKind] = useState<(typeof FARM_KINDS)[number]>("농업경영체 등록");
  const [on, setOn] = useState(todayKst());
  const [until, setUntil] = useState("");
  const [memo, setMemo] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [safe, setSafe] = useState(false);
  const [busy, setBusy] = useState(false);
  const problems = [...(!on ? ["확인한 날을 골라 주세요"] : []), ...(until && until < on ? ["유효기간이 확인한 날보다 빨라요"] : []), ...(photo && !safe ? ["사진에 주민등록번호 뒷자리가 안 보이는지 확인해 주세요"] : [])];
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { const blob = await shrinkPhoto(f); setPhoto({ blob, url: URL.createObjectURL(blob) }); setSafe(false); } catch (e) { toast.error((e as Error).message); }
  };
  const submit = async () => {
    setBusy(true);
    let path: string | null = null;
    try {
      if (photo) {
        path = `${person.id}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from(BUCKET).upload(path, photo.blob, { contentType: "image/jpeg" });
        if (up.error) throw new Error(`사진을 올리지 못했어요: ${up.error.message}`);
      }
      await save.mutateAsync({ p: { customer_id: person.id, kind, checked_on: on, valid_until: until || null, photo_path: path, memo: memo.trim() || null } });
      toast.success(`${person.name} 고객을 확인했어요`); onClose();
    } catch (e) { if (path) void supabase.storage.from(BUCKET).remove([path]); toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const open = async (path: string) => { const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300); if (data) window.open(data.signedUrl, "_blank", "noopener"); else toast.error("사진을 열지 못했어요"); };
  const remove = async (p: ZeroData["proofs"][number]) => {
    if (!(await confirmAction("이 확인을 지울까요? 사진도 같이 지워져요.", "delete"))) return;
    del.mutate({ p_id: p.id }, { onSuccess: (path) => { if (path) void supabase.storage.from(BUCKET).remove([path]); toast.success("지웠어요"); onClose(); }, onError: (e) => toast.error((e as Error).message) });
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title="농민 확인" onClose={onClose} onSave={() => void submit()} saving={busy} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <div className={`flex-1 space-y-5 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          <div className="rounded-2xl bg-muted/50 px-3 py-2.5"><p className="font-semibold">{person.name}</p><DialogDescription className="text-xs">이 기간에 부가세 없이 {person.n}건 {won(person.supply)} · <Link to={`/customers/${person.id}`} className="text-primary hover:underline">고객 보기</Link></DialogDescription></div>
          {old.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm"><Check className="h-4 w-4 shrink-0 text-emerald-600" /><span className="min-w-0 flex-1">{p.kind}<span className="block text-xs text-muted-foreground">{md(p.checked_on)} {p.by ?? ""} 확인{p.valid_until ? ` · ${p.valid_until.replace(/-/g, ".")}까지` : ""}{p.memo ? ` · ${p.memo}` : ""}</span></span>
              {p.photo_path && <Button size="sm" variant="ghost" className="h-10" onClick={() => void open(p.photo_path!)}>사진</Button>}<Button size="sm" variant="ghost" className="h-10 text-destructive" disabled={del.isPending} onClick={() => remove(p)}>지우기</Button></div>
          ))}
          <div className="space-y-2"><Label>무엇을 봤어요?</Label><div className="flex flex-wrap gap-1.5">{FARM_KINDS.map((k) => <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{k}</Chip>)}</div></div>
          <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label>확인한 날</Label><Input type="date" className="h-11" value={on} max={todayKst()} onChange={(e) => setOn(e.target.value)} aria-label="확인한 날" /></div><div className="space-y-1.5"><Label>유효기간 (있으면)</Label><Input type="date" className="h-11" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="유효기간" /></div></div>
          <div className="space-y-2">
            <Label>서류 사진 (안 올려도 돼요)</Label>
            <Warn>주민등록번호 뒷자리는 종이로 가리고 찍어 주세요. 사진은 세무 권한이 있는 사람만 볼 수 있어요.</Warn>
            {photo ? (
              <div className="space-y-2"><div className="relative"><img src={photo.url} alt="올릴 서류 사진" className="max-h-72 w-full rounded-2xl border object-contain" /><button type="button" aria-label="사진 빼기" className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full bg-background/90 shadow" onClick={() => setPhoto(null)}><X className="h-4 w-4" /></button></div>
                <label className="flex min-h-11 items-center gap-3 text-sm"><Switch checked={safe} onCheckedChange={setSafe} aria-label="주민등록번호 가림 확인" />주민등록번호 뒷자리가 안 보여요</label></div>
            ) : (
              <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed text-sm font-medium"><Camera className="h-4 w-4" />찍거나 고르기<input type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
            )}
          </div>
          <div className="space-y-1.5"><Label>메모</Label><Input className="h-11" maxLength={200} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="안 적어도 돼요. 등록번호는 적지 마세요" /></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ZeroRuleDialog({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const save = useVatSave<{ p: unknown }>("save_zero_rate_rule");
  const [ok, setOk] = useState(rule.zero_ok);
  const [basis, setBasis] = useState(rule.basis ?? "");
  const [from, setFrom] = useState(todayKst());
  const changed = ok !== rule.zero_ok, problems = [...(!basis.trim() ? ["누구에게 어떻게 확인했는지 적어 주세요"] : []), ...(changed && !from ? ["언제부터인지 골라 주세요"] : [])];
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent hideClose className={shell} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={`${rule.item_class} 영세율`} onClose={onClose} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems}
          onSave={() => save.mutate({ p: { item_class: rule.item_class, zero_ok: ok, basis: basis.trim(), valid_from: changed ? from : rule.valid_from } }, { onSuccess: () => { toast.success("정했어요"); onClose(); }, onError: (e) => toast.error((e as Error).message) })} />
        <div className={`flex-1 space-y-5 overflow-y-auto pb-4 ${formDialogBodyClass}`}>
          <DialogDescription>영세율 고객에게 이 품목을 팔 때 부가세를 받지 않나요? 세무사에게 물어보고 고르세요.</DialogDescription>
          <div className="flex gap-1.5"><Chip on={ok} onClick={() => setOk(true)}>영세율 (부가세 0)</Chip><Chip on={!ok} onClick={() => setOk(false)}>과세 (부가세 10%)</Chip></div>
          {changed && <div className="space-y-1.5"><Label>언제 판 것부터 바꿔요?</Label><Input type="date" className="h-11 w-44" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="바뀌는 날" /><p className="text-xs text-muted-foreground">그날부터 적힌 거래는 이미 적은 것도 같이 나눠요. 손님이 낸 돈은 그대로고 공급가와 부가세만 달라져요.</p></div>}
          <div className="space-y-1.5"><Label>누구에게 확인했어요?</Label><Input className="h-11" maxLength={200} value={basis} onChange={(e) => setBasis(e.target.value)} placeholder="예: 2027년 1월 세무사 확인" /></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
