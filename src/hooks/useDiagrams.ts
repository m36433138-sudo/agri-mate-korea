import type { Catalog } from "@/lib/diagramCatalog";
import type { Fitment } from "@/lib/yanmarCatalog";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { needsPartSearch, type PartHit } from "@/lib/diagramSearch";
import { decodeDiagramList, isDiagramList, mergeDiagramList, sameDiagramList, sinceOf, type DiagramListData } from "@/lib/diagramList";
import { readDevice, writeDevice } from "@/lib/deviceStore";

const db = supabase as any;

export const DIAGRAM_BUCKET = "diagram-images";
/** 앱에 같이 들어 있는 사진(public/diagram-photos/…)은 "/"로 시작하고, 버킷이 아니라 사이트 주소로 바로 연다 */
export const isBundledDiagramImage = (path: string | null | undefined): boolean => !!path && path.startsWith("/");

export type Diagram = Catalog & {
  id: string;
  title: string;
  model_name: string | null;
  machine_type: string | null;
  /** 목록에는 싣지 않는다 */
  notes?: string | null;
  image_path: string;
  kind: "diagram" | "photo";
  sort_order: number;
  created_at: string;
  /** 제조사 (기본 얀마) */
  manufacturer?: string | null;
};

const LIST_COLUMNS = "id,title,model_name,machine_type,image_path,kind,sort_order,created_at,manufacturer,catalog_edition,serial_start,serial_end";
const LIST_KEY = "diagrams.list.v4";
const DAY = 24 * 60 * 60_000;
// 예전 저장본: 3만 장을 넘으면서 저장도 안 되고 자리만 차지해 지운다
try { localStorage.removeItem("diagrams.list.v3"); sessionStorage.removeItem("diagrams.thumbs.v1"); } catch { /* 저장소를 못 쓰는 창 */ }

/** 이 창에서 마지막으로 맞춘 목록 (서버 모양 + 화면에 쓰는 행) */
let listed: { data: DiagramListData; rows: Diagram[] } | null = null;

async function fetchList(since: string | null): Promise<DiagramListData> {
  const { data, error } = await db.rpc("diagram_list", { p_since: since });
  if (error) throw error;
  if (!isDiagramList(data)) throw new Error("도면 목록을 읽지 못했어요.");
  return data;
}

/** 기기에 저장된 목록을 먼저 보여 주고(show), 그 사이 바뀐 도면만 받아 맞춘다. 저장된 것이 없거나 안 맞으면 전체를 받는다 */
async function loadDiagrams(show: (rows: Diagram[]) => void): Promise<Diagram[]> {
  if (!listed) {
    const saved = await readDevice(LIST_KEY);
    if (isDiagramList(saved)) {
      listed = { data: saved, rows: decodeDiagramList(saved) };
      show(listed.rows);
    }
  }
  const before = listed;
  const next = (before && mergeDiagramList(before.data, await fetchList(sinceOf(before.data)))) ?? await fetchList(null);
  if (before && sameDiagramList(before.data, next)) {
    listed = { data: next, rows: before.rows };
    if (next.at - before.data.at < DAY) return before.rows;
  } else listed = { data: next, rows: decodeDiagramList(next) };
  void writeDevice(LIST_KEY, next);
  return listed.rows;
}

export type DiagramHotspot = {
  id: string;
  diagram_id: string;
  part_code: string;
  part_name: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  notes: string | null;
  target_diagram_id: string | null;
  callout_no?: string | null;
  fitment?: Fitment | null;
};

const NONE: Diagram[] = [];

export function useDiagrams() {
  const qc = useQueryClient();

  const { data: diagrams = NONE, isLoading } = useQuery<Diagram[]>({
    queryKey: ["diagrams"],
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
    structuralSharing: false, // 바뀐 게 없으면 같은 배열을 돌려주므로 3만 장을 하나씩 견주지 않는다
    queryFn: () => loadDiagrams((rows) => qc.setQueryData(["diagrams"], rows, { updatedAt: 1 })),
  });

  const addDiagram = useMutation({
    mutationFn: async (d: { title: string; model_name?: string; machine_type?: string; notes?: string; image_path: string; kind?: "diagram" | "photo"; manufacturer?: string }) => {
      const { data, error } = await db.from("diagrams").insert(d).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["diagrams"] }),
  });

  // 지우면 휴지통으로 (부품 상자·연결·견적 연결까지 함께 보관, 되살릴 수 있다). 사진 파일은 완전 삭제 때만 지운다.
  const deleteDiagram = useMutation({
    mutationFn: async (d: Diagram) => {
      const { data, error } = await db.rpc("trash_diagram", { p_id: d.id });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["diagrams"] });
      qc.invalidateQueries({ queryKey: ["diagram-trash"] });
    },
  });

  return { diagrams, isLoading, addDiagram, deleteDiagram };
}

/** 목록이 오기 전이거나 목록에 아직 없는 도면을 id로 바로 받는다 (다른 화면에서 도면 한 장을 열 때) */
export function useDiagramsById(ids: string[]) {
  const uuids = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const { data = NONE, isLoading } = useQuery<Diagram[]>({
    queryKey: ["diagrams-by-id", uuids],
    enabled: uuids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db.from("diagrams").select(LIST_COLUMNS).in("id", uuids);
      if (error) throw error;
      return (data ?? []) as Diagram[];
    },
  });
  return { diagrams: data, isLoading };
}

/**
 * 부품번호·부품명으로 도면 찾기 (서버). 250ms 기다렸다가 한 번만 묻고,
 * 더 늦게 온 응답이 먼저 온 응답을 덮지 못하게 요청을 취소한다.
 */
export function useDiagramPartSearch(term: string) {
  const q = term.trim().replace(/^JD-(?=[A-Z0-9]*\d[A-Z0-9]*$)/i, "");
  // 「fig341」처럼 도면 번호가 분명하면 기기 안 목록만으로 바로 찾는다 (서버 왕복 없음)
  const active = needsPartSearch(q);
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const search = useQuery({
    queryKey: ["diagram-part-search", debounced],
    enabled: active && debounced === q,
    queryFn: async ({ signal }) => {
      const { data, error } = await db
        .rpc("search_diagram_parts", { query: debounced, result_limit: 300 })
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as { diagram_id: string; part_codes: string[] | null; match_count: number }[];
    },
    staleTime: 120_000,
    gcTime: 600_000,
    retry: 1,
  });

  const current = active && debounced === q;
  const hits = useMemo(() => {
    const map = new Map<string, PartHit>();
    if (!current) return map;
    for (const row of search.data ?? []) {
      map.set(row.diagram_id, { codes: row.part_codes ?? [], count: row.match_count });
    }
    return map;
  }, [current, search.data]);

  return {
    hits,
    pending: active && (!current || search.isPending),
    isError: current && search.isError,
  };
}

export function useHotspots(diagramId: string | null) {
  const qc = useQueryClient();

  const { data: hotspots = [], isLoading } = useQuery<DiagramHotspot[]>({
    queryKey: ["diagram-hotspots", diagramId],
    enabled: !!diagramId,
    queryFn: async () => {
      const { data, error } = await db
        .from("diagram_hotspots")
        .select("*")
        .eq("diagram_id", diagramId)
        .order("created_at");
      if (error) throw error;
      return data as DiagramHotspot[];
    },
  });

  const addHotspot = useMutation({
    mutationFn: async (h: Omit<DiagramHotspot, "id">) => {
      const { error } = await db.from("diagram_hotspots").insert(h);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["diagram-hotspots", diagramId] }),
  });

  const deleteHotspot = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("diagram_hotspots").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["diagram-hotspots", diagramId] }),
  });

  const updateHotspot = useMutation({
    mutationFn: async ({ id, ...patch }: Partial<DiagramHotspot> & { id: string }) => {
      const { error } = await db.from("diagram_hotspots").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["diagram-hotspots", diagramId] }),
  });

  return { hotspots, isLoading, addHotspot, deleteHotspot, updateHotspot };
}

/** 도면 이미지 서명 URL (1시간) */
export function useDiagramImageUrl(imagePath: string | null) {
  return useQuery({
    queryKey: ["diagram-image-url", imagePath],
    enabled: !!imagePath,
    queryFn: async () => {
      if (isBundledDiagramImage(imagePath)) return imagePath!;
      const { data, error } = await supabase.storage
        .from(DIAGRAM_BUCKET)
        .createSignedUrl(imagePath!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
    staleTime: 1000 * 60 * 50,
  });
}

/**
 * 목록용 작은 미리보기(thumbs/<image_path>)의 서명 주소. 화면에 보일 도면만 받아 서명하고, 한 번 받은 주소는 다시 쓴다
 * (주소가 같아야 브라우저가 저장해 둔 그림도 다시 쓴다). 서명은 1시간 유효해 45분이 지나면 새로 받는다.
 */
const THUMB_CACHE = "diagrams.thumbs.v2";
const THUMB_KEEP = 1500;
const THUMB_TTL = 45 * 60_000;
type Signed = { url: string | null; at: number };
let signedThumbs: Map<string, Signed> | null = null;

function thumbStore(): Map<string, Signed> {
  if (!signedThumbs) {
    signedThumbs = new Map();
    try {
      for (const [path, v] of JSON.parse(sessionStorage.getItem(THUMB_CACHE) ?? "[]") as [string, Signed][]) signedThumbs.set(path, v);
    } catch { /* 처음부터 다시 받는다 */ }
  }
  return signedThumbs;
}

async function signThumbs(paths: string[]) {
  const store = thumbStore();
  const chunks: string[][] = [];
  for (let i = 0; i < paths.length; i += 500) chunks.push(paths.slice(i, i + 500));
  const signed = await Promise.all(chunks.map((chunk) =>
    supabase.storage.from(DIAGRAM_BUCKET).createSignedUrls(chunk.map((p) => `thumbs/${p}`), 3600)));
  signed.forEach(({ data, error }, k) => {
    if (error) throw error;
    data?.forEach((d, j) => store.set(chunks[k][j], { url: d.signedUrl || null, at: Date.now() }));
  });
  try { sessionStorage.setItem(THUMB_CACHE, JSON.stringify([...store].slice(-THUMB_KEEP))); } catch { /* 저장 공간 부족 */ }
  return Date.now();
}

/** 돌려주는 함수: 주소 = 미리보기, null = 미리보기 없음(원본을 잘라 보여 준다), undefined = 받는 중 */
export function useDiagramThumbUrls(paths: string[]): (path: string | null) => string | null | undefined {
  const store = thumbStore();
  const now = Date.now();
  const wanted = paths.filter((p) => { const s = store.get(p); return !s || now - s.at > THUMB_TTL; });
  const { isError } = useQuery({
    queryKey: ["diagram-thumb-urls", wanted],
    enabled: wanted.length > 0,
    queryFn: () => signThumbs(wanted),
    gcTime: 0,
    notifyOnChangeProps: ["data", "isError"], // 주소는 thumbStore에 담기므로, 다 받으면(data) 화면을 다시 그리게 한다
  });
  return (path) => {
    const s = path ? store.get(path) : undefined;
    return s ? s.url : isError || !path ? null : undefined;
  };
}
