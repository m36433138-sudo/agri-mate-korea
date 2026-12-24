import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { warmModelAt } from "@/lib/modelFiles";

/** 3D를 그리는 코드(three)는 화면과 따로 받는다: 제목·목록·도면이 3D를 기다리지 않고 먼저 뜨게 */
const machine = () => import("./MachineCanvas"), model = () => import("./ModelCanvas");
export const MachineCanvas = lazyWithRetry(() => machine().then((m) => ({ default: m.MachineCanvas })));
export const ModelCanvas = lazyWithRetry(() => model().then((m) => ({ default: m.ModelCanvas })));

/** 이 주소의 3D 화면이 쓸 것(그리는 코드와 모형 파일)을 미리 받는다 */
export function warm3d(href: string) {
  warmModelAt(href);
  (/\/(yr\d+d|yh6115-head)3d$/.test(href.split("?")[0]) ? machine() : model()).catch(() => undefined);
}
