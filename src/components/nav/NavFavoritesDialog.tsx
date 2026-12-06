import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Star, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { FAVORITES_MAX, moveFavorite, sameList, TAB_FAVORITES, toggleFavorite } from "@/lib/navFavorites";
import type { NavGroup, NavItem } from "./navItems";
import { useStaffNav } from "./useNavFavorites";

/** 즐겨찾기 고르기: 별을 눌러 넣고 빼고, 위·아래로 순서를 바꾼다. 팀 기본으로 되돌릴 수 있다. */
export function NavFavoritesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { groups, all, favorites, savedUrls, fallback, team, save } = useStaffNav();
  const [list, setList] = useState<string[]>([]);

  // 열 때마다 지금 보이는 즐겨찾기로 시작한다
  useEffect(() => {
    if (open) setList(favorites.map((f) => f.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const byUrl = useMemo(() => new Map(all.map((it) => [it.url, it])), [all]);
  const teamDefault = useMemo(() => fallback.filter((u) => byUrl.has(u)), [fallback, byUrl]);
  const usingDefault = savedUrls === null;
  const changed = !sameList(list, favorites.map((f) => f.url));

  const submit = async (urls: string[] | null) => {
    try {
      await save.mutateAsync(urls);
      toast.success(urls === null ? "팀 기본 즐겨찾기로 되돌렸어요" : "즐겨찾기를 저장했어요");
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message || "저장하지 못했어요");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90dvh] flex flex-col gap-3 p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>메뉴 즐겨찾기</DialogTitle>
          <DialogDescription>
            자주 쓰는 메뉴에 별을 눌러 두면 메뉴 맨 위에 모여요. 휴대폰 아래 탭에는 홈과 앞의 {TAB_FAVORITES}개가 보여요.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold flex-1">
              내 즐겨찾기 <span className="font-normal text-muted-foreground">{list.length}/{FAVORITES_MAX}</span>
            </h3>
            {usingDefault && !changed && <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{team ? `${team} 기본` : "기본"}</span>}
          </div>
          {list.length === 0 ? (
            <p className="text-xs text-muted-foreground rounded-lg border border-dashed px-3 py-4 text-center">아래 메뉴에서 별(☆)을 눌러 넣어 주세요.</p>
          ) : (
            <ol className="space-y-1">
              {list.map((url, i) => {
                const it = byUrl.get(url);
                if (!it) return null;
                return (
                  <li key={url} className="flex items-center gap-2 rounded-lg border bg-card px-2 py-1.5">
                    <span className="w-5 text-center text-xs font-semibold text-muted-foreground">{i + 1}</span>
                    <it.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate text-sm">{it.title}</span>
                    {i < TAB_FAVORITES && <span className="hidden sm:inline text-[10px] rounded bg-primary/10 px-1.5 py-0.5 text-primary">아래 탭</span>}
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${it.title} 위로`} disabled={i === 0} onClick={() => setList((l) => moveFavorite(l, i, -1))}><ArrowUp className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${it.title} 아래로`} disabled={i === list.length - 1} onClick={() => setList((l) => moveFavorite(l, i, 1))}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${it.title} 빼기`} onClick={() => setList((l) => toggleFavorite(l, url))}><X className="h-4 w-4" /></Button>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="min-h-0 flex-1 overflow-y-auto space-y-3 border-t pt-3">
          {groups.map((g) => <GroupPicker key={g.id} group={g} list={list} onToggle={(url) => {
            if (!list.includes(url) && list.length >= FAVORITES_MAX) { toast.error(`즐겨찾기는 ${FAVORITES_MAX}개까지예요`); return; }
            setList((l) => toggleFavorite(l, url));
          }} />)}
        </section>

        <DialogFooter className="flex-row gap-2 sm:justify-between">
          <Button
            variant="ghost"
            className="text-muted-foreground"
            disabled={save.isPending || (usingDefault && sameList(list, teamDefault))}
            onClick={() => void submit(null)}
          >
            {team ? `${team} 기본으로` : "기본으로"}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>닫기</Button>
            <Button disabled={save.isPending || !changed} onClick={() => void submit(list)}>
              {save.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}저장
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupPicker({ group, list, onToggle }: { group: NavGroup; list: string[]; onToggle: (url: string) => void }) {
  return (
    <div>
      <p className="mb-1 text-[12px] font-semibold text-muted-foreground">{group.label}</p>
      <div className="grid grid-cols-2 gap-1">
        {group.items.map((it: NavItem) => {
          const on = list.includes(it.url);
          return (
            <button
              key={it.url}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(it.url)}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors",
                on ? "border-amber-500/40 bg-amber-500/10" : "hover:bg-muted/60",
              )}
            >
              <Star className={cn("h-4 w-4 shrink-0", on ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} />
              <span className="truncate">{it.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
