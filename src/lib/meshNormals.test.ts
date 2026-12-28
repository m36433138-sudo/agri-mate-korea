import { describe, expect, it } from "vitest";
import { evenNormals } from "./meshNormals";

const run = (pos: number[], index: number[], nor: number[]) => evenNormals(pos.length / 3, index, pos, 3, 0, nor, 3, 0);
const at = (out: Int16Array, i: number) => [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]].map((v) => v / 32767);

describe("evenNormals", () => {
  it("넓은 판과 좁은 턱이 만나는 점은 넓은 판의 방향에 가깝다", () => {
    // 10×10 판(위쪽)과 0.1 높이의 턱(x쪽)이 두 점을 같이 쓴다
    const out = run([0, 0, 0, 10, 0, 0, 10, 0, -10, 0, 0, -10, 10, -0.1, 0, 10, -0.1, -10], [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2], [0, 1, 0, 0.7, 0.7, 0, 0.7, 0.7, 0, 0, 1, 0, 0.7, 0.7, 0, 0.7, 0.7, 0]);
    expect(at(out, 1)[1]).toBeGreaterThan(0.99);
    expect(at(out, 0)[1]).toBeCloseTo(1, 3);
  });
  it("같은 자리라도 원래 법선이 다르면 모서리를 살리고, 법선이 같으면(색만 다름) 이어 준다", () => {
    const pos = [0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, -1, 0, -1, 0], tri = [0, 1, 2, 3, 4, 5];
    const hard = run(pos, tri, [0, 1, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0]);
    expect(at(hard, 0)[1]).toBeCloseTo(1, 3);
    expect(at(hard, 3)[0]).toBeCloseTo(-1, 3);
    const soft = run(pos, tri, [-0.7, 0.7, 0, 0, 1, 0, -0.7, 0.7, 0, -0.7, 0.7, 0, -0.7, 0.7, 0, -1, 0, 0]);
    expect(at(soft, 0)).toEqual(at(soft, 3));
  });
  it("면이 없거나 뒤집힌 점은 원래 법선을 둔다", () => {
    expect(at(run([0, 0, 0, 1, 0, 0, 0, 0, 1, 5, 5, 5], [0, 1, 2], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1]), 3)[2]).toBeCloseTo(1, 3);
    expect(at(run([0, 0, 0, 1, 0, 0, 0, 0, 1], [0, 1, 2], [0, 1, 0, 0, 1, 0, 0, 1, 0]), 0)[1]).toBeCloseTo(1, 3);
  });
});
