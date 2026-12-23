import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { idSum, type DiagramListData } from "@/lib/diagramList";

const h = vi.hoisted(() => ({ rpc: vi.fn(), sign: vi.fn(), device: new Map<string, unknown>() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc, storage: { from: () => ({ createSignedUrls: h.sign }) } } }));
vi.mock("@/lib/deviceStore", () => ({ readDevice: async (k: string) => h.device.get(k), writeDevice: async (k: string, v: unknown) => { h.device.set(k, v); } }));

const id = (n: number) => `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
const all = (ns: number[], show = ns): DiagramListData => ({ at: Date.now(), n: ns.length, sum: idSum(ns.map(id)), books: [["기종A", null, "diagram", "얀마", null, null, null]], id: show.map(id), title: show.map((n) => `그림 ${n}`), path: show.map((n) => `p/${n}.webp`), sort: show, made: show.map(() => 0), book: show.map(() => 0) });
const wrap = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};
const load = async () => { vi.resetModules(); return import("./useDiagrams"); };

beforeEach(() => { h.rpc.mockReset(); h.sign.mockReset(); h.device.clear(); sessionStorage.clear(); });

describe("도면 목록", () => {
  it("처음엔 전체를 받아 기기에 저장한다", async () => {
    h.rpc.mockResolvedValue({ data: all([1, 2]), error: null });
    const { useDiagrams } = await load();
    const { result } = renderHook(() => useDiagrams(), { wrapper: wrap() });
    await waitFor(() => expect(result.current.diagrams).toHaveLength(2));
    expect(h.rpc.mock.calls).toEqual([["diagram_list", { p_since: null }]]);
    expect(h.device.size).toBe(1);
  });
  it("저장된 목록을 먼저 보여 주고 바뀐 것만 받아 합친다", async () => {
    h.device.set("diagrams.list.v4", all([1, 2]));
    let answer: (v: unknown) => void = () => {};
    h.rpc.mockReturnValue(new Promise((ok) => { answer = ok; }));
    const { useDiagrams } = await load();
    const { result } = renderHook(() => useDiagrams(), { wrapper: wrap() });
    await waitFor(() => expect(result.current.diagrams).toHaveLength(2));
    expect(result.current.isLoading).toBe(false);
    expect(h.rpc.mock.calls[0][1].p_since).toEqual(expect.any(String));
    await act(async () => answer({ data: all([1, 2, 3], [3]), error: null }));
    await waitFor(() => expect(result.current.diagrams.map((d) => d.title)).toEqual(["그림 1", "그림 2", "그림 3"]));
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
  it("지워진 도면이 있으면 전체를 다시 받고, 못 받으면 저장된 목록을 그대로 둔다", async () => {
    h.device.set("diagrams.list.v4", all([1, 2]));
    h.rpc.mockResolvedValueOnce({ data: all([1], []), error: null }).mockResolvedValueOnce({ data: all([1]), error: null });
    const { useDiagrams } = await load();
    const { result } = renderHook(() => useDiagrams(), { wrapper: wrap() });
    await waitFor(() => expect(result.current.diagrams).toHaveLength(1));
    expect(h.rpc.mock.calls[1][1]).toEqual({ p_since: null });

    h.device.set("diagrams.list.v4", all([1, 2]));
    h.rpc.mockReset().mockResolvedValue({ data: null, error: new Error("인터넷 끊김") });
    const again = await load();
    const off = renderHook(() => again.useDiagrams(), { wrapper: wrap() });
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    await waitFor(() => expect(off.result.current.diagrams).toHaveLength(2));
    expect(off.result.current.isLoading).toBe(false);
  });
});

describe("도면 미리보기 주소", () => {
  it("아직 없는 것만 받고, 미리보기가 없는 도면은 null로 알린다", async () => {
    h.sign.mockImplementation(async (ps: string[]) => ({ error: null, data: ps.map((p) => ({ signedUrl: p.includes("없음") ? "" : `https://x/${p}` })) }));
    const { useDiagramThumbUrls } = await load();
    // 화면에 그려진 값으로 본다 (주소를 받은 뒤 화면이 다시 그려지는지까지)
    const { result, rerender } = renderHook(({ p }) => { const of = useDiagramThumbUrls(p); return p.map(of); }, { wrapper: wrap(), initialProps: { p: ["a", "없음"] } });
    expect(result.current).toEqual([undefined, undefined]);
    await waitFor(() => expect(result.current).toEqual(["https://x/thumbs/a", null]));
    rerender({ p: ["a", "없음", "b"] });
    expect(result.current).toEqual(["https://x/thumbs/a", null, undefined]); // 더 받는 동안에도 있던 것은 그대로
    await waitFor(() => expect(result.current[2]).toBe("https://x/thumbs/b"));
    expect(h.sign.mock.calls.map((c) => c[0])).toEqual([["thumbs/a", "thumbs/없음"], ["thumbs/b"]]);
  });
  it("주소를 못 받으면 null로 알려 원본을 보여 주게 한다", async () => {
    h.sign.mockResolvedValue({ error: new Error("끊김"), data: null });
    const { useDiagramThumbUrls } = await load();
    const paths = ["a"];
    const { result } = renderHook(() => useDiagramThumbUrls(paths)("a"), { wrapper: wrap() });
    await waitFor(() => expect(result.current).toBeNull());
  });
});
