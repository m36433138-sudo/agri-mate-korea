import { CalendarDays, Package, Tractor, Undo2, Wallet, Wrench, type LucideIcon } from "lucide-react";
import type { GuideGroup } from "@/lib/workGuide";

/** 일감 묶음마다 같은 그림·색 (홈, 업무 길잡이, 검색에서 똑같이 보인다) */
export const GROUP_LOOK: Record<GuideGroup, { icon: LucideIcon; tone: string }> = {
  machine: { icon: Tractor, tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  repair: { icon: Wrench, tone: "bg-primary/10 text-primary" },
  part: { icon: Package, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-300" },
  money: { icon: Wallet, tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  fix: { icon: Undo2, tone: "bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  me: { icon: CalendarDays, tone: "bg-sky-500/10 text-sky-700 dark:text-sky-300" },
};
