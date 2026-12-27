import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CatalogInfo } from "@/components/diagrams/CatalogTools";
import { useDiagramPartSearch, useDiagrams } from "@/hooks/useDiagrams";
import { searchDiagrams } from "@/lib/diagramSearch";

// 목록의 모든 행에서 조회하지 않고, 사용자가 연 품번만 기존 도면 검색으로 찾는다.
export default function InventoryDiagrams({ code, onClose }: { code: string; onClose: () => void }) {
  const { diagrams, isLoading } = useDiagrams();
  const { hits, pending, isError } = useDiagramPartSearch(code);
  const matches = searchDiagrams(diagrams, code, hits, { kind: "diagram", model: "전체" })
    .filter(({ partCodes }) => partCodes.length > 0);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto [overflow-wrap:anywhere]">
        <DialogHeader>
          <DialogTitle>도면 찾기</DialogTitle>
          <DialogDescription>「{code}」 검색 결과예요. 적용 모델과 판본을 확인하고 도면의 품번을 누르세요.</DialogDescription>
        </DialogHeader>
        {isLoading || pending ? <p role="status">도면을 찾고 있어요.</p> : isError ? (
          <p role="alert">도면 검색에 실패했어요. 잠시 후 다시 열어 주세요.</p>
        ) : !matches.length ? (
          <p role="status">표시할 부품 도면이 없어요.</p>
        ) : (
          <ul className="space-y-3">
            {matches.map(({ diagram, partCodes }) => (
              <li key={diagram.id} className="rounded-xl border p-3">
                <CatalogInfo book={diagram} />
                <p className="text-sm font-semibold">{diagram.model_name} · {diagram.title}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {partCodes.map(part => (
                    <Link key={part} onClick={onClose} className="rounded-lg bg-primary/10 px-3 py-2.5 font-mono text-sm font-semibold text-primary"
                      to={`/diagrams?${new URLSearchParams({ d: diagram.id, p: part })}`}>
                      {part}
                    </Link>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
