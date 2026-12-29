import { Suspense } from "react";
import { Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import type { Detail } from "./detailShapes";

const Viewer = lazyWithRetry(() => import("./DetailViewer"));
const titles = { lateral: "횡이송축", divider: "오른쪽 분초판", cleaner: "에어클리너" };
const notes = {
  lateral: "센터케이스에서 오른쪽으로 나가 묘탑재대를 좌우로 옮기는 축이에요. 부츠와 나르는 블록, 끝 베어링의 자리는 실물 사진대로이고, 속의 홈과 베어링 모양은 추정했어요.",
  divider: "운전석 기준 오른쪽 끝이에요. Fig.70과 실물 사진에 맞춘 예시예요. 히치 4와 4-1의 적용 구분은 도면에서 확인하세요.",
  cleaner: "6M 모형의 원통형 케이스를 기준으로 그린 내부 구조 예시예요. 실제 필터 구성과 형상은 기종별로 달라요.",
};

export function DetailButton({ kind }: { kind: Detail }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11 w-full gap-2 text-primary">
          <Boxes className="h-4 w-4" />
          {titles[kind]} 상세 3D
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] w-[94vw] max-w-3xl gap-3 overflow-y-auto rounded-xl p-4 sm:p-5">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{titles[kind]} · 구조 참고용</DialogTitle>
          <DialogDescription>{notes[kind]}</DialogDescription>
        </DialogHeader>
        <Suspense fallback={<p role="status">모형을 준비하고 있어요.</p>}>
          <Viewer kind={kind} />
        </Suspense>
        <p className="text-xs text-muted-foreground">
          치수와 체결 위치는 실측값이 아니에요. 정비·주문 전 원본 도면과 기체번호를 확인하세요.
        </p>
      </DialogContent>
    </Dialog>
  );
}
