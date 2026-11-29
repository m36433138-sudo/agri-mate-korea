import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/page/PageParts";
import { db } from "@/components/partReceipts/receiptData";
import { normCode } from "@/lib/partCodes";
import { PartFamilyPanel } from "@/components/parts/PartFamily";
import { ArrowRight, GitBranch, Search } from "lucide-react";

type Link = { id: string; old_code: string; new_code: string; source: string; created_at: string };
type Mode = "links" | "gm" | "ynk";

/** 부품관리 「품번 변경」: 품번으로 가족(설계 변경·YNK·사제)을 찾고, 연결 목록·사제·YNK 목록을 본다 */
export default function PartCodesTab() {
  const [input, setInput] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("links");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(50);

  const { data: links = [], isLoading } = useQuery({
    queryKey: ["part-code-links", filter, limit],
    enabled: mode === "links",
    staleTime: 30_000,
    queryFn: async () => {
      let q = db.from("part_code_links").select("id, old_code, new_code, source, created_at").order("source", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
      const f = normCode(filter).replace(/[,()"%]/g, "");
      if (f) q = q.or(`old_code.ilike.%${f}%,new_code.ilike.%${f}%`);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (data ?? []) as Link[];
    },
  });
  const { data: variants = [] } = useQuery({
    queryKey: ["part-variants", mode],
    enabled: mode !== "links",
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("inventory").select("branch, part_code, part_name, quantity, sales_price")
        .ilike("part_code", mode === "gm" ? "%-GM" : "%YNK").order("part_code").limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as { branch: string; part_code: string; part_name: string; quantity: number | null; sales_price: number | null }[];
    },
  });

  const open = (c: string) => { setInput(c); setCode(normCode(c)); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-border/70 bg-card card-shadow p-4 sm:p-5 space-y-3">
        <h2 className="font-bold flex items-center gap-2"><GitBranch className="h-5 w-5 text-primary" /> 품번으로 찾기</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (input.trim()) setCode(normCode(input)); }}>
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={input} onChange={(e) => setInput(e.target.value)} className="pl-9 font-mono" placeholder="예: 23000-060000, 1A0750-40670-YNK" />
          </div>
          <Button type="submit" disabled={!input.trim()}>보기</Button>
        </form>
        <p className="text-xs text-muted-foreground">
          설계 변경은 앞자리 숫자가 1 늘거나(25666 → 25667) 끝자리가 0→1→2로 바뀌는 경우가 많아요. 도면의 「4 → 4-1」 쌍은 미리 연결해 뒀어요.
          끝이 <b>-YNK</b> 면 얀마코리아 제작, <b>-GM</b> 이면 우리 회사 사제예요.
        </p>
        {code && <PartFamilyPanel code={code} />}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Mode> label="목록" value={mode} onChange={setMode} options={[{ value: "links", label: "설계 변경 연결" }, { value: "gm", label: "사제(-GM)" }, { value: "ynk", label: "YNK" }]} />
          {mode === "links" && <Input value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(50); }} placeholder="품번 일부로 거르기" className="max-w-xs font-mono" />}
        </div>
        {mode === "links" ? (
          <ul className="divide-y rounded-3xl border bg-card">
            {isLoading ? <li className="p-4 text-sm text-muted-foreground">불러오는 중…</li> : links.length === 0 ? <li className="p-4 text-sm text-muted-foreground">없어요</li> : links.map((l) => (
              <li key={l.id} className="flex items-center gap-2 px-4 py-2.5 text-sm">
                <button type="button" className="font-mono text-xs hover:text-primary" onClick={() => open(l.old_code)}>{l.old_code}</button>
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <button type="button" className="font-mono text-xs font-semibold hover:text-primary" onClick={() => open(l.new_code)}>{l.new_code}</button>
                <span className="ml-auto text-[11px] text-muted-foreground">{l.source === "도면" ? "도면 4→4-1" : `직접 · ${l.created_at.slice(0, 10)}`}</span>
              </li>
            ))}
            {links.length >= limit && <li className="p-2 text-center"><Button variant="ghost" size="sm" onClick={() => setLimit(limit + 100)}>더 보기</Button></li>}
          </ul>
        ) : (
          <ul className="divide-y rounded-3xl border bg-card">
            {variants.length === 0 ? <li className="p-4 text-sm text-muted-foreground">{mode === "gm" ? "아직 사제 품번이 없어요. 품번을 찾아 「사제 품번 만들기」로 만들 수 있어요." : "없어요"}</li> : variants.map((v) => (
              <li key={`${v.branch}-${v.part_code}`} className="flex items-center gap-2 px-4 py-2.5 text-sm">
                <button type="button" className="font-mono text-xs hover:text-primary" onClick={() => open(v.part_code)}>{v.part_code}</button>
                <span className="truncate flex-1 min-w-0">{v.part_name}</span>
                <span className="text-xs text-muted-foreground shrink-0">{v.branch} {v.quantity ?? 0}개</span>
                <span className="text-xs tabular-nums shrink-0">{v.sales_price != null ? `${v.sales_price.toLocaleString("ko-KR")}원` : "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
