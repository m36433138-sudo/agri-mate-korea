import { useMemo, useState } from "react";
import { ChevronRight, Lock, UserRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { PageHeader, SearchField, Segmented } from "@/components/page/PageParts";
import { Panel } from "@/components/dashboard/Panel";
import { Switch } from "@/components/ui/switch";
import { AutoList } from "@/components/guide/GuideSteps";
import { GROUP_LOOK } from "@/components/guide/guideIcons";
import { useUserRole } from "@/hooks/useUserRole";
import { useOpenParam } from "@/hooks/useOpenParam";
import { openGuide, savedOff, setSavedOff } from "@/lib/guideBus";
import { SAVED_LABEL, type SavedKind } from "@/lib/afterSave";
import { canDo, GUIDE_GROUPS, guideOf, MACHINE_FLOW, searchGuides, searchWords, WORK_GUIDES, type WorkGuide } from "@/lib/workGuide";
import { cn } from "@/lib/utils";

type View = "do" | "flow" | "words";
const VIEWS: { value: View; label: string }[] = [{ value: "do", label: "할 일" }, { value: "flow", label: "흐름" }, { value: "words", label: "어려운 말" }];

function TaskRow({ g, locked }: { g: WorkGuide; locked: boolean }) {
  const look = GROUP_LOOK[g.group];
  return (
    <button type="button" onClick={() => openGuide(g.id)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-foreground/[0.04]">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", look.tone, locked && "opacity-50")}><look.icon className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] font-semibold", locked && "text-muted-foreground")}>{g.title}</span>
        <span className="block text-[13px] text-muted-foreground">{g.hint}</span>
      </span>
      {locked ? <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="권한이 필요해요" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
    </button>
  );
}

/** 업무 길잡이: 하려는 일 고르기 · 기계 한 대가 지나가는 길 · 어려운 말 풀이 */
export default function WorkGuidePage() {
  const { hasPermission } = useUserRole();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.value === params.get("v"))?.value ?? "do";
  const [q, setQ] = useState("");
  const query = q.trim();
  useOpenParam("g", true, openGuide);

  const found = useMemo(() => (query ? searchGuides(query) : []), [query]);
  const words = useMemo(() => searchWords(query), [query]);
  const [showLocked, setShowLocked] = useState(false);
  const mine = WORK_GUIDES.filter((g) => canDo(g, hasPermission));
  const others = WORK_GUIDES.filter((g) => !mine.includes(g));
  const row = (g: WorkGuide) => <TaskRow key={g.id} g={g} locked={!canDo(g, hasPermission)} />;
  const wordList = (
    <dl className="divide-y px-3">
      {words.map((w) => (
        <div key={w.word} className="py-3 sm:flex sm:gap-4">
          <dt className="shrink-0 text-[15px] font-semibold sm:w-44">{w.word}</dt>
          <dd className="text-sm leading-relaxed text-muted-foreground">{w.mean}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="업무 길잡이" sub="하려는 일을 고르면 순서를 알려 주고 그 화면을 바로 열어요" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchField value={q} onChange={setQ} placeholder="예: 기계 팔았어요, 입금, 반납" />
        <Segmented label="보기" value={view} onChange={(v) => { setQ(""); setParams(v === "do" ? {} : { v }, { replace: true }); }} options={VIEWS} />
      </div>

      {query ? (
        <>
          <Panel title="할 일">{found.length ? found.slice(0, 8).map(row) : <p className="px-3 py-6 text-sm text-muted-foreground">맞는 일을 못 찾았어요. 다른 말로 적거나 위쪽 「도우미」에게 물어보세요.</p>}</Panel>
          {words.length > 0 && <Panel title="어려운 말">{wordList}</Panel>}
        </>
      ) : view === "do" ? (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
            {GUIDE_GROUPS.map((grp) => ({ ...grp, list: mine.filter((g) => g.group === grp.id) })).filter((grp) => grp.list.length).map((grp) => (
              <Panel key={grp.id} title={grp.label}>{grp.list.map(row)}</Panel>
            ))}
          </div>
          {others.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowLocked((v) => !v)} aria-expanded={showLocked} className="flex w-full items-center justify-center gap-1.5 py-3 text-sm text-muted-foreground hover:text-foreground">
                <Lock className="h-4 w-4" /> 권한이 있어야 하는 일 {others.length}개 {showLocked ? "접기" : "보기"}
              </button>
              {showLocked && <Panel title="권한이 있어야 하는 일" bodyClassName="grid px-2 pb-2 lg:grid-cols-2">{others.map(row)}</Panel>}
            </div>
          )}
        </>
      ) : view === "flow" ? (
        <Panel title="기계 한 대가 지나가는 길" bodyClassName="px-5 pb-5">
          <p className="mb-4 text-sm text-muted-foreground">사람은 한 번만 넣어요. 재고, 손님 기계, 장부는 전산이 이어서 맞춰요.</p>
          <ol className="grid gap-x-5 gap-y-0 lg:grid-cols-5">
            {MACHINE_FLOW.map((s, i) => (
              <li key={s.id} className="relative [word-break:keep-all] pb-6 pl-10 last:pb-0 lg:pb-0 lg:pl-0">
                {i < MACHINE_FLOW.length - 1 && <span aria-hidden className="absolute bottom-0 left-[13px] top-7 w-0.5 bg-border lg:bottom-auto lg:left-9 lg:right-[-1rem] lg:top-[13px] lg:h-0.5 lg:w-auto" />}
                <span className="absolute left-0 top-0 grid h-7 w-7 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground lg:relative">{i + 1}</span>
                <h3 className="text-base font-bold leading-7 lg:mt-2">{s.title}</h3>
                <p className="mt-1 flex gap-2 text-sm font-medium leading-relaxed"><UserRound className="mt-1 h-4 w-4 shrink-0 text-primary" aria-label="사람이 할 일" /><span>{s.you}</span></p>
                <div className="mt-2"><AutoList items={s.auto} /></div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {s.guides.map(guideOf).filter((g): g is WorkGuide => !!g).map((g) => (
                    <button key={g.id} type="button" onClick={() => openGuide(g.id)} className="rounded-full border px-3 py-1.5 text-left text-[13px] hover:bg-muted">{g.title}</button>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      ) : (
        <Panel title="어려운 말 풀이">{wordList}</Panel>
      )}

      {!query && view === "do" && <AfterSaveSetting />}
    </div>
  );
}

/** 저장 뒤 결과 창을 다시 켜거나 모두 끄기 (이 기기) */
function AfterSaveSetting() {
  const all = Object.keys(SAVED_LABEL) as SavedKind[];
  const [off, setOff] = useState(savedOff);
  const change = (on: boolean) => { const next = on ? [] : all; setSavedOff(next); setOff(next); };
  const some = off.length > 0 && off.length < all.length;
  return (
    <label className="flex items-center gap-3 rounded-3xl border border-border/70 bg-card px-5 py-4">
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">저장한 뒤 결과 보여 주기</span>
        <span className="block text-[13px] text-muted-foreground">
          {some ? `지금은 ${all.filter((k) => off.includes(k)).map((k) => SAVED_LABEL[k]).join(", ")}만 꺼 두었어요. 누르면 모두 켜져요.` : "저장하면 재고·손님·장부가 어떻게 바뀌었는지 알려 줘요. 이 기기에만 적용돼요."}
        </span>
      </span>
      <Switch checked={off.length === 0} onCheckedChange={change} aria-label="저장한 뒤 결과 보여 주기" />
    </label>
  );
}
