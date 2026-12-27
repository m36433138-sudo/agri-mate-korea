import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JD6M } from "./jd6m";
import { ALL_MACHINES } from "./machine3d";
import { dropModel, fetchModel, MODEL_FILES, MODEL_PICTURES, modelFileAt, unpackModel } from "./modelFiles";
import { hrefOf } from "./model3d";
import { MODELS_3D } from "./models3d";

const bytes = (s: string) => new TextEncoder().encode(s).slice().buffer as ArrayBuffer;
const text = (b: ArrayBuffer) => new TextDecoder().decode(b);
const packed = (s: string) => new Uint8Array(gzipSync(Buffer.from(s))).slice().buffer as ArrayBuffer;

describe("3D 모형 파일", () => {
  afterEach(() => { vi.unstubAllGlobals(); dropModel("/x.gz"); });

  it("줄여 둔 파일은 풀고, 서버가 풀어 보낸 것은 그대로 쓴다", async () => {
    expect(text(await unpackModel(packed("glTF 모형")))).toBe("glTF 모형");
    expect(text(await unpackModel(bytes("glTF 모형")))).toBe("glTF 모형");
    vi.stubGlobal("DecompressionStream", undefined); // 옛 브라우저
    expect(text(await unpackModel(packed("glTF 모형")))).toBe("glTF 모형");
  });
  it("같은 모형은 한 번만 받고, 실패하면 다음에 다시 받는다", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => (++n === 1 ? new Response("", { status: 503 }) : new Response(packed("glTF"))));
    await expect(fetchModel("/x.gz")).rejects.toThrow("503");
    const [a, b] = await Promise.all([fetchModel("/x.gz"), fetchModel("/x.gz")]);
    expect([text(a), a === b, n]).toEqual(["glTF", true, 2]);
  });
  it("화면 주소마다 그 모델의 모형을 미리 받는다", () => {
    for (const m of [...ALL_MACHINES, JD6M, ...MODELS_3D]) expect(modelFileAt(hrefOf(m, { a: "front" }))).toBe(m.file);
    expect(modelFileAt("/diagrams")).toBeUndefined();
  });
  it("모든 모형이 줄여 둔 파일을 쓴다", () => {
    expect([...new Set([...ALL_MACHINES, JD6M, ...MODELS_3D].map((m) => m.file))].sort()).toEqual(Object.values(MODEL_FILES).sort());
    for (const f of Object.values(MODEL_FILES)) { expect(f).toMatch(/\.glb\.gz$/); expect(MODEL_PICTURES[f]).toMatch(/\.webp$/); }
  });
});
