import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Segmented } from "@/components/page/PageParts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  aiSettingsProblems, featureDailyForSave, featureLabel, featurePlans, formatKrw, kstDay, personDailyFeatures, summarizeAiUsage,
  type AiSettings, type AiUsageRow, type UsageGroup,
} from "@/lib/aiUsage";
import { AI_LEVELS, modelName, type AiLevel } from "@/lib/aiModels";

const db = supabase as any;
type Range = "today" | "7" | "30";
const RANGE_DAYS: Record<Range, number> = { today: 0, "7": 6, "30": 29 };

async function loadUsage(from: string): Promise<AiUsageRow[]> {
  const out: AiUsageRow[] = [];
  for (let page = 0; page < 20; page++) {
    const { data, error } = await db.from("ai_usage").select("*").gte("day", from)
      .order("created_at", { ascending: false }).range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const STATUS: Record<AiUsageRow["status"], { label: string; cls: string }> = {
  ok: { label: "완료", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  running: { label: "진행 중", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  error: { label: "실패", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  refused: { label: "한도로 막힘", cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300" },
};

function GroupTable({ title, rows, first }: { title: string; rows: UsageGroup[]; first: string }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="px-0 sm:px-6">
        {rows.length === 0 ? <p className="px-4 sm:px-0 text-sm text-muted-foreground">기록이 없어요.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>{first}</TableHead><TableHead className="text-right">사용</TableHead><TableHead className="text-right">막힘</TableHead><TableHead className="text-right">금액</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((g) => (
                  <TableRow key={g.key}>
                    <TableCell className="font-medium">{g.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{g.calls}{g.errors ? <span className="text-xs text-muted-foreground"> (실패 {g.errors})</span> : null}</TableCell>
                    <TableCell className="text-right tabular-nums">{g.refused || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatKrw(g.costKrw)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const LEVEL_TONE: Record<AiLevel, string> = {
  top: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  best: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  careful: "bg-primary/15 text-primary",
  basic: "bg-muted text-muted-foreground",
};

/** 기능마다 어떤 AI를 쓰는지, 왜 그런지, 한 번에 얼마쯤 드는지 */
function PlanCard({ rows, rate }: { rows: AiUsageRow[]; rate: number }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">기능마다 쓰는 AI</CardTitle>
        <p className="text-sm text-muted-foreground">서류 읽기와 물어보기는 최고 AI로, 사진으로 부품 찾기와 「더 꼼꼼히」는 특급 AI로 해요. 금액은 위에서 고른 기간의 한 번 평균이에요.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {featurePlans(rows, rate).map((g) => (
          <section key={g.level} className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <span className={`rounded-full px-2 py-0.5 text-xs ${LEVEL_TONE[g.level]}`}>{AI_LEVELS[g.level].label}</span>
              <span className="font-normal text-muted-foreground">{modelName(AI_LEVELS[g.level].model)}</span>
            </h3>
            <ul className="divide-y">
              {g.items.map((f) => (
                <li key={f.key} className="py-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{f.label}</span>
                    <span className="tabular-nums shrink-0">{f.avgKrw == null ? <span className="text-muted-foreground">기록 없음</span> : `한 번 ${formatKrw(f.avgKrw)}`}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{f.why}{f.recheck ? ` (${modelName(AI_LEVELS[f.recheck].model)})` : ""}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

export default function AiUsage() {
  const qc = useQueryClient();
  const [range, setRange] = useState<Range>("today");
  const today = kstDay(new Date());
  const from = kstDay(new Date(), RANGE_DAYS[range]);

  const settingsQ = useQuery({
    queryKey: ["ai-settings"],
    queryFn: async () => {
      const { data, error } = await db.from("ai_settings").select("*").maybeSingle();
      if (error) throw error;
      return data as AiSettings | null;
    },
  });
  const usageQ = useQuery({ queryKey: ["ai-usage", from], queryFn: () => loadUsage(from) });
  const todayQ = useQuery({ queryKey: ["ai-usage", today], queryFn: () => loadUsage(today), enabled: range !== "today" });

  const [form, setForm] = useState({ enabled: true, per_user_daily: "", daily_budget_krw: "", usd_krw: "", feature_daily: {} as Record<string, string> });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const s = settingsQ.data;
    if (s) setForm({ enabled: s.enabled, per_user_daily: String(s.per_user_daily), daily_budget_krw: String(s.daily_budget_krw), usd_krw: String(Number(s.usd_krw)),
      feature_daily: Object.fromEntries(personDailyFeatures().map(({ key }) => [key, s.feature_daily?.[key] == null ? "" : String(s.feature_daily[key])])) });
  }, [settingsQ.data]);

  const rate = Number(settingsQ.data?.usd_krw ?? 1450);
  const sum = useMemo(() => summarizeAiUsage(usageQ.data ?? [], rate), [usageQ.data, rate]);
  const todayRows = range === "today" ? usageQ.data : todayQ.data;
  const todaySum = useMemo(() => summarizeAiUsage(todayRows ?? [], rate), [todayRows, rate]);
  const budget = settingsQ.data?.daily_budget_krw ?? 0;
  const pct = budget > 0 ? Math.min(100, (todaySum.total.costKrw / budget) * 100) : 100;
  const problems = aiSettingsProblems(form);

  const save = async () => {
    if (problems.length) { toast.error(problems[0]); return; }
    setSaving(true);
    const { error } = await db.from("ai_settings").update({
      enabled: form.enabled,
      per_user_daily: Number(form.per_user_daily.replace(/,/g, "")),
      daily_budget_krw: Number(form.daily_budget_krw.replace(/,/g, "")),
      usd_krw: Number(form.usd_krw.replace(/,/g, "")),
      feature_daily: featureDailyForSave(settingsQ.data?.feature_daily, form.feature_daily),
    }).eq("id", true);
    setSaving(false);
    if (error) { toast.error("저장하지 못했어요", { description: error.message }); return; }
    toast.success("AI 한도를 저장했어요");
    qc.invalidateQueries({ queryKey: ["ai-settings"] });
  };

  return (
    <div className="space-y-4 pb-8">
      <PageHeader title="AI 사용량" sub="물어보기·영수증 읽기·사진 부품 찾기 같은 AI 기능의 하루 한도와 쓴 만큼을 봐요." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4" />오늘</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tabular-nums">{formatKrw(todaySum.total.costKrw)}</span>
              <span className="text-sm text-muted-foreground">하루 한도 {formatKrw(budget)}</span>
            </div>
            <Progress value={pct} className="h-2" />
            <p className="text-sm text-muted-foreground">
              {todaySum.total.calls}번 사용{todaySum.total.refused ? ` · 한도로 ${todaySum.total.refused}번 막힘` : ""}{todaySum.total.errors ? ` · 실패 ${todaySum.total.errors}번` : ""}
              {settingsQ.data && !settingsQ.data.enabled ? " · 지금 AI 기능이 꺼져 있어요" : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">하루 한도</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="ai-enabled">AI 기능 켜기</Label>
              <Switch id="ai-enabled" checked={form.enabled} onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1">
                <Label htmlFor="ai-per">한 사람 하루 (번)</Label>
                <Input id="ai-per" inputMode="numeric" value={form.per_user_daily} onChange={(e) => setForm((f) => ({ ...f, per_user_daily: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-budget">회사 전체 하루 (원)</Label>
                <Input id="ai-budget" inputMode="numeric" value={form.daily_budget_krw} onChange={(e) => setForm((f) => ({ ...f, daily_budget_krw: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ai-rate">환율 (1달러 = 원)</Label>
                <Input id="ai-rate" inputMode="decimal" value={form.usd_krw} onChange={(e) => setForm((f) => ({ ...f, usd_krw: e.target.value }))} />
              </div>
              {personDailyFeatures().map((f) => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`ai-${f.key}`}>{f.label} · 한 사람 하루 (번)</Label>
                  <Input id={`ai-${f.key}`} inputMode="numeric" placeholder="비우면 따로 안 막음" value={form.feature_daily[f.key] ?? ""}
                    onChange={(e) => setForm((x) => ({ ...x, feature_daily: { ...x.feature_daily, [f.key]: e.target.value } }))} />
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              관리자는 「한 사람 하루」 한도에서만 빠져요. 「사진으로 부품 찾기」 횟수(사진 1장이 1번)와 회사 전체 금액은 관리자도 같이 지켜요. 금액은 AI 요금(달러)을 환율로 바꾼 대략 값이에요. 한도는 한국 시간 자정에 다시 채워져요.
            </p>
            <Button onClick={save} disabled={saving || !settingsQ.data} aria-disabled={problems.length > 0} className={problems.length ? "opacity-60" : ""}>
              {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}저장
            </Button>
          </CardContent>
        </Card>
      </div>

      <Segmented<Range> label="기간" value={range} onChange={setRange} options={[{ value: "today", label: "오늘" }, { value: "7", label: "7일" }, { value: "30", label: "30일" }]} />

      {usageQ.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />불러오는 중…</div>
      ) : usageQ.error ? (
        <p className="text-sm text-destructive">사용 기록을 불러오지 못했어요.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {range === "today" ? "오늘" : `최근 ${RANGE_DAYS[range] + 1}일`}: {sum.total.calls}번 · {formatKrw(sum.total.costKrw)} · 토큰 {sum.total.tokens.toLocaleString("ko-KR")}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <GroupTable title="사람별" rows={sum.people} first="사람" />
            <GroupTable title="기능별" rows={sum.features} first="기능" />
          </div>
          <PlanCard rows={usageQ.data ?? []} rate={rate} />
          {range !== "today" && <GroupTable title="날짜별" rows={sum.days} first="날짜" />}

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">최근 기록</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {(usageQ.data ?? []).slice(0, 50).map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b last:border-0 pb-2 text-sm">
                  <span className="tabular-nums text-muted-foreground">{new Date(r.created_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="font-medium">{r.user_name || "이름 없음"}</span>
                  <span>{featureLabel(r.feature)}</span>
                  {r.model && <span className="text-xs text-muted-foreground">{modelName(r.model)}</span>}
                  <Badge variant="outline" className={`border-0 ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</Badge>
                  <span className="ml-auto tabular-nums">{formatKrw(Number(r.cost_usd || 0) * rate)}</span>
                  {r.error && <span className="basis-full text-xs text-muted-foreground break-words">{r.error}</span>}
                </div>
              ))}
              {(usageQ.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">기록이 없어요.</p>}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
