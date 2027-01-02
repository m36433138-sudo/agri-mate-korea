import { BookOpen } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { BookCol } from "./bookCols";

// 화면에만 쓰는 풀이. 출력·엑셀에서 공유하는 BookCol의 머리글은 바꾸지 않는다.
const meanings = new Map([
  ["차변", "자산이 늘거나 비용이 생길 때 쓰는 장부 왼쪽 칸이에요."],
  ["대변", "빚이 늘거나 수익이 생길 때 쓰는 장부 오른쪽 칸이에요."],
  ["대체", "외상 거래처럼 현금이 직접 오가지 않은 금액이에요."],
  ["당일증가", "선택한 날 통장이나 금고에 들어온 돈이에요."],
  ["당일감소", "선택한 날 통장이나 금고에서 나간 돈이에요."],
  ["결산입력사항금액", "결산 전 장부 금액이나 직접 확인한 재고 금액이에요."],
  ["결산분개금액", "결산할 때 장부에 더하거나 뺄 금액이에요."],
]);

function meaning(head: string, next?: string) {
  if (head === "Code") {
    if (next === "계정과목") return "현금이나 매출 같은 계정과목을 구분하는 번호예요.";
    if (next === "거래처" || next === "거래처명") return "거래처마다 붙인 번호로, 이름이 같아도 구분할 수 있어요.";
    if (next === "계좌명") return "이 표에서 통장과 금고를 구분하는 표시예요.";
    return "항목을 구분하려고 붙인 번호나 기호예요.";
  }
  if (head === "차변(출금)") return meanings.get("차변");
  if (head === "대변(입금)") return meanings.get("대변");
  return meanings.get(head);
}

export function BookTerm({ head, next, mobile, full }: { full?: boolean; head: string; next?: string; mobile?: boolean }) {
  const help = meaning(head, next);
  if (!help) return head;
  const name = head === "Code" && next ? `${next} Code` : head;
  return (
    <Popover>
      <PopoverTrigger type="button" aria-label={`${name} 풀이`} data-book-help=""
        className={cn("font-semibold underline decoration-dotted decoration-primary/80 underline-offset-4 hover:text-primary data-[state=open]:text-primary",
          mobile ? "min-h-11 px-2 text-[13px]" : "min-h-6 w-full cursor-help [text-align:inherit]")}>
        {full ? name : head}
      </PopoverTrigger>
      <PopoverContent aria-label={`${name} 풀이`} data-book-help="" side="top" sideOffset={6} hideWhenDetached collisionPadding={12}
        className="w-fit max-w-[min(30rem,calc(100vw-1.5rem))] rounded-xl px-4 py-3 text-sm leading-relaxed [word-break:keep-all] print:hidden">
        <p className="mb-0.5 font-bold text-blue-700 dark:text-blue-300">{name}</p>
        {help}
      </PopoverContent>
    </Popover>
  );
}

/** 카드 자체가 거래를 여는 버튼이므로 그 안에 풀이 버튼을 넣지 않고 표마다 한 번만 보여 준다. */
export function CardTerms<Row>({ cols }: { cols: BookCol<Row>[] }) {
  const terms = new Map<string, string | undefined>();
  cols.forEach((c, i) => {
    if (c.card === "hide") return;
    if (c.group && meaning(c.group)) terms.set(c.group, undefined);
    if (meaning(c.head)) terms.set(c.head, cols[i + 1]?.head);
  });
  if (!terms.size) return null;
  return (
    <div role="group" aria-label="용어 풀이" className="flex flex-wrap items-center rounded-xl border bg-card px-2 print:hidden">
      <span className="mx-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><BookOpen aria-hidden className="h-4 w-4" />용어 풀이</span>
      {Array.from(terms, ([head, next]) => <BookTerm key={head} head={head} next={next} mobile />)}
    </div>
  );
}
