import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { FormDialogTopBar, formDialogBodyClass, formDialogContentClass } from "@/components/forms/FormDialogTopBar";
import { Note, Section, Warn } from "@/components/accounting/AccParts";
import { useCloseState } from "@/components/accounting/closeData";
import { db, won } from "@/components/purchases/purchaseData";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import type { BankAccountRow, OutflowOptions } from "@/lib/bankReconcile";
import { cn } from "@/lib/utils";
import { bankRpc, invalidateBank } from "./bankData";
import { Chip, MoneyInput } from "./BankParts";

/** 통장 등록(관리자) + 출금 추천을 돕는 규칙·예금주·배운 이름(통장 거래 정리 권한) */
export function BankSettingsDialog({ accounts, options, optionsFailed, isAdmin, onClose }: { accounts: BankAccountRow[]; options: OutflowOptions; optionsFailed?: boolean; isAdmin: boolean; onClose: () => void }) {
  const [form, setForm] = useState<BankAccountRow | "new" | null>(null);
  return (
    <>
      <Dialog open={!form} onOpenChange={(o) => { if (!o && !form) onClose(); }}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader className="text-left"><DialogTitle>통장 설정</DialogTitle><DialogDescription>회사 통장과 출금 추천에 쓰는 규칙이에요</DialogDescription></DialogHeader>
          <Section title="통장" action={isAdmin ? <Button size="sm" onClick={() => setForm("new")}><Plus className="h-4 w-4 mr-1" />통장 등록</Button> : undefined}>
            {accounts.length === 0 && <p className="text-sm text-muted-foreground py-2">등록한 통장이 없어요.</p>}
            <div className="divide-y">
              {accounts.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{a.nickname}{!a.is_active && <span className="text-xs text-muted-foreground"> · 안 씀</span>}</p>
                    <p className="text-xs text-muted-foreground">{a.company_name}{a.branch ? ` · ${a.branch}` : ""} · {a.account_number_masked}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">{a.opening_date} 기초 {won(a.opening_balance)}</p>
                  </div>
                  {isAdmin && <Button variant="ghost" size="icon" aria-label={`${a.nickname} 고치기`} onClick={() => setForm(a)}><Pencil className="h-4 w-4" /></Button>}
                </div>
              ))}
            </div>
            {!isAdmin && <Note>통장 등록과 수정은 관리자만 할 수 있어요.</Note>}
          </Section>
          {optionsFailed && <Warn>지출 분류 규칙과 거래처를 불러오지 못했어요. 창을 닫고 새로고침해 주세요.</Warn>}
          <Rules rules={options.rules} />
          <Holders vendors={options.vendors} />
          <Learned />
        </DialogContent>
      </Dialog>
      {form && <AccountForm account={form === "new" ? null : form} onClose={() => setForm(null)} />}
    </>
  );
}

function AccountForm({ account, onClose }: { account: BankAccountRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: close } = useCloseState();
  const { data: companies = [] } = useQuery({
    queryKey: ["companies-for-bank"],
    queryFn: async () => {
      const { data, error } = await db.from("companies").select("id, company_name").order("sort_order");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; company_name: string }[];
    },
  });
  const [companyId, setCompanyId] = useState(account?.company_id ?? "");
  const [branch, setBranch] = useState(account?.branch ?? "");
  const [nickname, setNickname] = useState(account?.nickname ?? "");
  const [number, setNumber] = useState("");
  const [openDate, setOpenDate] = useState(account?.opening_date ?? "");
  const [openBalance, setOpenBalance] = useState(account ? account.opening_balance.toLocaleString("ko-KR") : "");
  const [active, setActive] = useState(account?.is_active ?? true);
  const date = openDate || close?.switch_date || "";
  const len = number.replace(/\D/g, "").length;
  // 저장할 때 DB도 막는 것들: 거래가 있으면 사업자를, 마감한 날이 걸리면 기초 잔액·기준일을 바꾸지 않는다
  const companyLocked = !!account?.last_tx_at;
  const openingLocked = !!account && !!close?.closed_through && account.opening_date <= close.closed_through;

  const problems: string[] = [];
  if (!companyId) problems.push("어느 사업자 통장인지 골라 주세요");
  if (!nickname.trim()) problems.push("통장 이름을 적어 주세요");
  if (!account && !len) problems.push("계좌번호를 적어 주세요");
  if (len && (len < 10 || len > 16)) problems.push("계좌번호 자릿수를 확인해 주세요");
  if (!date) problems.push("기준일을 적어 주세요");
  if (!openBalance) problems.push("기초 잔액을 적어 주세요 (없으면 0)");

  const save = useMutation({
    mutationFn: () => bankRpc("save_bank_account", { p: {
      id: account?.id ?? null, company_id: companyId, branch: branch || null, nickname: nickname.trim(), account_number: number || null,
      opening_date: date, opening_balance: Number(openBalance.replace(/[^0-9-]/g, "")) || 0, is_active: active, sort_order: account?.sort_order ?? 0,
    } }),
    onSuccess: () => { invalidateBank(qc); toast.success(account ? "통장을 고쳤어요" : "통장을 등록했어요"); onClose(); },
    onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }),
  });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent hideClose className={cn(formDialogContentClass, "sm:max-w-md max-h-[92vh] flex flex-col overflow-hidden")} onInteractOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
        <FormDialogTopBar title={account ? "통장 고치기" : "통장 등록"} onClose={onClose} onSave={() => save.mutate()} saving={save.isPending} saveDisabled={problems.length > 0} blockedReasons={problems} />
        <DialogDescription className="sr-only">회사 통장을 등록해요</DialogDescription>
        <div className={cn(formDialogBodyClass, "flex-1 overflow-y-auto overflow-x-hidden space-y-4 pb-4")}>
          <div className="space-y-1.5">
            <Label>사업자</Label>
            <div className="flex flex-wrap gap-1.5">{companies.map((c) => <Chip key={c.id} on={companyId === c.id} disabled={companyLocked && companyId !== c.id} onClick={() => setCompanyId(c.id)}>{c.company_name}</Chip>)}</div>
            {companyLocked ? <p className="text-xs text-muted-foreground">거래가 들어온 통장이라 사업자를 바꿀 수 없어요. 사업자가 바뀌면 새 통장으로 등록해 주세요.</p>
              : <p className="text-xs text-muted-foreground">없으면 <Link to="/quotes/companies" className="text-primary underline-offset-2 hover:underline">사업자 관리</Link>에서 먼저 추가해 주세요 (법인·개인사업자 구분도 거기서 골라요).</p>}
          </div>
          <div className="space-y-1.5">
            <Label>이 통장을 주로 쓰는 지점</Label>
            <div className="flex flex-wrap gap-1.5">{["장흥", "강진", ""].map((b) => <Chip key={b || "none"} on={branch === b} onClick={() => setBranch(b)}>{b || "정하지 않음"}</Chip>)}</div>
            <p className="text-xs text-muted-foreground">거래한 지점과 돈이 오간 통장의 사업자가 다를 때 「다른 사업자 통장」로 알려 줘요.</p>
          </div>
          <div><Label htmlFor="ba-name">통장 이름</Label><Input id="ba-name" value={nickname} maxLength={30} onChange={(e) => setNickname(e.target.value)} placeholder="예: 본점 농협" /></div>
          <div>
            <Label htmlFor="ba-no">NH농협 계좌번호</Label>
            <Input id="ba-no" value={number} onChange={(e) => setNumber(e.target.value.replace(/[^0-9-]/g, ""))} inputMode="numeric" autoComplete="off" placeholder={account ? `${account.account_number_masked} (바꿀 때만 적기)` : "숫자만 적어도 돼요"} />
            <p className="text-xs text-muted-foreground mt-1">번호는 저장하지 않아요. 가린 번호만 남겨서 문자·엑셀이 이 통장 것인지 맞춰 봐요.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0"><Label htmlFor="ba-date">기준일</Label><Input id="ba-date" type="date" value={date} disabled={openingLocked} onChange={(e) => setOpenDate(e.target.value)} /></div>
            <div className="min-w-0"><Label>기초 잔액</Label><MoneyInput label="기초 잔액" value={openBalance} disabled={openingLocked} onChange={setOpenBalance} minus /></div>
          </div>
          {openingLocked && <Warn>{close!.closed_through}까지 월마감한 기간의 잔액이 바뀌기 때문에 기준일과 기초 잔액은 고칠 수 없어요. 꼭 고쳐야 하면 세무·마감에서 다시 연 뒤 고쳐 주세요.</Warn>}
          <Note>기준일 첫 거래가 있기 전 잔액(전날 마지막 잔액)을 적어요. 기준일 전 거래는 넣지 않아요.</Note>
          {account && <label className="flex items-center justify-between gap-3 text-sm min-h-10">쓰고 있는 통장<Switch checked={active} onCheckedChange={setActive} /></label>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 표 한 줄 넣기·지우기를 같은 방법으로 */
function useRowWrite(table: string) {
  const qc = useQueryClient();
  const done = { onSuccess: () => invalidateBank(qc), onError: (e: Error) => toast.error("저장하지 못했어요", { description: e.message }) };
  const add = useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      const { error } = await db.from(table).insert(row);
      if (error) throw new Error(error.code === "23505" ? "이미 있는 규칙이에요" : error.message);
    }, ...done,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from(table).delete().eq("id", id); if (error) throw new Error(error.message); }, ...done,
  });
  return { add, remove };
}

function RowPill({ text, onRemove }: { text: string; onRemove: () => void }) {
  return <span className="inline-flex items-center gap-1 rounded-full border pl-3 pr-1 min-h-9 text-sm max-w-full"><span className="truncate">{text}</span>
    <button type="button" aria-label={`${text} 지우기`} onClick={onRemove} className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted"><X className="h-3.5 w-3.5" /></button></span>;
}

function Rules({ rules }: { rules: OutflowOptions["rules"] }) {
  const { add, remove } = useRowWrite("bank_category_rules");
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  return (
    <Section title="지출 분류 규칙">
      <Note>출금 적요에 이 말이 있으면 그 분류를 추천해요. 저절로 저장되지는 않아요.</Note>
      <div className="flex flex-wrap gap-1.5">{rules.map((r) => <RowPill key={r.id} text={`${r.keyword} → ${r.category}`} onRemove={() => remove.mutate(r.id)} />)}</div>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <Input value={keyword} maxLength={40} onChange={(e) => setKeyword(e.target.value)} placeholder="적요에 든 말" aria-label="적요에 든 말" className="min-w-0" />
        <Select value={category} onValueChange={setCategory}><SelectTrigger className="min-w-0" aria-label="분류"><SelectValue placeholder="분류" /></SelectTrigger>
          <SelectContent>{EXPENSE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
        <Button size="icon" aria-label="규칙 추가" disabled={keyword.trim().length < 2 || !category || add.isPending} onClick={() => add.mutate({ keyword: keyword.trim(), category }, { onSuccess: () => { setKeyword(""); setCategory(""); } })}><Plus className="h-4 w-4" /></Button>
      </div>
    </Section>
  );
}

type Holder = { id: string; account_holder: string; vendors: { name: string } | null };
function Holders({ vendors }: { vendors: OutflowOptions["vendors"] }) {
  const { add, remove } = useRowWrite("vendor_bank_accounts");
  const [vendor, setVendor] = useState("");
  const [holder, setHolder] = useState("");
  const { data = [] } = useQuery({
    queryKey: ["bank-aliases", "holders"],
    queryFn: async () => { const { data: d, error } = await db.from("vendor_bank_accounts").select("id, account_holder, vendors(name)").order("created_at"); if (error) throw new Error(error.message); return (d ?? []) as Holder[]; },
  });
  return (
    <Section title="거래처 예금주">
      <Note>상호와 예금주 이름이 다른 거래처를 적어 두면 출금 때 바로 추천해요.</Note>
      <div className="flex flex-wrap gap-1.5">{data.map((h) => <RowPill key={h.id} text={`${h.account_holder} → ${h.vendors?.name ?? "거래처"}`} onRemove={() => remove.mutate(h.id)} />)}</div>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <Input value={holder} maxLength={60} onChange={(e) => setHolder(e.target.value)} placeholder="예금주" aria-label="예금주" className="min-w-0" />
        <Select value={vendor} onValueChange={setVendor}><SelectTrigger className="min-w-0" aria-label="거래처"><SelectValue placeholder="거래처" /></SelectTrigger>
          <SelectContent>{vendors.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent></Select>
        <Button size="icon" aria-label="예금주 추가" disabled={!holder.trim() || !vendor || add.isPending} onClick={() => add.mutate({ vendor_id: vendor, account_holder: holder.trim() }, { onSuccess: () => { setHolder(""); setVendor(""); } })}><Plus className="h-4 w-4" /></Button>
      </div>
    </Section>
  );
}

type Alias = { id: string; alias: string; customers: { name: string } | null; vendors: { name: string } | null };
function Learned() {
  const { remove } = useRowWrite("counterparty_aliases");
  const { data = [] } = useQuery({
    queryKey: ["bank-aliases", "learned"],
    queryFn: async () => { const { data: d, error } = await db.from("counterparty_aliases").select("id, alias, customers(name), vendors(name)").order("last_used_at", { ascending: false }).limit(60); if (error) throw new Error(error.message); return (d ?? []) as Alias[]; },
  });
  if (data.length === 0) return null;
  return (
    <Section title="배운 이름">
      <Note>다른 이름으로 오간 돈을 승인하면 기억했다가 다음에 추천해요. 잘못 배운 것은 지워 주세요.</Note>
      <div className="flex flex-wrap gap-1.5">{data.map((a) => <RowPill key={a.id} text={`${a.alias} → ${a.customers?.name ?? a.vendors?.name ?? "-"}`} onRemove={() => remove.mutate(a.id)} />)}</div>
    </Section>
  );
}
