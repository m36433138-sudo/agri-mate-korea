import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const db = supabase as unknown as {
  from: (t: string) => { select: (c: string) => { order: (c: string) => Promise<{ data: Excluded[] | null; error: Error | null }> } };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: string | null; error: Error | null }>;
};
type Excluded = { id: string; account_number_masked: string };

/**
 * 받지 않을 통장 (0132). 농협은 문자 번호가 하나라 개인 통장 문자도 같이 넘어온다.
 * 여기 넣은 통장은 DB가 저장도 알림도 하지 않고, 받은 기록에도 내용을 남기지 않는다.
 */
export function ExcludedAccounts({ open }: { open: boolean }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const { data: rows = [], isLoading, error: loadError } = useQuery({
    queryKey: ["bank-excluded"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await db.from("bank_excluded_accounts").select("id, account_number_masked").order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const change = useMutation({
    mutationFn: async (v: { add: string } | { remove: Excluded }) => {
      const { data, error } = "add" in v
        ? await db.rpc("add_excluded_bank_account", { p_number: v.add })
        : await db.rpc("remove_excluded_bank_account", { p_id: v.remove.id });
      if (error) throw error;
      return data;
    },
    onSuccess: (masked, v) => {
      ["bank-excluded", "deposit-sms-inbox", "bank-deposits"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if ("add" in v) {
        setText("");
        toast({ title: `${masked} 통장은 이제 받지 않아요`, description: "입금도 출금도 저장하지 않고 알림도 가지 않아요." });
      } else toast({ title: `${v.remove.account_number_masked} 통장을 목록에서 뺐어요`, description: "이 통장 입금 문자가 오면 「입금 확인 대기」에 다시 올라와요." });
    },
    onError: (e: Error) => toast({ title: "바꾸지 못했어요", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-1.5">
      <p className="font-medium">4. 개인 통장 빼기</p>
      <p className="text-xs text-muted-foreground">농협은 문자 번호가 하나라서 개인 통장 문자도 같이 넘어와요. 여기 넣은 통장은 저장하지 않고, 알림도 안 가고, 내용도 남지 않아요.</p>
      {loadError ? <p className="text-xs text-destructive">목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p> : rows.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1">
              <span className="min-w-0 truncate font-mono text-xs">{r.account_number_masked}</span>
              <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" disabled={change.isPending} onClick={() => change.mutate({ remove: r })} aria-label={`${r.account_number_masked} 다시 받기`}>
                <X className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !change.isPending) change.mutate({ add: text }); }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="문자에 찍힌 번호 (301-****-0000-00)" aria-label="받지 않을 통장 번호" className="min-w-0 font-mono text-xs" />
        <Button type="submit" variant="outline" className="shrink-0" disabled={!text.trim() || isLoading || change.isPending}>
          {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "넣기"}
        </Button>
      </form>
    </div>
  );
}
