import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { passwordError, passwordProblem } from "@/lib/password";

/** 내 비밀번호 바꾸기 (앱·알림 설정, 고객 마이페이지). 지금 비밀번호로 본인인지 먼저 확인하고, 다른 기기는 로그아웃한다 */
export function PasswordChange() {
  const [v, setV] = useState({ now: "", next: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    const p = passwordProblem(v.now, v.next, v.again);
    setProblem(p);
    if (p || busy) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user?.email) throw new Error("no user");
      const check = await supabase.auth.signInWithPassword({ email: data.user.email, password: v.now });
      if (check.error) throw check.error;
      const { error } = await supabase.auth.updateUser({ password: v.next });
      if (error) throw error;
      const out = await supabase.auth.signOut({ scope: "others" });
      setV({ now: "", next: "", again: "" });
      toast.success("비밀번호를 바꿨어요", { description: out.error ? "다른 기기는 로그아웃하지 못했어요. 잃어버린 기기가 있으면 관리자에게 알려 주세요." : "다른 기기에서는 새 비밀번호로 다시 로그인해야 해요." });
    } catch (e) {
      setProblem(passwordError(e as Error));
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof typeof v, label: string, auto: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`pw-${k}`}>{label}</Label>
      <Input id={`pw-${k}`} type="password" autoComplete={auto} className="h-12 rounded-xl text-base" value={v[k]} disabled={busy}
        onChange={(e) => { setV({ ...v, [k]: e.target.value }); setProblem(null); }} />
    </div>
  );
  return (
    <form className="max-w-sm space-y-3" data-help-private onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {field("now", "지금 비밀번호", "current-password")}
      {field("next", "새 비밀번호 (8자 이상)", "new-password")}
      {field("again", "새 비밀번호 한 번 더", "new-password")}
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      <Button type="submit" className="h-12 w-full rounded-2xl text-base font-bold" disabled={busy}>{busy ? "바꾸는 중…" : "비밀번호 바꾸기"}</Button>
    </form>
  );
}
