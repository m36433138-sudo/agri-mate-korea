import { Users } from "lucide-react";
import { cn } from "@/lib/utils";

const colors = [
  "bg-teal-500/15 text-teal-800 dark:text-teal-300",
  "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300",
  "bg-orange-500/15 text-orange-800 dark:text-orange-300",
  "bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-300",
];

export function ChatAvatar({ name, group, small }: { name: string; group?: boolean; small?: boolean }) {
  const color = colors[Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % colors.length];
  const short = /^[가-힣]{3}$/.test(name) ? name.slice(1) : Array.from(name.trim().split(/\s+/).at(-1) ?? "")[0];
  return <span aria-hidden className={cn("grid shrink-0 place-items-center font-bold", small ? "size-8 rounded-xl text-[13px]" : "size-11 rounded-2xl text-base",
    group ? "bg-primary/10 text-primary" : color, short?.length === 2 && (small ? "text-[11px]" : "text-sm"))}>
    {group ? <Users className={small ? "size-4" : "size-5"} /> : short || "?"}
  </span>;
}
