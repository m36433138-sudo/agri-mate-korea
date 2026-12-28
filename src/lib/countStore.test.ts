import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "./callRpc";
import { CountStore, isPassing, type CountIo, type LoadResult, type SaveItem, type SaveResult, type YanmarFile } from "./countStore";
import type { EntryRaw, PartRaw, StockCount } from "./stockCount";

/** 서버 흉내: 재고 두 줄, 저장하면 기록이 늘고, down 이면 끊긴 것처럼 */
function fake() {
  const inv = new Map<string, PartRaw>([["A", ["A", "볼트", 5, "Q1-4", null, null]], ["B", ["B", "너트", 2, "Q1-5", null, null]]]);
  const entries: EntryRaw[] = [], seen: string[] = [], disk = new Map<string, string>();
  const s = { down: false, refuse: null as Error | null, delay: null as Promise<void> | null };
  let n = 0, k = 0;
  const io: CountIo = {
    storage: { getItem: (x) => disk.get(x) ?? null, setItem: (x, v) => void disk.set(x, v), removeItem: (x) => void disk.delete(x) },
    newKey: () => `key${++k}`,
    load: async (since) => ({ now: "t", full: !since, count: {} as StockCount, me: "u", can_run: false, can_count: true, rows: inv.size, parts: [...inv.values()], entries: [...entries], holds: {}, waits: {}, files: [], warehouse: null, drift: [] }) as LoadResult,
    save: async (key, items) => {
      seen.push(key);
      if (s.delay) await s.delay;
      if (s.down) throw new RpcError("TypeError: Failed to fetch", null, "");
      if (s.refuse) throw s.refuse;
      const out: SaveResult["items"] = [];
      for (const it of items) {
        const was = entries.find((e) => e[2] === key && e[1] === it.code), p = inv.get(it.code);
        if (was) { out.push({ code: it.code, status: "saved", entry: was, part: p }); continue; }
        if (!p) { out.push({ code: it.code, status: "missing" }); continue; }
        if (p[2] !== it.seen.q) { out.push({ code: it.code, status: "changed", part: [...p] as PartRaw }); continue; }
        const e: EntryRaw = [++n, it.code, key, it.spot, p[2], it.qty, p[3], p[4], it.main, it.sub, false, "u", "직원가", "2026-12-10T01:00:00Z", null, false, p[1]];
        entries.push(e); inv.set(it.code, [p[0], p[1], it.qty, it.main, it.sub, null]);
        out.push({ code: it.code, status: "saved", entry: e, part: inv.get(it.code) });
      }
      return { now: "t", items: out };
    },
    undo: async (key) => {
      const e = entries.filter((x) => x[2] === key);
      if (!e.length) throw new RpcError("되돌릴 기록을 못 찾았어요", null, "P0001");
      return { now: "t", items: e.map((x) => { x[15] = true; inv.set(x[1], [x[1], x[16], x[4], x[6], x[7], null]); return { code: x[1], part: inv.get(x[1])!, entry: [...x] as EntryRaw }; }) };
    },
  };
  return { io, inv, entries, seen, disk, s };
}
const flush = () => vi.advanceTimersByTimeAsync(0);
const fix = (st: CountStore, code: string, qty: number, over: Partial<SaveItem> = {}) => st.save([{ ...st.okItem(st.shown(code)!, "Q1-4"), qty, ...over }]);

describe("실사 보관함", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("누르면 바로 반영되고, 저장되면 기록이 된다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    fix(st, "A", 3);
    expect([st.shown("A")!.qty, st.done("A"), st.pending("A")?.state]).toEqual([3, true, "sending"]);
    await flush();
    expect([st.pending("A"), st.latest.get("A")?.counted, f.inv.get("A")![2], st.unsent.length, f.disk.size]).toEqual([undefined, 3, 3, 0, 0]);
  });
  it("끊기면 남겨 두고 뒤의 것은 순서대로 기다렸다가, 같은 값으로 다시 보낸다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    f.s.down = true;
    fix(st, "A", 3); fix(st, "B", 2);
    await flush();
    expect(st.unsent.map((s) => s.state)).toEqual(["failed", "wait"]);
    expect(f.seen).toEqual(["key1"]);
    expect(JSON.parse([...f.disk.values()][0])).toHaveLength(2);
    f.s.down = false;
    await vi.advanceTimersByTimeAsync(9_000);
    expect(f.seen).toEqual(["key1", "key1", "key2"]);
    expect([st.unsent.length, st.latest.size]).toEqual([0, 2]);
  });
  it("화면을 닫았다 열어도 못 보낸 것이 남아 있다가 보내진다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh(); f.s.down = true; fix(st, "A", 1); await flush(); st.close();
    f.s.down = false;
    const again = new CountStore("c", f.io);
    await again.refresh();
    expect([again.shown("A")!.qty, again.done("A")]).toEqual([1, true]);
    again.open(); await flush();
    expect([f.inv.get("A")![2], again.unsent.length]).toEqual([1, 0]);
  });
  it("보냈는데 답을 못 받은 것을 다시 보내도 기록은 하나", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    const real = f.io.save;
    let first = true;
    f.io.save = async (k, i) => { const r = await real(k, i); if (first) { first = false; throw new TypeError("끊김"); } return r; };
    fix(st, "A", 3); await flush();
    expect(st.unsent[0].state).toBe("failed");
    st.retry(); await flush();
    expect([f.entries.length, st.unsent.length, st.latest.get("A")?.counted]).toEqual([1, 0, 3]);
  });
  it("그 사이 바뀌었으면 다시 묻고, 바뀐 값이 내가 센 값과 같으면 묻지 않는다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    f.inv.set("A", ["A", "볼트", 4, "Q1-4", null, null]);
    fix(st, "A", 5); await flush();
    expect(st.asked.get("A")).toMatchObject({ want: { qty: 5, seen: { q: 5 } }, now: { qty: 4 } });
    expect([st.done("A"), st.shown("A")!.qty, st.void.size]).toEqual([false, 4, 1]); // 저장된 것이 없으니 되돌릴 것도 없다
    st.save([st.okItem(st.shown("A")!, null)]); await flush();
    expect([st.asked.size, st.latest.get("A")?.counted]).toEqual([0, 4]);
    f.inv.set("B", ["B", "너트", 1, "Q1-5", null, null]);
    fix(st, "B", 1); await flush(); await flush();
    expect([st.asked.size, st.latest.get("B")?.system, f.inv.get("B")![2]]).toEqual([0, 1, 1]);
  });
  it("서버가 거절하면 이유를 남기고 다음 것은 계속 보낸다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    f.s.refuse = new RpcError("이미 마친 실사예요", "count_closed", "P0001");
    fix(st, "A", 3); await flush();
    f.s.refuse = null;
    fix(st, "B", 2); await flush();
    expect(st.unsent.map((s) => [s.state, s.problem])).toEqual([["refused", "이미 마친 실사예요"]]);
    expect([st.done("A"), st.shown("A")!.qty, st.done("B")]).toEqual([false, 5, true]);
    st.drop(st.unsent[0].key);
    expect(st.unsent).toHaveLength(0);
  });
  it("되돌리기: 저장된 것은 서버에서, 안 보낸 것은 그냥 뺀다", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    const key = fix(st, "A", 3, { main: "S1-1" });
    await flush();
    const shape = st.shape;
    await st.undo(key);
    expect([st.done("A"), st.shown("A"), f.inv.get("A")![2]]).toEqual([false, { code: "A", name: "볼트", qty: 5, main: "Q1-4", sub: null, alt: null }, 5]);
    expect(st.shape).toBeGreaterThan(shape);
    f.s.down = true;
    fix(st, "A", 3); const k2 = fix(st, "B", 9);
    await flush();
    await st.undo(k2);
    expect([st.unsent.length, st.shown("B")!.qty]).toEqual([1, 2]);
    f.s.down = false;
    await st.undo(st.unsent[0].key); // 보냈지만 서버에 없던 것
    expect([st.unsent.length, st.shown("A")!.qty]).toEqual([0, 5]);
  });
  it("얀마에 올린 열: 올린 뒤에 더 센 것이 있으면 일부", async () => {
    const f = fake(), st = new CountStore("c", f.io);
    await st.refresh();
    const col = { key: "Q", bays: [], codes: ["JD-RX1", "ZZ1001-10001"] };
    const file = (over: Partial<YanmarFile>) => { st.info!.files = [{ id: "f", label: "Q", columns: ["Q"], only_fixed: false, with_left: false, warehouse: "0Z", row_count: 1, made_on: "2026-12-10", created_by_name: null, created_at: "2026-12-10T02:00:00Z", uploaded_at: "2026-12-10T03:00:00Z", uploaded_by_name: null, ...over }]; };
    expect(st.upload(col)).toBeNull();
    file({}); expect(st.upload(col)).toBe("some"); // 얀마 부품을 아직 안 셈
    f.inv.set("ZZ1001-10001", ["ZZ1001-10001", "핀", 1, "Q1-1", null, null]);
    f.entries.push([99, "ZZ1001-10001", "k", null, 1, 1, "Q1-1", null, "Q1-1", null, false, "u", "직원가", "2026-12-10T01:00:00Z", null, false, "핀"]);
    await st.refresh(true); file({}); expect(st.upload(col)).toBe("all"); // JD 는 얀마 파일에 안 들어가니 세지 않는다
    file({ created_at: "2026-12-10T00:30:00Z" }); expect(st.upload(col)).toBe("some");
    file({ created_at: "2026-12-10T00:30:00Z", with_left: true }); expect(st.upload(col)).toBe("all");
    file({ only_fixed: true }); expect(st.upload(col)).toBe("some");
    file({ uploaded_at: null }); expect(st.upload(col)).toBeNull();
  });
  it("다시 보내면 될 오류와 거절을 가른다", () => {
    expect([new TypeError("x"), new RpcError("x", null, ""), new RpcError("x", null, "57014"), new RpcError("x", null, "PGRST301")].map(isPassing)).toEqual([true, true, true, true]);
    expect([new RpcError("x", "count_closed", "P0001"), new RpcError("x", null, "42501")].map(isPassing)).toEqual([false, false]);
  });
});
