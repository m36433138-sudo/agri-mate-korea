import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertTriangle, CalendarCheck, ChevronDown, Check, CheckCircle2, MapPin, MoreHorizontal, Navigation, Pause, Pencil, Phone, Play, RotateCcw, Tractor, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OnsiteVisit, VisitInput, VisitStatus } from "@/lib/onsiteVisits";
import { navLinks } from "@/lib/onsiteRoute";
import { needsRepairRecord } from "@/lib/onsiteRepair";
import { formatPrice } from "@/lib/formatters";

export const STATUS_STYLE: Record<VisitStatus, { dot: string; pill: string; bar: string }> = {
  대기: { dot: "bg-slate-400", pill: "bg-slate-500/15 text-slate-700 dark:text-slate-300", bar: "#94a3b8" },
  진행중: { dot: "bg-blue-500", pill: "bg-blue-500/15 text-blue-700 dark:text-blue-300", bar: "#3b82f6" },
  보류: { dot: "bg-amber-500", pill: "bg-amber-500/15 text-amber-700 dark:text-amber-300", bar: "#d97706" },
  완료: { dot: "bg-emerald-500", pill: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", bar: "#16a34a" },
};

export const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 「오늘」, 「내일」, 「3일 지남」, 「11/25」 */
export function dayLabel(iso: string, today = kstToday()): { text: string; tone: "late" | "today" | "soon" | "later" } {
  const d = Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
  if (d < 0) return { text: `${-d}일 지남`, tone: "late" };
  if (d === 0) return { text: "오늘", tone: "today" };
  if (d === 1) return { text: "내일", tone: "soon" };
  const [, m, day] = iso.split("-");
  return { text: `${Number(m)}/${Number(day)}`, tone: "later" };
}

const TONE = {
  late: "bg-red-500/15 text-red-700 dark:text-red-300",
  today: "bg-primary/15 text-primary",
  soon: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  later: "bg-muted text-muted-foreground",
};

export function isUrgent(p: string | null) {
  return !!p && /급|빨리|오늘/.test(p);
}

type Props = {
  visit: OnsiteVisit;
  canManage: boolean;
  order?: { no: number; km: number };
  onEdit: (v: OnsiteVisit) => void;
  onPatch: (v: OnsiteVisit, change: Partial<VisitInput>) => void;
  /** 수리 기록 남기기 창 (완료를 누를 때도 연다) */
  onRepair?: (v: OnsiteVisit) => void;
};

export function VisitCard({ visit: v, canManage, order, onEdit, onPatch, onRepair }: Props) {
  const [open, setOpen] = useState(false);
  const st = STATUS_STYLE[v.status];
  const links = navLinks(v);
  const today = kstToday();
  const plannedToday = v.scheduled_on === today;
  const setStatus = (status: VisitStatus) => onPatch(v, { status, completed_on: status === "완료" ? today : null });
  // 완료하면 바로 수리 기록 창: 수리 이력이 있어야 원장 청구·부품 재고 차감이 된다
  const complete = () => {
    setStatus("완료");
    onRepair?.({ ...v, status: "완료", completed_on: today });
  };
  const needs = needsRepairRecord(v);

  return (
    <div className="bg-card rounded-2xl border border-border/70 min-w-0 flex flex-col [overflow-wrap:anywhere]" style={{ boxShadow: `inset 3px 0 0 ${st.bar}` }}>
      <div className="p-4 flex flex-1 flex-col gap-3">
        <div className="flex items-start gap-1.5">
         <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
          {order && <span className="h-6 min-w-6 px-1.5 rounded-full bg-foreground text-background text-xs font-bold flex items-center justify-center">{order.no}</span>}
          <span className={cn("inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full", st.pill)}>
            <span className={cn("w-1.5 h-1.5 rounded-full", st.dot)} />{v.status}
          </span>
          {v.category && v.status !== "완료" && <span className="text-xs font-medium px-2 py-1 rounded-full bg-muted text-muted-foreground">{v.category}</span>}
          {v.priority && (
            <span className={cn("text-xs font-semibold px-2 py-1 rounded-full", isUrgent(v.priority) ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-muted text-muted-foreground")}>{v.priority}</span>
          )}
          {v.scheduled_on && v.status !== "완료" && (() => { const l = dayLabel(v.scheduled_on, today); return <span className={cn("inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full", TONE[l.tone])}><CalendarCheck className="h-3.5 w-3.5" />{l.text}</span>; })()}
          {v.status === "완료" && v.completed_on && <span className="text-xs text-muted-foreground">{v.completed_on.slice(5).replace("-", "/")} 완료</span>}
         </div>
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="h-8 w-8 -mr-1 rounded-full flex items-center justify-center text-muted-foreground hover:bg-foreground/[0.06]" aria-label="더 보기">
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEdit(v)}><Pencil className="h-4 w-4 mr-2" />수정</DropdownMenuItem>
                <DropdownMenuSeparator />
                {v.status !== "보류" && <DropdownMenuItem onClick={() => setStatus("보류")}><Pause className="h-4 w-4 mr-2" />보류</DropdownMenuItem>}
                {v.status !== "대기" && <DropdownMenuItem onClick={() => setStatus("대기")}><RotateCcw className="h-4 w-4 mr-2" />대기로 되돌리기</DropdownMenuItem>}
                {v.scheduled_on && <DropdownMenuItem onClick={() => onPatch(v, { scheduled_on: null })}>일정 빼기</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-lg font-extrabold tracking-tight leading-tight">{v.customer_name}</p>
            {(v.branch || v.technician) && <p className="text-xs text-muted-foreground mt-0.5">{[v.branch, v.technician && `기사 ${v.technician}`].filter(Boolean).join(" · ")}</p>}
          </div>
          {v.phone && (
            <a href={`tel:${v.phone}`} className="min-h-11 max-w-[55%] rounded-xl px-3 flex items-center gap-1.5 text-primary bg-primary/10 hover:bg-primary/15 text-sm font-semibold tabular-nums" aria-label={`${v.customer_name}에게 전화`}>
              <Phone className="h-4 w-4 shrink-0" /><span>{v.phone}</span>
            </a>
          )}
        </div>

        {(v.machine || v.model) && (
          <div className="flex items-center gap-2 flex-wrap">
            <Tractor className="h-4 w-4 text-muted-foreground shrink-0" />
            {v.machine && <span className="rounded-full px-2.5 py-0.5 text-sm font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">{v.machine}</span>}
            {v.model && <span className="text-base font-semibold">{v.model}</span>}
          </div>
        )}

        {v.address && (
          <div className="flex items-start gap-2">
            <MapPin className={cn("h-4 w-4 shrink-0 mt-0.5", v.lat ? "text-primary" : "text-muted-foreground")} />
            <span className="text-sm leading-snug flex-1 min-w-0">{v.address}{order ? <span className="text-muted-foreground"> · {order.km < 1 ? "1km 안" : `약 ${Math.round(order.km)}km`}</span> : null}</span>
          </div>
        )}

        {v.detail && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
            className="flex w-full items-start justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-left text-sm leading-relaxed">
            <span className={cn("whitespace-pre-wrap", !open && "line-clamp-3")}>{v.detail}</span>
            <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-muted-foreground", open && "rotate-180")} />
          </button>
        )}

        <div className="mt-auto flex flex-col gap-2">
          {(v.address || (v.lat != null && v.lng != null)) && (
            <DropdownMenu>
              <div className={cn("flex", v.status === "완료" && "order-last")}>
                <Button asChild variant={v.status === "완료" ? "outline" : "default"} className="flex-1 rounded-l-xl rounded-r-none h-11 gap-1.5">
                  <a href={links.kakao} target="_blank" rel="noreferrer"><Navigation className="h-4 w-4" />길찾기 (카카오맵)</a>
                </Button>
                <DropdownMenuTrigger asChild>
                  <Button variant={v.status === "완료" ? "outline" : "default"} className={cn("h-11 w-11 px-0 rounded-r-xl rounded-l-none border-l", v.status !== "완료" && "border-primary-foreground/25")} aria-label="다른 지도 앱으로 길찾기">▾</Button>
                </DropdownMenuTrigger>
              </div>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><a href={links.kakao} target="_blank" rel="noreferrer">카카오맵</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={links.tmap}>티맵</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={links.naver} target="_blank" rel="noreferrer">네이버 지도</a></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {canManage && v.status !== "완료" && (
            <div className="grid grid-cols-3 gap-2">
              <Button variant={plannedToday ? "secondary" : "outline"} className={cn("h-11 rounded-xl px-1 gap-1 text-[13px]", plannedToday && "ring-1 ring-primary/40 text-primary")} aria-pressed={plannedToday}
                onClick={() => onPatch(v, { scheduled_on: plannedToday ? null : today })}>
                <CalendarCheck className="h-4 w-4 shrink-0" />{plannedToday ? "일정 빼기" : "오늘 가기"}
              </Button>
              <Button variant="outline" className="h-11 rounded-xl px-1 gap-1 text-[13px]" disabled={v.status === "진행중"} onClick={() => setStatus("진행중")}>
                <Play className="h-4 w-4 shrink-0" />{v.status === "진행중" ? "진행 중" : "시작"}
              </Button>
              <Button variant="outline" className="h-11 rounded-xl px-1 gap-1 text-[13px] text-emerald-700 dark:text-emerald-400 border-emerald-500/40" onClick={complete}>
                <Check className="h-4 w-4 shrink-0" />완료
              </Button>
            </div>
          )}

          {v.status === "완료" && (needs ? (
            <div className="flex items-center gap-2 rounded-2xl bg-amber-500/10 border border-amber-500/30 px-3 py-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="flex-1 min-w-0 text-xs leading-snug text-amber-800 dark:text-amber-300"><b>수리 기록 없음</b> · 청구·재고가 안 잡혀요</span>
              {canManage && onRepair && (
                <Button size="sm" className="h-10 rounded-xl gap-1 shrink-0" onClick={() => onRepair(v)}><Wrench className="h-3.5 w-3.5" />기록하기</Button>
              )}
            </div>
          ) : v.repair_id ? (
            <button type="button" disabled={!canManage || !onRepair} onClick={() => onRepair?.(v)}
              className="w-full flex items-center gap-2 rounded-2xl bg-emerald-500/10 px-3 py-2 text-left text-xs text-emerald-800 dark:text-emerald-300 disabled:cursor-default">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="flex-1 min-w-0">수리 이력에 올림{v.repair ? ` · ${v.repair.is_free_service ? "무상" : formatPrice(Number(v.repair.total_cost) || 0)}` : ""}</span>
            </button>
          ) : v.no_repair_reason ? (
            <button type="button" disabled={!canManage || !onRepair} onClick={() => onRepair?.(v)}
              className="w-full rounded-2xl bg-muted/60 px-3 py-2 text-left text-xs text-muted-foreground disabled:cursor-default">
              기록 필요 없음 · {v.no_repair_reason}
            </button>
          ) : null)}
        </div>
      </div>
    </div>
  );
}
