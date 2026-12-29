import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUserRole } from "@/hooks/useUserRole";
import { DocFormDialog } from "./DocFormDialog";
import { FileView } from "./DocParts";
import { useCompanyDoc, useDocsHome } from "./docsData";

/** 차에 붙은 서류(등록증·보험증권) 한 건의 사진. 누르면 크게 열린다 */
function VehicleDoc({ id, title }: { id: string; title: string }) {
  const { data, error } = useCompanyDoc(id);
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-semibold">{title}</p>
      {error ? <p className="text-sm text-destructive">서류를 열지 못했어요. 다시 열어 주세요.</p> : data ? <FileView files={data.files} /> : <div className="h-36 animate-pulse rounded-2xl bg-muted" />}
    </div>
  );
}

/** 자산관리 「차량」에서 차를 펼치면 나오는 서류. 파일과 볼 수 있는 사람은 문서함과 같다 */
export function VehicleDocs({ vehicle }: { vehicle: { id: string; name: string; plate_number: string | null } }) {
  const { isAdmin, hasPermission } = useUserRole();
  const sees = isAdmin || hasPermission("view_documents") || hasPermission("manage_documents");
  const { data: home, error } = useDocsHome(sees);
  const [adding, setAdding] = useState(false);
  if (!sees) return null;
  const rows = (home?.rows ?? []).filter((r) => r.vehicle_id === vehicle.id && !r.closed_on);
  return (
    <section aria-label="차량 서류" className="space-y-3 rounded-2xl border border-border/60 p-3" data-help-private>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold">등록증 · 보험 서류</p>
        {home?.can_manage && <Button size="sm" variant="outline" className="h-10 rounded-xl" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> 사진 넣기</Button>}
      </div>
      {error ? <p className="text-sm text-destructive">서류를 읽지 못했어요. 새로고침해 주세요.</p>
        : !home ? <div className="h-20 animate-pulse rounded-2xl bg-muted" />
          : rows.length === 0 ? <p className="text-sm text-muted-foreground">아직 올린 서류가 없어요</p>
            : rows.map((r) => <VehicleDoc key={r.id} id={r.id} title={r.title} />)}
      {adding && home && <DocFormDialog home={home} preset={{ kind: "car_reg", vehicle: vehicle.id, title: `자동차 등록증 ${vehicle.plate_number ?? vehicle.name}` }} onClose={() => setAdding(false)} onSaved={() => setAdding(false)} />}
    </section>
  );
}
