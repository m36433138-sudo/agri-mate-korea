import type { LucideIcon } from "lucide-react";
import { MoreHorizontal } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type MoreAction = { label: string; icon?: LucideIcon; onSelect?: () => void; to?: string; disabled?: boolean; /** 휴대폰에서만 (넓은 화면에는 버튼이 따로 있을 때) */ phoneOnly?: boolean };

/** 머리말의 ⋯ : 가끔 쓰는 일을 모아 둔다. 자주 누르는 버튼만 밖에 남긴다. */
export function MoreMenu({ actions, label = "더 보기", className }: { actions: (MoreAction | false | null | undefined)[]; label?: string; className?: string }) {
  const navigate = useNavigate();
  const list = actions.filter((a): a is MoreAction => !!a);
  if (list.length === 0) return null;
  const allPhone = list.every((a) => a.phoneOnly);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn("h-11 w-11 shrink-0 rounded-xl bg-card p-0", allPhone && "sm:hidden", className)} aria-label={label} title={label}>
          <MoreHorizontal className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[11rem]">
        {list.map((a) => (
          <DropdownMenuItem key={a.label} disabled={a.disabled} className={cn("min-h-10", a.phoneOnly && "sm:hidden")} onSelect={() => { if (a.to) navigate(a.to); else a.onSelect?.(); }}>
            {a.icon && <a.icon className="mr-2 h-4 w-4 text-muted-foreground" />}{a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
