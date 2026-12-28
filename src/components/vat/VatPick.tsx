import { useEffect } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Company } from "@/lib/companyRules";
import { todayKst } from "@/lib/kstDate";
import { vatKeys, vatLabel } from "@/lib/vatPrep";

/** 사업자와 신고 기간 고르기 한 줄. all 이면 「모든 사업자」도 고를 수 있다 */
export function VatPick({ companies, company, periodKey, set, all }: { companies: Company[]; company: string | null; periodKey: string; set: (p: { company?: string | null; key?: string }) => void; all?: boolean }) {
  const keys = vatKeys(todayKst(), true), known = companies.some((c) => c.id === company), first = companies[0]?.id;
  useEffect(() => { if (first && !known && !(all && company === null)) set({ company: all ? null : first }); }, [first, known]); // eslint-disable-line react-hooks/exhaustive-deps -- 목록이 왔을 때 한 번
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex">
      <Select value={known ? company! : "all"} onValueChange={(v) => set({ company: v === "all" ? null : v })}>
        <SelectTrigger className="h-11 min-w-0 rounded-xl bg-card text-left sm:w-64 [&>span]:truncate" aria-label="사업자"><SelectValue placeholder="사업자" /></SelectTrigger>
        <SelectContent>{all && <SelectItem value="all">모든 사업자</SelectItem>}{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
      </Select>
      <Select value={periodKey} onValueChange={(key) => set({ key })}>
        <SelectTrigger className="h-11 min-w-0 rounded-xl bg-card sm:w-52" aria-label="신고 기간"><SelectValue /></SelectTrigger>
        <SelectContent>{keys.map((k) => <SelectItem key={k} value={k}>{vatLabel(k)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
