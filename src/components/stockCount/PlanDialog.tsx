import { useMemo, useState } from "react";
import { Columns3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/page/PageParts";
import { StaffPicker } from "@/components/StaffPicker";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { useBranchStock, type Branch } from "@/components/parts/locationData";
import { splitNames } from "@/hooks/useTechnicians";
import { sendPush } from "@/lib/appPush";
import { addDaysKst, todayKst } from "@/lib/kstDate";
import { NONE_COL, OTHER_COL, columnsText, defaultTitle, type StockCount } from "@/lib/stockCount";
import { cn } from "@/lib/utils";
import { ColumnPicker } from "./ColumnPicker";
import { day, useCountAction } from "./countData";

type Where = Branch | "둘 다";
type Person = { name: string; columns: string[] | null };

/** 실사 시작 / 계획 고치기 (이름, 기간, 창고, 할 열, 맡은 사람) */
export function PlanDialog({ count, branch, busy: taken, onClose, onSaved }: {
  count: StockCount | null; branch: Branch; /** 이미 진행 중인 창고 */ busy: string[]; onClose: () => void; onSaved: (ids: string[]) => void;
}) {
  const today = todayKst();
  const [title, setTitle] = useState(count?.title ?? defaultTitle(today));
  const [from, setFrom] = useState(count?.starts_on ?? today);
  const [to, setTo] = useState(count?.ends_on ?? addDaysKst(13));
  const free = (["장흥", "강진"] as const).filter((b) => !taken.includes(b));
  const [where, setWhere] = useState<Where>(count?.branch ?? (free.includes(branch) ? branch : free[0] ?? branch));
  const [some, setSome] = useState(!!count?.columns);
  const [columns, setColumns] = useState<string[]>(count?.columns ?? []);
  const [people, setPeople] = useState<Person[]>(() => (count?.people ?? []).map((p) => ({ name: p.name, columns: p.columns })));
  const [splitting, setSplitting] = useState<string | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const act = useCountAction();
  const one = where === "둘 다" ? null : where;
  const { index } = useBranchStock(one ?? "강진", !!one);
  const choices = useMemo(() => (index ? [...index.columns.map((c) => c.col), ...(index.other.length ? [OTHER_COL] : []), NONE_COL].map((k) => ({ key: k })) : []), [index]);
  const order = choices.map((c) => c.key);
  const problems = [!title.trim() && "실사 이름을 적어 주세요", (!from || !to) && "시작일과 마칠 날을 골라 주세요", from && to && to < from && "마칠 날이 시작일보다 빨라요", one && some && !columns.length && "셀 열을 고르거나 「전체」로 바꿔 주세요"].filter((v): v is string => !!v);

  const save = () => {
    const payload = {
      ...(count ? { id: count.id } : { key, branches: one ? [one] : ["장흥", "강진"] }), title: title.trim(), starts_on: from, ends_on: to,
      columns: one && some ? columns : null, people: people.map((p) => ({ name: p.name, columns: one && p.columns?.length ? p.columns : null })),
    };
    act.mutate({ name: "save_stock_count", args: { p: payload }, done: count ? "계획을 고쳤어요" : "재고 실사를 시작했어요" }, {
      onSuccess: (ids) => {
        const list = ids as string[], before = new Set((count?.people ?? []).map((p) => p.name)), added = people.map((p) => p.name).filter((p) => !before.has(p));
        if (added.length) void sendPush("general", { employee_names: added }, { title: `재고 실사를 맡았어요 · ${where === "둘 다" ? "장흥·강진" : where}`, body: `${day(from)}부터 ${day(to)}까지. 부품관리 「재고 실사」에서 창고 위치대로 세면 돼요.`, url: `/parts?tab=count&count=${list[0]}`, tag: `count-${list[0]}` });
        onSaved(list);
      },
    });
  };
  const setNames = (v: string) => setPeople((old) => splitNames(v).map((name) => old.find((p) => p.name === name) ?? { name, columns: null }));

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !act.isPending) onClose(); }}>
      <DialogContent hideClose className={cn("flex max-h-[92vh] flex-col sm:max-w-lg", formDialogContentClass)} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={count ? "실사 계획 고치기" : "재고 실사 시작"} onClose={onClose} onSave={save} saving={act.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} saveLabel={count ? "저장" : "시작"} />
        <DialogDescription className="sr-only">실사 이름, 기간, 창고, 셀 열, 맡은 사람을 정해요</DialogDescription>
        <div className={cn("min-h-0 flex-1 space-y-5 overflow-y-auto pb-2", formDialogBodyClass)}>
          {!count && (
            <div className="space-y-1.5">
              <Label>창고</Label>
              <Segmented<Where> label="창고" value={where} onChange={(v) => { setWhere(v); setSome(false); setColumns([]); setPeople((p) => p.map((x) => ({ ...x, columns: null }))); }} className="w-full [&>button]:flex-1"
                options={(["장흥", "강진", "둘 다"] as const).filter((w) => (w === "둘 다" ? free.length === 2 : free.includes(w))).map((w) => ({ value: w, label: w }))} />
              {taken.length > 0 && <p className="text-xs text-muted-foreground">{taken.join("·")}은 지금 실사가 진행 중이라 고를 수 없어요.</p>}
              {!one && <p className="text-xs text-muted-foreground">창고마다 하나씩, 실사 두 개가 시작돼요.</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label>기간</Label>
            <div className="flex items-center gap-2">
              <Input type="date" aria-label="시작일" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-11 min-w-0 rounded-xl" />
              <span className="shrink-0 text-muted-foreground">~</span>
              <Input type="date" aria-label="마칠 날" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-11 min-w-0 rounded-xl" />
            </div>
            <div className="flex gap-1.5">
              {/* 새로 짤 때는 시작일부터, 고칠 때는 지금 마칠 날(이미 지났으면 오늘)에 더한다 */}
              {(count ? [[3, "3일 더"], [7, "1주 더"], [14, "2주 더"]] as const : [[7, "1주"], [14, "2주"], [30, "한 달"]] as const).map(([d, label]) => (
                <Button key={d} type="button" variant="outline" size="sm" className="h-9 rounded-full" onClick={() => { const at = !count ? from : to > todayKst() ? to : todayKst(); if (at) setTo(addDaysKst(count ? d : d - 1, Date.parse(`${at}T03:00:00Z`))); }}>{label}</Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="count-title">이름</Label>
            <Input id="count-title" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} className="h-11 rounded-xl" />
          </div>
          {one && (
            <div className="space-y-2">
              <Label>셀 열</Label>
              <Segmented label="셀 열" value={some ? "some" : "all"} onChange={(v) => setSome(v === "some")} className="w-full [&>button]:flex-1" options={[{ value: "all", label: "전체 열" }, { value: "some", label: "일부만" }]} />
              {some && (choices.length ? <ColumnPicker columns={choices} value={columns} onChange={setColumns} /> : <p className="text-sm text-muted-foreground">열 목록을 불러오는 중…</p>)}
            </div>
          )}
          <div className="space-y-2">
            <Label>맡은 사람</Label>
            <StaffPicker multiple pushHint value={people.map((p) => p.name).join(", ")} onChange={setNames} placeholder="같이 셀 사람을 골라요" className="h-11 rounded-xl" />
            <p className="text-xs text-muted-foreground">적힌 사람은 실사하는 동안 「재고 조정」 권한이 없어도 이 화면에서 수량과 위치를 맞출 수 있어요.</p>
            {one && people.map((p) => (
              <div key={p.name} className="rounded-xl border p-2.5">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm"><b>{p.name}</b> <span className="text-muted-foreground">{p.columns?.length ? columnsText(p.columns, order) : "다 같이"}</span></span>
                  <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1 rounded-lg" aria-expanded={splitting === p.name} onClick={() => setSplitting(splitting === p.name ? null : p.name)}><Columns3 className="h-4 w-4" />{splitting === p.name ? "접기" : "열 나누기"}</Button>
                </div>
                {splitting === p.name && <div className="mt-2.5"><ColumnPicker columns={some && columns.length ? choices.filter((c) => columns.includes(c.key)) : choices} value={p.columns ?? []} onChange={(v) => setPeople((l) => l.map((x) => (x.name === p.name ? { ...x, columns: v.length ? v : null } : x)))} /></div>}
              </div>
            ))}
            {!one && people.length > 0 && <p className="text-xs text-muted-foreground">열을 나눠 맡기려면 시작한 다음 창고마다 「계획 고치기」에서 정해 주세요.</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
