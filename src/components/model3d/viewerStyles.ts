// 세 도면의 공통 배치. 이름표가 쓰는 영역 위로 도구 모음을 한 줄에 둔다.
export const viewer = {
  grid: "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-5",
  surface: "relative isolate overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-slate-50 to-slate-200 shadow-sm dark:from-slate-600 dark:to-slate-800 before:pointer-events-none before:absolute before:inset-0 before:bg-[radial-gradient(circle,hsl(var(--foreground)/0.09)_0.8px,transparent_1px)] before:[background-size:18px_18px]",
  toolbar: "pointer-events-none absolute inset-x-1.5 top-1.5 flex items-start justify-between gap-1.5 sm:inset-x-2",
  path: "pointer-events-auto flex min-w-0 items-center rounded-xl border bg-card/95 px-0.5 py-0.5 text-xs font-medium shadow-sm sm:px-1",
  tools: "pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-xl border bg-card/95 p-0.5 shadow-sm",
  mode: "flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-sm text-muted-foreground hover:bg-muted",
};
