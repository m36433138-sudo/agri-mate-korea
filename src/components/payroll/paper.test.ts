import { describe, expect, it } from "vitest";
import type { BookCol } from "@/components/ledger/frame";
import { forPaper } from "./paper";

type R = { a: string };
describe("종이에 찍을 열", () => {
  it("글 열만 넓히고 금액 열과 남는 자리 열은 그대로", () => {
    const cols: BookCol<R>[] = [
      { key: "name", head: "이름", grow: true, value: (r) => r.a },
      { key: "due", head: "기한", width: "6rem", value: (r) => r.a },
      { key: "amt", head: "금액", num: true, width: "7rem", value: () => 1 },
      { key: "free", head: "너비 없음", value: (r) => r.a },
    ];
    const out = forPaper(cols);
    expect(out.map((c) => c.width)).toEqual([undefined, "7.5rem", "7rem", undefined]);
    expect(forPaper(cols, 1.5)[1].width).toBe("9rem");
    expect(cols[1].width).toBe("6rem");
    expect(forPaper(cols, 1.25, { due: "9.5rem", free: "4rem" }).map((c) => c.width)).toEqual([undefined, "9.5rem", "7rem", "4rem"]);
  });
});
