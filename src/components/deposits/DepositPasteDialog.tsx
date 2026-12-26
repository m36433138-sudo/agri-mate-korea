import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { formatPrice } from "@/lib/formatters";
import { accountHintOf, maskAccountNumbers, parseDepositSms, splitSmsBatch } from "@/lib/depositSms";
import { db } from "@/components/purchases/purchaseData";
import { fmtDepositTime } from "./useDeposits";

export function DepositPasteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [text, setText] = useState("");
  const { toast } = useToast();
  const qc = useQueryClient();

  const items = useMemo(
    () => splitSmsBatch(text).map((raw) => ({ raw, parsed: parseDepositSms(raw) })),
    [text],
  );
  const valid = items.filter((i) => i.parsed);

  const save = useMutation({
    mutationFn: async () => {
      // 등록한 회사 통장 문자면 통장 원장에도 같이 넣는다. 통장을 못 찾은 문자는 예전처럼 입금 확인에만
      // 계좌번호는 통장을 찾는 데만 쓰고(hint), 저장하는 원문은 여기서 가려서 보낸다
      let known = 0, before = 0, skipped = 0;
      const rest: typeof valid = [];
      for (const it of valid) {
        const hint = accountHintOf(it.raw);
        const { data, error } = hint ? await db.rpc("record_bank_sms", { p: {
          direction: "in", amount: it.parsed!.amount, occurred_at: it.parsed!.depositedAt, balance_after: it.parsed!.balance, counterparty: it.parsed!.depositorName,
          account_hint: hint, bank: it.parsed!.bank, raw_text: maskAccountNumbers(it.raw), dedupe_key: it.parsed!.dedupeKey, deposit_source: "paste",
        } }) : { data: null, error: null };
        if (error || !data || data.result === "no_account") rest.push(it);
        else if (data.result === "inserted") { if (data.pre_switch) before++; else known++; }
        else if (data.result === "excluded") skipped++;
      }
      if (rest.length === 0) return { added: known, before, skipped, total: valid.length };
      const rows = rest.map(({ raw, parsed }) => ({
        source: "paste", bank: parsed!.bank, depositor_name: parsed!.depositorName, amount: parsed!.amount,
        deposited_at: parsed!.depositedAt, balance: parsed!.balance, raw_text: maskAccountNumbers(raw), dedupe_key: parsed!.dedupeKey,
      }));
      const { data, error } = await (supabase as any).from("bank_deposits")
        .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id, status");
      if (error) throw error;
      // 장부 전환일 전 입금은 DB가 대기에 두지 않고 「처리됨」으로 넣는다
      const saved = (data ?? []) as { status: string }[], waiting = saved.filter((r) => r.status === "pending").length;
      return { added: known + waiting, before: before + saved.length - waiting, skipped, total: valid.length };
    },
    onSuccess: ({ added, before, skipped, total }) => {
      ["bank-deposits", "bank-accounts", "bank-tx"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      const seen = total - added - before - skipped;
      toast({
        title: added > 0 || (before === 0 && skipped === 0) ? `입금 ${added}건을 확인 대기에 올렸어요` : "새로 확인할 입금은 없어요",
        description: [
          before > 0 && `${before}건은 장부 전환일 전 입금이라 승인하지 않고 「처리됨」에 넣었어요.`,
          skipped > 0 && `${skipped}건은 받지 않기로 한 통장이라 저장하지 않았어요.`,
          seen > 0 && `${seen}건은 이미 들어와 있던 문자예요.`,
        ].filter(Boolean).join(" ") || undefined,
      });
      setText("");
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "올리지 못했어요", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>입금 문자 붙여넣기</DialogTitle>
          <DialogDescription>은행 문자를 복사해 붙여넣으세요. 여러 건은 빈 줄로 나눠 주면 돼요.</DialogDescription>
        </DialogHeader>
        <Textarea rows={7} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={"농협 입금610,000원\n11/20 11:26 301-****-0000-00 고객가 잔액1,610,000원"} />
        {items.length > 0 && (
          <div className="rounded-lg border border-border/60 divide-y divide-border/40 max-h-48 overflow-y-auto text-sm">
            {items.map(({ raw, parsed }, i) => (
              <div key={i} className="px-3 py-2 flex items-center gap-2">
                {parsed ? (
                  <>
                    <span className="text-xs text-muted-foreground shrink-0">{parsed.bank} · {fmtDepositTime(parsed.depositedAt)}</span>
                    <span className="font-medium truncate">{parsed.depositorName ?? "입금자 모름"}</span>
                    <span className="ml-auto font-semibold tabular-nums">{formatPrice(parsed.amount)}</span>
                  </>
                ) : (
                  <span className="text-xs text-destructive truncate">입금 문자로 읽지 못함: {raw.slice(0, 40)}</span>
                )}
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => save.mutate()} disabled={valid.length === 0 || save.isPending}>
            {valid.length > 0 ? `${valid.length}건 올리기` : "올리기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
