import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold tracking-wider ring-1 ring-inset",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
        outline: "text-foreground",
        stock: "bg-green-50 dark:bg-green-500/15 text-green-700 dark:text-green-400 ring-green-600/20",
        sold: "bg-slate-50 dark:bg-slate-500/15 text-slate-600 dark:text-slate-400 ring-slate-500/20",
        newMachine: "bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 ring-blue-700/10",
        usedMachine: "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 ring-amber-700/10",
        // 타사기계: 우리가 판 기계가 아니라 꽉 찬 색으로 바로 눈에 띄게
        otherMachine: "bg-rose-600 text-white ring-rose-700/40 dark:bg-rose-600 dark:text-white dark:ring-rose-400/40",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
