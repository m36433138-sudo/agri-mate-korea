import { useState } from "react";
import { ChevronDown, ChevronRight, FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChips, SearchField, ShowMore } from "@/components/page/PageParts";
import { docGroups, docState, findDocs, firstFill, type DocsHome } from "@/lib/documents";
import { cn } from "@/lib/utils";
import { Card, RowButton, State } from "./DocParts";

/** 문서함 목록: 지난 것 → 곧 끝나는 것 → 쓰는 것 */
export function DocsBox({ data, error, onOpen, onNew }: { data: DocsHome | undefined; error: Error | null; onOpen: (id: string) => void; onNew: (kind?: string) => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [folded, setFolded] = useState<Record<string, boolean>>({ closed: true });
  const [n, setN] = useState(60);
  const [fill, setFill] = useState(false);
  if (error) return <Card><p className="text-sm text-destructive">{error.message}</p></Card>;
  if (!data) return <Skeleton className="h-64 rounded-3xl" />;
  const rows = findDocs(data.rows, q, cat), groups = docGroups(rows, data.today), ff = firstFill(data.kinds, data.rows);
  const cats = [...new Set(data.rows.map((r) => r.category))];
  let room = n;
  return (
    <div className="space-y-4">
      {data.can_manage && ff.left.length > 0 && (
        <Card>
          <button type="button" className="flex w-full items-center gap-3 text-left" aria-expanded={fill} onClick={() => setFill(!fill)}>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">처음에 채울 것 {ff.total}가지 중 {ff.total - ff.left.length}가지 넣었어요</span><span className="block text-[13px] text-muted-foreground">누르면 남은 {ff.left.length}가지가 보여요. 없는 서류는 안 넣어도 돼요</span></span>
            <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", fill && "rotate-180")} /></button>
          {fill && <ul className="mt-2">{ff.left.map((k) => <li key={k.key}><RowButton title={k.title} sub={k.hint} onClick={() => onNew(k.key)} right={<span className="shrink-0 rounded-xl bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground">넣기</span>} /></li>)}</ul>}
        </Card>
      )}
      {data.rows.length > 0 && <div className="flex gap-2"><SearchField value={q} onChange={setQ} placeholder="제목, 상대, 직원, 차" /></div>}
      {cats.length > 1 && <FilterChips label="종류" value={cat} onChange={setCat} options={[{ value: "", label: "모두", count: data.rows.length }, ...cats.map((c) => ({ value: c, label: c, count: data.rows.filter((r) => r.category === c).length }))]} />}
      {!groups.length ? (
        <Card><div className="py-6 text-center"><FilePlus2 className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 text-[17px] font-bold">{data.rows.length ? "찾는 서류가 없어요" : "아직 넣은 서류가 없어요"}</p><p className="mt-1 text-sm text-muted-foreground [word-break:keep-all]">계약서·보험증권·등록증을 찍어 넣으면 끝나는 날 전에 알려 드려요.</p>{(data.can_manage || data.pay) && !data.rows.length && <Button className="mt-4 h-12 rounded-2xl px-6 text-base font-bold" onClick={() => onNew()}>첫 서류 넣기</Button>}</div></Card>
      ) : groups.map((g) => {
        const shown = folded[g.key] ? [] : g.rows.slice(0, Math.max(0, room)); room -= shown.length;
        return (
          <Card key={g.key} className="px-2 pb-2 sm:px-2">
            <button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 text-left" aria-expanded={!folded[g.key]} onClick={() => setFolded({ ...folded, [g.key]: !folded[g.key] })}><span className={cn("text-[15px] font-bold", g.key === "late" && "text-red-700 dark:text-red-300")}>{g.label}</span><span className="text-sm tabular-nums text-muted-foreground">{g.rows.length}</span><ChevronDown className={cn("ml-auto h-4 w-4 text-muted-foreground transition-transform", folded[g.key] && "-rotate-90")} /></button>
            {shown.length > 0 && <ul>{shown.map((r) => { const s = docState(r, data.today); return (
              <li key={r.id}><RowButton title={r.employee_name ? `${r.employee_name} · ${r.title}` : r.title} sub={[r.kind_title !== r.title && r.kind_title, r.vehicle_name, r.party, r.branch, `${r.file_count}장`].filter(Boolean).join(" · ")} onClick={() => onOpen(r.id)} right={<><State label={s.label} tone={s.tone} /><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></>} /></li>); })}</ul>}
          </Card>);
      })}
      <ShowMore shown={Math.min(n, rows.length)} total={rows.filter((r) => !(folded.closed && r.closed_on)).length} onMore={() => setN(n + 60)} />
    </div>
  );
}
