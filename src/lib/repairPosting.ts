/**
 * 수리 기표는 두 곳에 따로 한다: 천년경영(회계, repairs.accounting_posted)과 YDS(얀마 전산, repairs.yds_posted).
 * 누가 언제 했는지는 DB 트리거가 적는다 (mj_posted_by/at, yds_posted_by/at, migration 0092).
 * YDS는 얀마 기계만 올리므로 다른 회사 기계·타사기계 수리는 「해당없음」으로 보고 미기표로 세지 않는다
 * (그래도 눌러서 기표완료로 바꿀 수는 있다).
 */
import { isOtherMachine } from "@/lib/otherMachine";

export type PostingSystem = "mj" | "yds";
export const POSTING_LABEL: Record<PostingSystem, string> = { mj: "천년경영", yds: "YDS" };
export const POSTING_COLUMN: Record<PostingSystem, "accounting_posted" | "yds_posted"> = {
  mj: "accounting_posted",
  yds: "yds_posted",
};

export type PostingMachine = { manufacturer?: string | null; machine_type?: string | null } | null | undefined;

export type PostingRow = {
  accounting_posted?: boolean | null;
  mj_posted_by?: string | null;
  mj_posted_at?: string | null;
  yds_posted?: boolean | null;
  yds_posted_by?: string | null;
  yds_posted_at?: string | null;
  machines?: PostingMachine;
};

/** YDS에 올려야 하는 수리인가: 얀마 기계 (제조사를 안 적은 우리 기계도 얀마로 본다) */
export function ydsTarget(machine: PostingMachine): boolean {
  if (!machine) return true;
  if (isOtherMachine(machine.machine_type)) return false;
  const maker = (machine.manufacturer ?? "").replace(/\s/g, "").toUpperCase();
  return !maker || maker.includes("얀마") || maker.includes("YANMAR");
}

export type PostingState = {
  done: boolean;
  /** 해야 하는 기표인가 (YDS는 얀마 기계만) */
  needed: boolean;
  by: string | null;
  at: string | null;
};

export function postingState(r: PostingRow, sys: PostingSystem): PostingState {
  if (sys === "mj") {
    return { done: r.accounting_posted === true, needed: true, by: r.mj_posted_by ?? null, at: r.mj_posted_at ?? null };
  }
  return { done: r.yds_posted === true, needed: ydsTarget(r.machines), by: r.yds_posted_by ?? null, at: r.yds_posted_at ?? null };
}

/** 아직 해야 하는 기표 (해당없음은 빼고) */
export const isUnposted = (r: PostingRow, sys: PostingSystem) => {
  const s = postingState(r, sys);
  return s.needed && !s.done;
};

export type PostingFilter = "all" | "mj" | "yds" | "done";
export const POSTING_FILTERS: [PostingFilter, string][] = [
  ["all", "전체"],
  ["mj", "천년경영 미기표"],
  ["yds", "YDS 미기표"],
  ["done", "둘 다 완료"],
];

/** 주소의 ?accounting= 값 (옛 링크 unposted/posted도 읽는다) */
export function parsePostingFilter(v: string | null | undefined): PostingFilter {
  if (v === "mj" || v === "unposted") return "mj";
  if (v === "yds") return "yds";
  if (v === "done" || v === "posted") return "done";
  return "all";
}

export function matchesPostingFilter(r: PostingRow, f: PostingFilter): boolean {
  if (f === "mj") return isUnposted(r, "mj");
  if (f === "yds") return isUnposted(r, "yds");
  if (f === "done") return !isUnposted(r, "mj") && !isUnposted(r, "yds");
  return true;
}

export function unpostedCounts(rows: PostingRow[]): Record<PostingSystem, number> {
  let mj = 0;
  let yds = 0;
  for (const r of rows) {
    if (isUnposted(r, "mj")) mj++;
    if (isUnposted(r, "yds")) yds++;
  }
  return { mj, yds };
}

/** 기표한 날: 올해면 「12.14」, 다른 해면 「25.12.14」 (한국 시간) */
export function postedWhen(at: string | null | undefined, now = new Date()): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const kst = (x: Date) => new Date(x.getTime() + 9 * 3600_000);
  const k = kst(d);
  const mm = String(k.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(k.getUTCDate()).padStart(2, "0");
  return k.getUTCFullYear() === kst(now).getUTCFullYear() ? `${mm}.${dd}` : `${String(k.getUTCFullYear()).slice(2)}.${mm}.${dd}`;
}

/** 「직원나 · 12.14」 (이름이나 날을 모르면 아는 것만) */
export function postedByText(s: Pick<PostingState, "by" | "at">, now = new Date()): string {
  return [s.by, postedWhen(s.at, now)].filter(Boolean).join(" · ");
}
