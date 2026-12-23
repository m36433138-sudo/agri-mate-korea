/** 부품 그림 자리 찾기는 1초쯤 걸릴 수 있어, 화면이 멈추지 않게 따로 돌린다 */
import { partAreas, type PartArea } from "@/lib/partArea";
import type { Box } from "@/lib/photoMatch";

export type AreaJob = { data: Uint8ClampedArray; width: number; height: number; callouts: { key: string; box: Box }[] };
const me = self as unknown as { onmessage: ((e: MessageEvent<AreaJob>) => void) | null; postMessage: (m: [string, PartArea][]) => void };
me.onmessage = ({ data: { callouts, ...img } }) => me.postMessage([...partAreas(img, callouts)]);
