/** AI 사용량 화면 계산 (관리자 「AI 사용량」) */
import { AI_FEATURES, AI_LEVELS, type AiFeature, type AiLevel } from "@/lib/aiModels";

export const featureLabel = (f: string) => AI_FEATURES[f]?.label ?? f;

export type AiUsageRow = {
  id: string;
  created_at: string;
  day: string;
  user_id: string | null;
  user_name: string | null;
  feature: string;
  status: "running" | "ok" | "error" | "refused";
  /** 쓴 AI. 한 번에 둘을 쓰면 「+」로 이어진다 */
  model?: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number | string;
  error: string | null;
};

export type AiSettings = {
  enabled: boolean;
  per_user_daily: number;
  daily_budget_krw: number;
  usd_krw: number | string;
  /** 기능마다 따로 건 한 사람 하루 횟수 { "find-part-by-photo": 3 } */
  feature_daily?: Record<string, number> | null;
  updated_at?: string;
};

export type UsageGroup = { key: string; label: string; calls: number; refused: number; errors: number; costKrw: number; tokens: number };

/** 원 표시: 10원 미만은 소수 한 자리 */
export function formatKrw(v: number): string {
  if (!Number.isFinite(v) || v === 0) return "0원";
  if (Math.abs(v) < 10) return `${v.toFixed(1)}원`;
  return `${Math.round(v).toLocaleString("ko-KR")}원`;
}

const emptyGroup = (key: string, label: string): UsageGroup => ({ key, label, calls: 0, refused: 0, errors: 0, costKrw: 0, tokens: 0 });

function add(g: UsageGroup, r: AiUsageRow, rate: number) {
  if (r.status === "refused") g.refused += 1;
  else g.calls += 1; // 한도에 세는 것: 진행 중·성공·실패 (실패는 따로도 센다)
  if (r.status === "error") g.errors += 1;
  g.costKrw += Number(r.cost_usd || 0) * rate;
  g.tokens += (r.input_tokens || 0) + (r.output_tokens || 0) + (r.cache_read_tokens || 0) + (r.cache_write_tokens || 0);
}

/** 기록을 사람별·기능별·날짜별로 묶는다 (많이 쓴 순, 날짜는 최근 순) */
export function summarizeAiUsage(rows: AiUsageRow[], usdKrw: number) {
  const rate = Number(usdKrw) || 0;
  const total = emptyGroup("all", "전체");
  const people = new Map<string, UsageGroup>();
  const features = new Map<string, UsageGroup>();
  const days = new Map<string, UsageGroup>();
  for (const r of rows) {
    add(total, r, rate);
    const pk = r.user_id ?? "-";
    if (!people.has(pk)) people.set(pk, emptyGroup(pk, r.user_name || "이름 없음"));
    add(people.get(pk)!, r, rate);
    if (!features.has(r.feature)) features.set(r.feature, emptyGroup(r.feature, featureLabel(r.feature)));
    add(features.get(r.feature)!, r, rate);
    if (!days.has(r.day)) days.set(r.day, emptyGroup(r.day, r.day));
    add(days.get(r.day)!, r, rate);
  }
  const byUse = (a: UsageGroup, b: UsageGroup) => b.costKrw - a.costKrw || b.calls - a.calls;
  return {
    total,
    people: [...people.values()].sort(byUse),
    features: [...features.values()].sort(byUse),
    days: [...days.values()].sort((a, b) => b.key.localeCompare(a.key)),
  };
}

export type FeaturePlan = AiFeature & { key: string; /** 한 번에 든 평균 원 (지금 정한 AI로 쓴 기록만, 없으면 null) */ avgKrw: number | null; calls: number };

/** 「기능마다 쓰는 AI」: 좋은 AI부터 묶고, 지금 정해 둔 AI로 성공한 기록의 한 번 평균 금액을 붙인다 */
export function featurePlans(rows: AiUsageRow[], usdKrw: number): { level: AiLevel; items: FeaturePlan[] }[] {
  const rate = Number(usdKrw) || 0;
  const sum = new Map<string, { n: number; usd: number }>();
  for (const r of rows) {
    const f = AI_FEATURES[r.feature];
    if (!f || r.status !== "ok" || !(r.model ?? "").split("+").includes(AI_LEVELS[f.level].model)) continue;
    const s = sum.get(r.feature) ?? { n: 0, usd: 0 };
    s.n += 1; s.usd += Number(r.cost_usd || 0);
    sum.set(r.feature, s);
  }
  return (["top", "best", "careful", "basic"] as const).map((level) => ({
    level,
    items: Object.entries(AI_FEATURES).filter(([, f]) => f.level === level && !f.unused).map(([key, f]) => {
      const s = sum.get(key);
      return { ...f, key, calls: s?.n ?? 0, avgKrw: s ? (s.usd / s.n) * rate : null };
    }),
  })).filter((g) => g.items.length);
}

/** 한국 날짜(YYYY-MM-DD) — 오늘에서 n일 전 */
export function kstDay(now: Date, daysAgo = 0): string {
  const t = new Date(now.getTime() + 9 * 3600_000 - daysAgo * 86_400_000);
  return t.toISOString().slice(0, 10);
}

/** 한 사람 하루 횟수를 따로 거는 기능 */
export const personDailyFeatures = () => Object.entries(AI_FEATURES).filter(([, f]) => f.personDaily).map(([key, f]) => ({ key, label: f.label }));

/** 화면에 적은 횟수 → 저장할 값. 비운 칸은 따로 막지 않는다 (화면에 없는 기능 값은 그대로 둔다) */
export function featureDailyForSave(prev: Record<string, number> | null | undefined, typed: Record<string, string>): Record<string, number> {
  const out = { ...(prev ?? {}) };
  for (const [k, v] of Object.entries(typed)) {
    if (v.trim() === "") delete out[k];
    else out[k] = Number(v.replace(/,/g, ""));
  }
  return out;
}

/** 설정 입력 확인: 문제 문구 목록 (없으면 저장 가능) */
export function aiSettingsProblems(s: { per_user_daily: string; daily_budget_krw: string; usd_krw: string; feature_daily?: Record<string, string> }): string[] {
  const out: string[] = [];
  const n = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(/,/g, "")));
  const per = n(s.per_user_daily), budget = n(s.daily_budget_krw), rate = n(s.usd_krw);
  if (!Number.isInteger(per) || per < 0) out.push("한 사람 하루 횟수는 0 이상 정수로 적어 주세요");
  if (!Number.isInteger(budget) || budget < 0) out.push("회사 하루 금액은 0 이상 원 단위로 적어 주세요");
  for (const [k, v] of Object.entries(s.feature_daily ?? {})) {
    const c = n(v);
    if (v.trim() !== "" && (!Number.isInteger(c) || c < 0 || c > 999)) out.push(`「${featureLabel(k)}」 하루 횟수는 0~999로 적어 주세요 (비우면 따로 막지 않아요)`);
  }
  if (!Number.isFinite(rate) || rate <= 0) out.push("환율은 0보다 큰 숫자로 적어 주세요");
  return out;
}
