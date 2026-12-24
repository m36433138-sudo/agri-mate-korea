import type { Diagram } from "@/hooks/useDiagrams";
import { codeOf, noOf, partOnSheet, type Model3d, type Part3d, type Side } from "@/lib/model3d";
import { spotNo } from "@/lib/sheetTap";
import { BookSheet } from "./BookSheet";

/** 자세한 모형 옆의 도면: 도면에서 번호를 누르면 3D에서도 고르고, 모형에 없는 번호는 도면 화면으로 간다 */
export function ModelSheet({ model, fig, sheets, loading, group, side, part, onPart, onOpen }: {
  model: Model3d;
  fig: string;
  sheets: Diagram[];
  loading: boolean;
  group: string;
  side: Side;
  part: Part3d | null;
  onPart: (part: Part3d) => void;
  onOpen: (diagramId: string, code?: string) => void;
}) {
  return (
    <BookSheet label={`Fig.${fig}`} sheets={sheets} loading={loading} missing={`등록된 도면에서 ${model.model} Fig.${fig}을 찾지 못했어요`}
      code={part && part.group === group ? codeOf(part, side) : null} no={part ? noOf(part, side) : null} onOpen={onOpen}
      onSpot={(h) => {
        const p = partOnSheet(model, fig, side, group, { part_code: h.part_code, callout_no: h.callout_no, no: spotNo(h) });
        if (p) onPart(p); else onOpen(h.diagram_id, h.part_code);
      }} />
  );
}
