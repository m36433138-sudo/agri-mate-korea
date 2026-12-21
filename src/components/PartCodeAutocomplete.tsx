import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Search } from "lucide-react";

type InventoryItem = {
  id: string;
  part_code: string;
  part_name: string;
  quantity: number;
  branch: string;
};

type Props = {
  /** 지점 필터. null이면 두 지점 모두 검색 */
  branch?: string | null;
  onSelect: (item: InventoryItem) => void;
  placeholder?: string;
  /** 주면 입력 글을 바깥에서 쥔다: 고른 뒤에도 번호가 칸에 남고, 재고에 없는 번호도 그대로 적을 수 있다 */
  value?: string;
  onValueChange?: (text: string) => void;
  id?: string;
};

export default function PartCodeAutocomplete({ branch = "장흥", onSelect, placeholder = "부품번호 입력 (3자리 이상)...", value, onValueChange, id }: Props) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState("");
  const controlled = value !== undefined;
  const search = controlled ? value : inner;
  const setSearch = (text: string) => { if (!controlled) setInner(text); onValueChange?.(text); };
  // 방금 고른 번호로 목록이 다시 열리지 않게
  const picked = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: results = [], isFetching } = useQuery({
    queryKey: ["inventory-search", search, branch],
    enabled: search.length >= 3,
    queryFn: async () => {
      const like = `%${search}%`;
      let q = supabase
        .from("inventory")
        .select("id, part_code, part_name, quantity, branch")
        .or(`part_code.ilike.${like},part_name.ilike.${like}`)
        .order("part_code")
        .limit(15);
      if (branch) q = q.eq("branch", branch);
      const { data, error } = await q;
      if (error) throw error;
      return data as InventoryItem[];
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (search.length >= 3 && results.length > 0 && search !== picked.current) {
      setOpen(true);
    }
  }, [results, search]);

  const handleSelect = (item: InventoryItem) => {
    if (controlled) picked.current = item.part_code;
    else setSearch("");
    onSelect(item);
    setOpen(false);
  };

  return (
    <Popover open={open && (!controlled || results.length > 0)} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={inputRef}
            id={id}
            autoComplete="off"
            placeholder={placeholder}
            value={search}
            onChange={(e) => { picked.current = null; setSearch(e.target.value); }}
            className="pl-9"
            onFocus={() => search.length >= 3 && results.length > 0 && search !== picked.current && setOpen(true)}
          />
        </div>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[var(--radix-popover-trigger-width)]" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
        <Command>
          <CommandList>
            <CommandEmpty>
              {search.length < 3 ? "3자리 이상 입력해주세요" : isFetching ? "검색 중..." : "부품을 찾을 수 없습니다"}
            </CommandEmpty>
            <CommandGroup>
              {results.map((item) => (
                <CommandItem
                  key={item.id}
                  value={item.part_code}
                  onSelect={() => handleSelect(item)}
                  className="cursor-pointer"
                >
                  <div className="flex-1">
                    <span className="font-mono text-xs text-muted-foreground">[{item.part_code}]</span>{" "}
                    <span className="font-medium">{item.part_name}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">{branch ? "" : `${item.branch} `}재고: {item.quantity}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
