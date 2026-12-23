import { useQuery } from "@tanstack/react-query";
import type { DiagramHotspot } from "@/hooks/useDiagrams";
import { calloutsOf, drawnCallouts, PAGE_W, partAreas, spotAreas, type PartArea } from "@/lib/partArea";
import type { Box } from "@/lib/photoMatch";
import type { AreaJob } from "./partArea.worker";

const NONE = new Map<string, PartArea>();

/** 도면 그림에서 부품표를 뺀 자리만 캔버스로 (서명 URL을 blob으로 받아야 픽셀을 읽을 수 있다) */
async function readDrawing(url: string, f: Box): Promise<Omit<AreaJob, "callouts">> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`도면 그림을 받지 못했어요 (${res.status})`);
  const bmp = await createImageBitmap(await res.blob());
  const k = PAGE_W / bmp.width;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round((bmp.width * k * f.w) / 100));
  c.height = Math.max(1, Math.round((bmp.height * k * f.h) / 100));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, (-bmp.width * k * f.x) / 100, (-bmp.height * k * f.y) / 100, bmp.width * k, bmp.height * k);
  bmp.close();
  const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
  c.width = c.height = 0;
  return { data, width, height };
}

/** 따로 돌리는 일꾼에게 맡기고, 못 쓰는 브라우저에서는 여기서 바로 한다 */
function findAreas(job: AreaJob): Promise<[string, PartArea][]> {
  return new Promise((ok) => {
    const here = () => ok([...partAreas(job, job.callouts)]);
    try {
      const w = new Worker(new URL("./partArea.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<[string, PartArea][]>) => { w.terminate(); ok(e.data); };
      w.onerror = () => { w.terminate(); here(); };
      w.postMessage(job);
    } catch { here(); }
  });
}

/** 도면의 번호마다 그 부품 그림의 자리. 한 번 찾은 도면은 화면을 닫을 때까지 다시 찾지 않는다 */
export function useSheetAreas(sheetId: string | null, url: string | null | undefined, spots: DiagramHotspot[]): { areas: Map<string, PartArea>; pending: boolean } {
  const callouts = calloutsOf(spots);
  const enabled = !!sheetId && !!url && callouts.length > 0;
  const { data = NONE, isPending } = useQuery<Map<string, PartArea>>({
    queryKey: ["sheet-areas", sheetId, callouts.map((h) => h.id).join()],
    enabled, staleTime: Infinity, retry: 1,
    queryFn: async () => {
      const { drawing, callouts: inside } = drawnCallouts(spots);
      const found = inside.length ? await findAreas({ ...(await readDrawing(url!, drawing)), callouts: inside }) : [];
      return spotAreas(spots, found);
    },
  });
  return { areas: data, pending: enabled && isPending };
}
