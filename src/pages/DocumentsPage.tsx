import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MoreMenu } from "@/components/page/MoreMenu";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { DocDetailDialog } from "@/components/docs/DocDetailDialog";
import { DocFormDialog } from "@/components/docs/DocFormDialog";
import { DocsBox } from "@/components/docs/DocsBox";
import { SignedDocs } from "@/components/docs/SignedDocs";
import type { SignStart } from "@/components/docs/SignedDocDialog";
import { useDocsHome } from "@/components/docs/docsData";
import { usePayrollAccess } from "@/components/payroll/payrollData";
import { useOpenParam } from "@/hooks/useOpenParam";
import { useUserRole } from "@/hooks/useUserRole";
import { docState } from "@/lib/documents";
import { DOC_SECTIONS, validTab, withoutTabs } from "@/lib/sectionTabs";

const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

/** 문서함: 「서명 문서」는 직원 누구나, 「보관함」은 문서함 권한(급여 서류는 급여 명단)만 */
export default function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const { isAdmin, hasPermission, userId, isLoading } = useUserRole();
  const seesDocs = isAdmin || hasPermission("view_documents") || hasPermission("manage_documents");
  const { data: pay } = usePayrollAccess(userId, !seesDocs);
  const box = seesDocs || !!pay;
  const groups = box ? DOC_SECTIONS : withoutTabs(DOC_SECTIONS, ["box"]);
  const doc = box ? uuid(params.get("doc")) : null, sign = uuid(params.get("sign"));
  const tab = doc || (box && params.has("up")) ? "box" : validTab(groups, params.get("tab") ?? (box ? "box" : "sign"));
  const home = useDocsHome(box);
  const [form, setForm] = useState<{ kind?: string; employee?: string } | null>(null);
  const [start, setStart] = useState<SignStart | null>(null);
  const [choosing, setChoosing] = useState(false), [reviewing, setReviewing] = useState(false);
  const customer = uuid(params.get("customer")), machine = uuid(params.get("machine")), employee = uuid(params.get("employee"));
  // ?up=<종류>&employee= 서류 넣기, ?tab=sign&new=<문서>&customer=&machine=&employee= 문서 쓰기
  useOpenParam("up", !!home.data, (v) => { setForm({ kind: v === "1" ? undefined : v, employee: employee ?? undefined }); });
  useOpenParam("new", !isLoading && tab === "sign", (v) => (v === "1" ? setChoosing(true) : setStart({ template: v, customer, machine, employee })));
  const change = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: !v });
  const canAdd = home.data && (home.data.can_manage || home.data.pay);
  const urgent = (home.data?.rows ?? []).filter((r) => ["late", "soon"].includes(docState(r, home.data!.today).key)).length;
  if (isLoading) return <Skeleton className="h-72 rounded-3xl" />;
  return (
    <div className="space-y-4" data-help-private>
      <PageHeader title="문서함" sub={tab === "sign" ? "빈칸을 채우고 손님이 휴대폰에 바로 서명해요" : "계약서·보험증권·등록증을 찍어 넣으면 끝나기 전에 알려 드려요"} actions={<>
        {tab === "sign" ? <Button className="h-11 gap-1.5 rounded-xl" onClick={() => setChoosing(true)}><Plus className="h-4 w-4" />문서 쓰기</Button> : canAdd && <Button className="h-11 gap-1.5 rounded-xl" onClick={() => setForm({})}><Plus className="h-4 w-4" />서류 넣기</Button>}
        {tab === "sign" && isAdmin && <MoreMenu className="w-11" actions={[{ label: "문서 글과 확인 표시", onSelect: () => setReviewing(true) }]} />}
      </>} />
      {box && <SectionNav label="문서함 화면" groups={groups} value={tab} counts={{ box: urgent }} onChange={(v) => setParams({ tab: v }, { replace: true })} />}
      {tab === "sign" ? <SignedDocs admin={isAdmin} open={sign} onOpen={(id) => change("sign", id)} start={start} onStart={setStart} choosing={choosing} onChoosing={setChoosing} customer={customer} machine={machine} reviewing={reviewing} onReviewing={setReviewing} />
        : <DocsBox data={home.data} error={home.error as Error | null} onOpen={(id) => change("doc", id)} onNew={(kind) => setForm({ kind })} />}
      {form && home.data && <DocFormDialog home={home.data} preset={form} onClose={() => setForm(null)} onSaved={(id) => { setForm(null); change("doc", id); }} />}
      {doc && (home.data || home.error) && !form && <DocDetailDialog key={doc} id={doc} home={home.data ?? null} onClose={() => change("doc", null)} onOpen={(id) => change("doc", id)} />}
    </div>
  );
}
