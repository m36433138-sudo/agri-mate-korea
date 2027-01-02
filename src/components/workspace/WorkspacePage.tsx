import { useSearchParams } from "react-router-dom";
import { useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Plus, Calendar, X } from "lucide-react";
import { MyAssignedWork, useMyAssignedWork } from "./MyAssignedWork";
import { format } from "date-fns";
import { ko } from "date-fns/locale";

import { WorkspaceCalendar } from "./WorkspaceCalendar";
import { TaskBoard } from "./TaskBoard";
import { DocumentList } from "./DocumentList";
import { FinanceDashboard } from "./FinanceDashboard";
import { TaskModal } from "./modals/TaskModal";
import { DocumentModal } from "./modals/DocumentModal";
import { FinanceModal } from "./modals/FinanceModal";

import { useTasks } from "@/hooks/useTasks";
import { useDocuments } from "@/hooks/useDocuments";
import { useFinance } from "@/hooks/useFinance";

import type { Task, Document, FinanceRecord, CalendarEvent, WorkspaceFilters } from "@/types/workspace";
import { CATEGORY_DOT_COLORS, CATEGORY_LABELS } from "@/types/workspace";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { WORK_SECTIONS, validTab } from "@/lib/sectionTabs";
import { addDaysKst, todayKst } from "@/lib/kstDate";

type ModalState =
  | { type: "task"; data?: Task }
  | { type: "document"; data?: Document }
  | { type: "finance"; data?: FinanceRecord; defaultDocumentId?: string }
  | null;

export default function WorkspacePage() {
  const { tasks } = useTasks();
  const { documents } = useDocuments();
  const { finance } = useFinance();

  const [modal, setModal] = useState<ModalState>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showCalendar, setShowCalendar] = useState(true);
  const [params, setParams] = useSearchParams();
  const tab = validTab(WORK_SECTIONS, params.get("tab"));
  const setTab = (t: string) => setParams((p) => { const n = new URLSearchParams(p); if (t === WORK_SECTIONS[0].tabs[0].value) n.delete("tab"); else n.set("tab", t); return n; }, { replace: true });

  // 공통 필터
  const [filters, setFilters] = useState<WorkspaceFilters>({
    myOnly: true,
    category: "",
    dateFrom: "",
    dateTo: "",
    customerSearch: "",
  });

  const setFilter = (key: keyof WorkspaceFilters, value: string | boolean) =>
    setFilters((f) => ({ ...f, [key]: value }));

  // ── 알림 배지 계산 ──────────────────────────────────────────
  const today = todayKst();
  const d3str = addDaysKst(3);

  const urgentCount = useMemo(() => {
    let count = 0;
    tasks.forEach((t) => {
      if (t.status !== "done" && t.due_date && t.due_date <= today) count++;
    });
    finance.forEach((f) => {
      if (!f.is_paid && f.due_date && f.due_date < today) count++;
    });
    documents.forEach((d) => {
      if (d.doc_type === "quotation" && d.valid_until && d.valid_until >= today && d.valid_until <= d3str)
        count++;
    });
    return count;
  }, [tasks, finance, documents, today, d3str]);

  // ── 캘린더 이벤트 ───────────────────────────────────────────
  const calendarEvents = useMemo<CalendarEvent[]>(() => {
    const events: CalendarEvent[] = [];

    tasks.forEach((t) => {
      if (!t.due_date) return;
      events.push({
        id: t.id,
        title: t.title,
        date: t.due_date,
        type: "task",
        color: CATEGORY_DOT_COLORS[t.category] ?? "#94A3B8",
      });
    });

    documents.forEach((d) => {
      if (!d.valid_until) return;
      events.push({
        id: d.id,
        title: `[견적만료] ${d.title}`,
        date: d.valid_until,
        type: "document",
        color: "#EA580C",
      });
    });

    finance.forEach((f) => {
      if (!f.due_date || f.is_paid) return;
      events.push({
        id: f.id,
        title: `[미수금] ${Number(f.amount).toLocaleString("ko-KR")}원`,
        date: f.due_date,
        type: "finance",
        color: "#DC2626",
      });
    });

    return events;
  }, [tasks, documents, finance]);

  // 선택 날짜의 이벤트
  const selectedDateEvents = useMemo(() => {
    if (!selectedDate) return [];
    const key = format(selectedDate, "yyyy-MM-dd");
    return calendarEvents.filter((e) => e.date === key);
  }, [selectedDate, calendarEvents]);

  const todayStr = format(new Date(), "yyyy년 MM월 dd일 (E)", { locale: ko });
  const incompleteTasks = tasks.filter((t) => t.status !== "done").length;
  const { data: assigned = [] } = useMyAssignedWork();
  const assignedCount = assigned.length;
  const overdueFinance = finance.filter((f) => !f.is_paid && f.due_date && f.due_date < today).length;

  return (
    <div className="space-y-4">
      <PageHeader title="내 업무" sub={<>{todayStr}{incompleteTasks > 0 && <> · 남은 할 일 {incompleteTasks}건</>}{urgentCount > 0 && <> · <span className="font-semibold text-destructive">급한 일 {urgentCount}건</span></>}</>} />
      <SectionNav label="내 업무 화면" groups={WORK_SECTIONS} value={tab} onChange={setTab} counts={{ assigned: assignedCount, tasks: incompleteTasks, finance: overdueFinance }} />

      {/* 할 일·기록 거르기 (내 담당은 이미 내 것만이라 필요 없다) */}
      {tab !== "assigned" && <div className="flex flex-wrap items-center gap-2 p-3 bg-card rounded-2xl border">
        <button
          onClick={() => setFilter("myOnly", !filters.myOnly)}
          className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-colors ${
            filters.myOnly
              ? "bg-primary text-primary-foreground border-primary"
              : "border-border hover:bg-muted"
          }`}
        >
          {filters.myOnly ? "내 것만" : "전체"}
        </button>

        <Select
          value={filters.category || "_all"}
          onValueChange={(v) => setFilter("category", v === "_all" ? "" : v)}
        >
          <SelectTrigger className="h-7 text-xs w-28">
            <SelectValue placeholder="카테고리" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_all">전체 카테고리</SelectItem>
            {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
              <SelectItem key={v} value={v}>{l}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          className="h-7 text-xs w-36"
          placeholder="고객명 검색"
          value={filters.customerSearch}
          onChange={(e) => setFilter("customerSearch", e.target.value)}
        />

        <input
          type="date"
          className="h-7 text-xs px-2 border rounded-md bg-background w-36"
          value={filters.dateFrom}
          onChange={(e) => setFilter("dateFrom", e.target.value)}
          placeholder="시작일"
        />
        <span className="text-xs text-muted-foreground">~</span>
        <input
          type="date"
          className="h-7 text-xs px-2 border rounded-md bg-background w-36"
          value={filters.dateTo}
          onChange={(e) => setFilter("dateTo", e.target.value)}
          placeholder="종료일"
        />

        {(filters.category || filters.customerSearch || filters.dateFrom || filters.dateTo) && (
          <button
            onClick={() => setFilters((f) => ({ ...f, category: "", customerSearch: "", dateFrom: "", dateTo: "" }))}
            className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5"
          >
            <X className="h-3 w-3" /> 초기화
          </button>
        )}

        {/* 모바일에서 캘린더 토글 */}
        <button
          onClick={() => setShowCalendar(!showCalendar)}
          className="ml-auto text-xs flex items-center gap-1 text-muted-foreground hover:text-foreground md:hidden"
        >
          <Calendar className="h-3.5 w-3.5" />
          {showCalendar ? "캘린더 숨기기" : "캘린더 보기"}
        </button>
      </div>}

      {/* 메인 레이아웃 */}
      <div className="flex flex-col md:flex-row gap-4">

        {/* 좌측: 캘린더 */}
        <div className={`order-last md:order-none md:w-[300px] md:shrink-0 space-y-3 ${showCalendar ? "" : "hidden md:block"}`}>
          <WorkspaceCalendar
            events={calendarEvents}
            onDateClick={setSelectedDate}
            selectedDate={selectedDate}
          />

          {/* 선택 날짜 이벤트 패널 */}
          {selectedDate && selectedDateEvents.length > 0 && (
            <div className="border rounded-xl p-3 space-y-2 bg-card">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  {format(selectedDate, "MM/dd (E)", { locale: ko })} 일정
                </span>
                <button
                  onClick={() => setSelectedDate(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {selectedDateEvents.map((e) => (
                <div key={e.id} className="flex items-center gap-2 text-xs">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: e.color }}
                  />
                  <span className="truncate">{e.title}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 우측: 탭 */}
        <div className="flex-1 min-w-0">
          <Tabs value={tab}>
            <TabsContent value="assigned" className="mt-0">
              <MyAssignedWork />
            </TabsContent>

            <TabsContent value="tasks" className="mt-0">
              <TaskBoard
                filters={filters}
                onAdd={() => setModal({ type: "task" })}
                onEdit={(task) => setModal({ type: "task", data: task })}
              />
            </TabsContent>

            <TabsContent value="documents" className="mt-0">
              <DocumentList
                filters={filters}
                onAdd={() => setModal({ type: "document" })}
                onEdit={(doc) => setModal({ type: "document", data: doc })}
                onCreateFinance={(docId) => setModal({ type: "finance", defaultDocumentId: docId })}
              />
            </TabsContent>

            <TabsContent value="finance" className="mt-0">
              <FinanceDashboard
                filters={filters}
                onAdd={() => setModal({ type: "finance" })}
                onEdit={(record) => setModal({ type: "finance", data: record })}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* FAB */}
      <FabButton
        onTask={() => setModal({ type: "task" })}
        onDocument={() => setModal({ type: "document" })}
        onFinance={() => setModal({ type: "finance" })}
      />

      {/* 모달 */}
      <TaskModal
        open={modal?.type === "task"}
        onClose={() => setModal(null)}
        initialData={modal?.type === "task" ? modal.data : undefined}
      />
      <DocumentModal
        open={modal?.type === "document"}
        onClose={() => setModal(null)}
        initialData={modal?.type === "document" ? modal.data : undefined}
        onCreateFinance={(docId) => {
          setModal(null);
          setTimeout(() => setModal({ type: "finance", defaultDocumentId: docId }), 100);
        }}
      />
      <FinanceModal
        open={modal?.type === "finance"}
        onClose={() => setModal(null)}
        initialData={modal?.type === "finance" ? modal.data : undefined}
        defaultDocumentId={modal?.type === "finance" ? modal.defaultDocumentId : undefined}
      />
    </div>
  );
}

// ── FAB ──────────────────────────────────────────────────────
function FabButton({
  onTask, onDocument, onFinance,
}: {
  onTask: () => void;
  onDocument: () => void;
  onFinance: () => void;
}) {
  const [open, setOpen] = useState(false);

  const items = [
    { icon: "✅", label: "할 일 추가",  action: onTask },
    { icon: "📄", label: "문서 작성",   action: onDocument },
    { icon: "💰", label: "미수금 등록", action: onFinance },
  ];

  // 화면 틀에 transform 이 있어 그 안의 fixed 는 아래 메뉴 줄 뒤로 숨는다. body 에 그리고 휴대폰에서는 메뉴 줄 위로 올린다
  return createPortal(
    <div className="fixed bottom-[calc(4.5rem+var(--sab))] right-4 md:bottom-6 md:right-6 z-40 flex flex-col items-end gap-2">
      {open && (
        <>
          {/* 배경 오버레이 */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div className="relative z-50 flex flex-col gap-2">
            {items.map(({ icon, label, action }) => (
              <button
                key={label}
                onClick={() => { setOpen(false); action(); }}
                className="flex items-center gap-2 bg-card border shadow-md rounded-full px-4 py-2 text-sm font-medium hover:bg-muted transition-colors"
              >
                <span>{icon}</span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <Button
        size="icon"
        aria-label={open ? "더하기 닫기" : "할 일·문서·미수금 더하기"}
        className="h-12 w-12 rounded-xl shadow-lg"
        onClick={() => setOpen(!open)}
      >
        <Plus className={`h-5 w-5 transition-transform duration-200 ${open ? "rotate-45" : ""}`} />
      </Button>
    </div>,
    document.body,
  );
}
