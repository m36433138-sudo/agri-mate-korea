import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Copy, RefreshCw, Send, Loader2, CheckCircle2, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { copyText } from "@/lib/copyText";
import { cn } from "@/lib/utils";
import { isAppTest, phoneState } from "@/lib/depositPhone";
import { HELPER_APK_URL } from "@/lib/nativeLocation";
import { ExcludedAccounts } from "./ExcludedAccounts";

type InboxRow = { id: string; received_at: string; result: string; raw_text: string | null; content_type: string | null; body_keys: string | null };

const RESULT: Record<string, { label: string; tone: string; hint?: string }> = {
  saved: { label: "저장됨", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  saved_out: { label: "출금 저장됨", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", hint: "통장·자금의 「출금 정리」에 올라갔어요" },
  no_account: { label: "모르는 통장 출금", tone: "bg-slate-500/15 text-slate-700 dark:text-slate-300", hint: "등록한 회사 통장이 아니라서 저장하지 않았어요. 회사 통장이면 통장·자금 → 「통장 설정」에서 등록해 주세요" },
  excluded: { label: "받지 않는 통장", tone: "bg-slate-500/15 text-slate-700 dark:text-slate-300", hint: "「개인 통장 빼기」에 넣은 통장이라 저장하지 않았어요. 내용도 남기지 않아요" },
  duplicate: { label: "이미 받음", tone: "bg-slate-500/15 text-slate-700 dark:text-slate-300", hint: "같은 문자가 두 번 와서 한 번만 저장했어요" },
  not_deposit: { label: "입금 문자 아님", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300", hint: "「입금」과 금액을 못 찾았어요. 내용이 문자 본문 그대로인지 확인하세요" },
  empty: { label: "내용 없음", tone: "bg-red-500/15 text-red-700 dark:text-red-300", hint: "본문이 비어 왔어요. 전달 앱의 보낼 내용에 문자 본문 자리(SMS to URL Forwarder는 %text%)가 그대로 있는지 보고, 보내는 방법은 POST로 두세요" },
  unauthorized: { label: "주소 틀림", tone: "bg-red-500/15 text-red-700 dark:text-red-300", hint: "예전 주소(키)로 왔어요. 휴대폰 앱에 지금 주소를 다시 넣어 주세요" },
  test: { label: "연결 시험", tone: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  error: { label: "저장 실패", tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
};
/** 전달 앱의 Test 단추로 온 줄은 「입금 문자 아님」 대신 이렇게 보인다 */
const APP_TEST = { label: "앱 시험 도착", tone: "bg-sky-500/15 text-sky-700 dark:text-sky-300", hint: "주소가 맞아요. 이제 진짜 입금·출금 문자가 오면 저장돼요" };
const F_DROID_APP = "https://f-droid.org/packages/tech.bogomolov.incomingsmsgateway/";
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/deposit-sms`;

export function DepositSetupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: token } = useQuery({
    queryKey: ["deposit-sms-token"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("deposit_sms_settings").select("token").eq("id", true).maybeSingle();
      if (error) throw error;
      return (data?.token as string) ?? null;
    },
  });
  const url = token ? `${BASE}?token=${token}` : "";
  const [testing, setTesting] = useState(false);

  // 서버가 받은 요청 기록 (휴대폰 앱은 「성공」이라는데 안 들어올 때 원인 확인용)
  const { data: inbox = [], isLoading: inboxLoading, refetch: refetchInbox } = useQuery<InboxRow[]>({
    queryKey: ["deposit-sms-inbox"],
    enabled: open,
    refetchInterval: open ? 10_000 : false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("deposit_sms_inbox")
        .select("id, received_at, result, raw_text, content_type, body_keys").order("received_at", { ascending: false }).limit(15);
      if (error) throw error;
      return data ?? [];
    },
  });

  const test = async () => {
    setTesting(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "[연결 시험] 관리 화면에서 보낸 시험 요청" }) });
      const j = await res.json().catch(() => ({}));
      toast(res.ok ? { title: "연결 정상", description: "서버가 받았어요. 아래 기록에 「연결 시험」이 떠요." } : { title: "연결 실패", description: j.error ?? `응답 ${res.status}`, variant: "destructive" });
      refetchInbox();
    } catch (e) {
      toast({ title: "연결 실패", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const regen = useMutation({
    mutationFn: async () => {
      const t = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
      const { error } = await (supabase as any).from("deposit_sms_settings").update({ token: t, updated_at: new Date().toISOString() }).eq("id", true);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deposit-sms-token"] });
      toast({ title: "새 주소를 만들었어요", description: "휴대폰 앱에 새 주소를 다시 넣어야 해요. 예전 주소는 더 이상 받지 않아요." });
    },
  });

  const copy = () => copyText(url, "주소를 복사했어요. 이제 광문 도우미에서 붙여넣기를 눌러 주세요");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>입금 문자 자동 받기 설정</DialogTitle>
          <DialogDescription>입출금 문자가 오는 휴대폰에서 한 번만 설정하면, 입금은 「입금 확인 대기」에, 출금은 통장·자금의 「출금 정리」에 자동으로 떠요.</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-4 text-sm">
          <PhoneStatus inbox={inbox} loading={inboxLoading} />
          <div className="space-y-1.5">
            <p className="font-medium">1. 받는 주소 (남에게 알려주지 마세요)</p>
            <div className="flex gap-2">
              <Input readOnly value={url || "불러오는 중..."} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
            </div>
            <Button className="h-12 w-full rounded-xl" onClick={copy} disabled={!url}><Copy className="h-4 w-4 mr-1.5" />주소 복사</Button>
            <p className="text-xs text-muted-foreground">안 되면 위 주소를 길게 눌러 「전체 선택」 → 「복사」를 눌러 주세요.</p>
            {url && (
              <div className="flex items-center gap-3 rounded-lg border p-3">
                <div className="rounded-md bg-background p-2 shrink-0" aria-label="받는 주소 QR 코드">
                  <QRCodeSVG value={url} size={116} level="M" bgColor="transparent" fgColor="currentColor" className="text-foreground" />
                </div>
                <p className="text-xs text-muted-foreground">문자가 오는 휴대폰에서 이 화면을 열었으면 위 「주소 복사」를 누르세요. 컴퓨터라면 그 휴대폰 카메라로 QR을 찍어 주소를 복사하세요.</p>
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="font-medium">2. 휴대폰 설정 (안드로이드, 한 번만)</p>
            <a href={HELPER_APK_URL} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground">
              <Smartphone className="h-4 w-4" /> 「광문 도우미」 앱 받기
            </a>
            <ol className="list-decimal pl-5 space-y-1.5 text-muted-foreground">
              <li>통장 문자가 오는 휴대폰에서 위 단추를 눌러 설치해요. 우리가 만든 앱이라 「출처를 알 수 없는 앱」 안내가 떠요. 안 받아지면 크롬에서 <code>cs.gwangmun.com/app/helper.apk</code>를 열어 주세요.</li>
              <li>이 화면으로 돌아와 <b className="text-foreground">1번 주소를 복사</b>하고, 앱의 「농협 문자」 메뉴에서 「복사한 주소 붙여넣기」를 눌러요. 바로 연결을 시험해요.</li>
              <li>앱에 보이는 파란 단추를 차례로 눌러 모두 초록 체크로 바꿔요 (문자 권한, 메시지 알림 읽기, 배터리).</li>
              <li>권한이 「제한된 설정」으로 막히면: 휴대폰 설정 → 애플리케이션 → 광문 도우미 → ⋮ → 「제한된 설정 허용」을 누르고 다시 해요.</li>
              <li>예전에 쓰던 「Sms Forwarder」는 지워도 돼요. 같이 켜 둬도 같은 문자는 한 번만 저장돼요.</li>
            </ol>
            <p className="text-xs text-muted-foreground">농협 번호(1588-2100)의 입금·출금 문자만 보내고 인증번호는 보내지 않아요. 채팅+로 온 문자도 읽고, 못 보낸 문자는 남겨 두었다가 다시 보내요.</p>
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-xs font-medium">앱이 설치되지 않으면: 다른 무료 앱 쓰기</summary>
              <div className="pt-2">
            <ol className="list-decimal pl-5 space-y-1.5 text-muted-foreground">
              <li>휴대폰 인터넷으로 <a href="https://f-droid.org" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">f-droid.org</a>에 들어가 무료 앱 스토어 <b className="text-foreground">F-Droid</b>를 설치해요. 다른 사이트에서는 받지 마세요.</li>
              <li>F-Droid에서 <a href={F_DROID_APP} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">「SMS to URL Forwarder」</a>를 찾아 설치하고, 열었을 때 문자(SMS)를 허용해요. 요금도 광고도 없어요. 앱 글자는 영어예요.</li>
              <li>앱에서 <b className="text-foreground">+</b>를 누르고 두 칸만 채워요.
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  <li><b className="text-foreground">Sender</b>: 농협 문자 번호 <code>15882100</code>. <code>*</code>로 두면 인증번호 같은 다른 문자까지 넘어오니 쓰지 마세요.</li>
                  <li><b className="text-foreground">Webhook URL</b>: 위 1번 주소를 붙여넣기(<code>deposit-sms?token=</code>이 들어 있어야 해요. 전산 화면 주소가 아니에요). 나머지는 그대로 두세요.</li>
                </ul>
              </li>
              <li>같은 화면에서 <b className="text-foreground">Test</b>를 눌러 아래 「최근 받은 기록」에 「앱 시험 도착」이 뜨는지 보고, <b className="text-foreground">Add</b>를 눌러 저장해요. 앱에 success가 떠도 기록에 없으면 주소가 다른 거예요.</li>
              <li><b className="text-foreground">배터리 제한 풀기</b>: 휴대폰 설정 → 애플리케이션 → Sms Forwarder → 배터리 → 「제한 없음」. 안 풀면 늦게 보내거나 멈춰요. 같은 화면의 권한에서 SMS가 「허용」인지 보고, <b className="text-foreground">「사용하지 않는 앱 관리」는 꺼</b> 주세요. 켜 두면 휴대폰이 나중에 문자 권한을 빼앗아요.</li>
              <li><b className="text-foreground">채팅+ 끄기</b>: 문자는 오는데 아래 기록에 없으면 은행 문자가 채팅+(RCS)로 온 거예요. 앱은 일반 문자만 읽어요. 메시지 앱 → ⋮ → 설정 → 채팅+ 설정에서 꺼 주세요.</li>
              <li>설치할 때 켠 「출처를 알 수 없는 앱 설치」는 다시 꺼 두고, 예전에 쓰던 「SMS 자동전달」은 지워도 돼요.</li>
            </ol>
              </div>
            </details>
            <p className="text-xs text-muted-foreground"><b className="text-foreground">아이폰</b>: 단축어 → 자동화 → 「메시지」(내용에 「농협」 포함) → 「URL의 콘텐츠 가져오기」 방법 POST, 주소 붙여넣기, 본문 JSON에 <code>text</code> = 메시지 내용.</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-medium">3. 확인</p>
            <p className="text-muted-foreground">다음 입금·출금 문자가 왔을 때 맨 위가 「휴대폰 연결됨」으로 바뀌면 끝이에요. 안 바뀌면 아래 「최근 받은 기록」을 보세요. 빠진 문자가 있어도 통장·자금에 농협 엑셀을 올리면 채워지고, 겹친 것은 하나로 합쳐져요.</p>
          </div>
          <ExcludedAccounts open={open} />
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">최근 받은 기록</p>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={test} disabled={!url || testing}>
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} 연결 시험
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">휴대폰에서 보낸 문자가 서버에 왔는지, 왔다면 왜 저장이 안 됐는지 보여요. 여기 아무것도 없으면 휴대폰 앱이 실제로 보내지 못한 거예요.</p>
            {inboxLoading ? (
              <p className="text-xs text-muted-foreground">불러오는 중…</p>
            ) : inbox.length === 0 ? (
              <p className="text-xs text-muted-foreground rounded-lg border border-dashed p-3">아직 받은 요청이 없어요.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {inbox.map((r) => {
                  const m = isAppTest(r) ? APP_TEST : RESULT[r.result] ?? { label: r.result, tone: "bg-muted" };
                  return (
                    <li key={r.id} className="p-2.5 space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-medium", m.tone)}>{m.label}</span>
                        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{when(r.received_at)}</span>
                        {r.body_keys && r.body_keys !== "string" && <span className="ml-auto min-w-0 text-[10px] text-muted-foreground truncate">칸: {r.body_keys}</span>}
                      </div>
                      {r.raw_text && !isAppTest(r) && <p className="text-xs whitespace-pre-wrap break-all line-clamp-3">{r.raw_text}</p>}
                      {m.hint && r.result !== "saved" && <p className="text-[11px] text-muted-foreground">{m.hint}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">휴대폰을 잃어버렸거나 주소가 새어 나갔다면 새로 만들어 주세요.</p>
            <Button size="sm" variant="outline" onClick={() => regen.mutate()} disabled={regen.isPending}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" /> 새 주소
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 휴대폰이 지금도 문자를 보내고 있는지 한눈에 (판단은 lib/depositPhone) */
function PhoneStatus({ inbox, loading }: { inbox: InboxRow[]; loading: boolean }) {
  if (loading) return null;
  const st = phoneState(inbox);
  if (st.kind === "none") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
        <Smartphone className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
        <p><b>아직 휴대폰에서 받은 문자가 없어요.</b> 아래 1~3번대로 입출금 문자가 오는 휴대폰을 설정해 주세요.</p>
      </div>
    );
  }
  const last = st.last;
  if (st.kind === "tested") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-xs">
        <Smartphone className="h-4 w-4 mt-0.5 shrink-0 text-sky-600 dark:text-sky-300" />
        <p><b>앱 시험이 도착했어요</b> ({when(last.received_at)}). 주소는 맞아요. 이제 입금이나 출금 문자가 한 번 오면 「휴대폰 연결됨」으로 바뀌어요.</p>
      </div>
    );
  }
  if (st.kind === "quiet") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
        <Smartphone className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
        <p><b>{st.days}일째 휴대폰에서 문자가 안 왔어요</b> (마지막 {when(last.received_at)}). 전달 앱이 멈췄을 수 있어요. 앱을 한 번 열고 배터리를 「제한 없음」으로 두세요. 「SMS 자동전달」을 쓰고 있다면 무료 이용 시간이 끝난 거예요. 아래 2번의 앱으로 바꿔 주세요.</p>
      </div>
    );
  }
  if (st.kind === "empty") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs">
        <Smartphone className="h-4 w-4 mt-0.5 shrink-0 text-red-600 dark:text-red-300" />
        <p><b>휴대폰과 연결은 됐지만 문자 내용이 비어 와요</b> ({when(last.received_at)}). 전달 앱에서 보낼 내용(Json Payload Template)에 <code>%text%</code>가 그대로 있는지 확인해 주세요.</p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
      <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
      <p><b>휴대폰 연결됨</b> · 마지막으로 받은 때 {when(last.received_at)} ({RESULT[last.result]?.label ?? last.result})</p>
    </div>
  );
}
