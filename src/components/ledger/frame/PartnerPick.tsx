import { useDeferredValue, useState, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Combo } from "./Combo";

export type PartnerHit = { kind: "customer" | "vendor"; id: string; name: string };
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
/** 고객과 업체에서 이름으로 찾기 (각 8개까지). 장부의 거래처는 이름 글이라 이름만 쓴다 */
export async function findPartners(q: string): Promise<PartnerHit[]> {
  const t = q.trim();
  if (!t) return [];
  const [c, v] = await Promise.all([
    supabase.from("customers").select("id, name").ilike("name", like(t)).order("name").limit(8),
    supabase.from("vendors").select("id, name").ilike("name", like(t)).order("name").limit(8),
  ]);
  if (c.error ?? v.error) throw new Error((c.error ?? v.error)!.message);
  const starts = (n: string) => (n.startsWith(t) ? 0 : 1);
  return [...(v.data ?? []).map((x) => ({ kind: "vendor" as const, id: x.id, name: x.name })), ...(c.data ?? []).map((x) => ({ kind: "customer" as const, id: x.id, name: x.name }))].sort((a, b) => starts(a.name) - starts(b.name));
}

export type PartnerPickProps = {
  /** 거래처 이름 글 */
  value: string;
  /** 이름과, 목록에서 골랐으면 그 고객·업체 */
  onChange: (name: string, hit?: PartnerHit) => void;
  onEnter?: () => void;
  dense?: boolean;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  className?: string;
};
/**
 * 거래처 적기: 이름을 치면 고객·업체가 뜬다. 고르지 않고 친 글 그대로 써도 된다(은행, 세무서처럼 등록하지 않은 곳).
 * ↓ 로 목록에 들어가 Enter 로 고르고, 목록에 들어가지 않고 Enter 를 치면 친 글이 그대로 들어간다.
 */
export function PartnerPick({ value, onChange, label = "거래처", placeholder = "거래처 이름", ...rest }: PartnerPickProps) {
  const [q, setQ] = useState(""), term = useDeferredValue(q.trim());
  const { data, isFetching } = useQuery({ queryKey: ["partner-find", term], enabled: term.length > 0, staleTime: 60_000, queryFn: () => findPartners(term), placeholderData: (o: PartnerHit[] | undefined) => o });
  return (
    <Combo<PartnerHit> {...rest} label={label} placeholder={placeholder} text={value} loading={isFetching && !data?.length}
      items={(query) => (query.trim() ? data ?? [] : [])} itemKey={(h) => `${h.kind}:${h.id}`} onQuery={setQ}
      onPick={(h) => onChange(h.name, h)} onText={(t) => { if (t !== value) onChange(t, undefined); }}
      renderItem={(h) => <><span className="min-w-0 flex-1 truncate">{h.name}</span><span className="shrink-0 text-[11px] text-muted-foreground">{h.kind === "vendor" ? "업체" : "고객"}</span></>} />
  );
}
