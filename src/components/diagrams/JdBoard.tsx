import { Box, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PictureBoard } from "@/components/model3d/PictureBoard";
import { FilterChips } from "@/components/page/PageParts";
import type { JdPlace } from "@/lib/jdParts";
import type { JdBoard as Board } from "@/lib/jdSections";
import { jdPartPicture, jdPicture } from "@/lib/partPictures";
import { cn } from "@/lib/utils";

/**
 * 존디어 책을 부위 그림으로 고르기: 부위(엔진, 미션 …) → 묶음(디퍼렌셜, 브레이크 …) → 부품(링기어, 디퍼록 …). 묶음부터는 아래에 그 도면들이 나온다.
 * onGo의 replace는 같은 단계에서 옆 묶음이나 부품으로 옮길 때: 뒤로가기는 한 단계 위로 가야 한다.
 */
export function JdBoard({ board, place, onGo, on3d, wide, className }: {
  board: Board<never> | Board;
  place: JdPlace<never> | JdPlace;
  onGo: (sec: string | null, replace?: boolean) => void;
  /** 3D로 보기 (부품 도면 화면에서만) */
  on3d?: () => void;
  /** 넓은 자리: 큰 화면에서 여러 칸 */
  wide?: boolean;
  className?: string;
}) {
  const { section, group, groups, part, parts } = place, many = parts.length > 1, grid = cn(wide && "sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6");
  const crumb = "h-9 rounded px-1.5 text-sm";
  // 묶음이 하나뿐인 부위는 묶음 이름을 건너뛰므로, 부품을 골랐을 때 부위 이름이 그 묶음 전체로 돌아가는 길이다
  const up = !!group && (groups.length > 1 || (many && !!part));
  return (
    <section aria-label="부위로 찾기" className={cn("space-y-2", className)}>
      <div className="flex items-center gap-2">
        <nav aria-label="보는 부위" className="-ml-1.5 flex min-w-0 flex-1 flex-wrap items-center">
          <button type="button" disabled={!section} onClick={() => onGo(null)} className={cn(crumb, section ? "font-medium text-primary" : "font-semibold")}>{section ? "전체 부위" : "부위를 고르세요"}</button>
          {section && <><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><button type="button" disabled={!up} onClick={() => onGo(section.key)} className={cn(crumb, up ? "font-medium text-primary" : "font-semibold")}>{section.name}</button></>}
          {section && group && many && groups.length > 1 && <><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><button type="button" disabled={!part} onClick={() => onGo(group.key)} className={cn(crumb, part ? "font-medium text-primary" : "font-semibold")}>{group.name}</button></>}
        </nav>
        {on3d && <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5" onClick={on3d}><Box className="h-4 w-4" /> 3D</Button>}
      </div>
      {!section ? (
        <PictureBoard label="부위" className={grid} onPick={(k) => onGo(k)}
          items={board.sections.map(({ section: s }) => ({ key: s.key, code: s.code, name: s.name, hint: s.hint, picture: jdPicture(s.key) }))} />
      ) : !group ? (
        <PictureBoard label={section.name} className={grid} onPick={(k) => onGo(k)}
          items={groups.map(({ group: g }) => ({ key: g.key, name: g.name, hint: g.hint, picture: jdPicture(g.key) }))} />
      ) : many && !part ? (
        <>
          <PictureBoard label={group.name} className={grid} onPick={(k) => onGo(`${group.key}_${k}`)}
            items={parts.map(({ part: p }) => ({ key: p.key, name: p.name, picture: jdPartPicture(group.key, p.key) }))} />
          <p className="pt-2 text-sm font-semibold">{group.name} 도면 모두</p>
        </>
      ) : many ? (
        <FilterChips label={group.name} value={part!.key} onChange={(k) => onGo(`${group.key}_${k}`, true)} options={parts.map(({ part: p }) => ({ value: p.key, label: p.name }))} />
      ) : groups.length > 1 && (
        <FilterChips label={section.name} value={group.key} onChange={(k) => onGo(k, true)} options={groups.map(({ group: g }) => ({ value: g.key, label: g.name }))} />
      )}
    </section>
  );
}
