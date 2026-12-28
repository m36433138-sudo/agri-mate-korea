/**
 * 실사 화면의 자료 보관함: 부품·센 기록·아직 못 보낸 저장.
 * 창고는 인터넷이 약하다. 누른 것은 바로 화면에 반영하고 차례로 보내며, 못 보낸 것은 기기에 남겨 두었다가 다시 보낸다.
 * 한 번 누를 때마다 다른 값(key)을 붙이므로 같은 저장이 두 번 가도 서버가 한 번만 적는다.
 */
import { RpcError } from "./callRpc";
import { homeOf, isChange, readEntry, readPart, spotKey, tidyLoc, type CountEntry, type CountPart, type EntryRaw, type PartRaw, type PlanColumn, type StockCount } from "./stockCount";
import { codeKind } from "./yanmarAdjust";

export type SaveItem = {
  code: string; name: string; /** 누를 때 화면에 보이던 값 */ seen: { q: number; m: string | null; s: string | null };
  qty: number; main: string | null; sub: string | null; spot: string | null; memo?: string; create?: { name?: string; price?: number };
};
export type Save = { key: string; items: SaveItem[]; state: "wait" | "sending" | "failed" | "refused"; tried: boolean; problem?: string };
/** 그 사이 재고가 바뀌어 다시 물어볼 것 */
export type Asked = { want: SaveItem; now: CountPart | null };

export type SaveResult = { now: string; items: { code: string; status: "saved" | "changed" | "missing"; part?: PartRaw; entry?: EntryRaw }[] };
export type UndoResult = { now: string; items: { code: string; part: PartRaw | null; entry: EntryRaw }[] };
export type YanmarFile = {
  id: string; label: string; columns: string[]; only_fixed: boolean; with_left: boolean; warehouse: string; row_count: number; made_on: string; created_by_name: string | null; created_at: string; uploaded_at: string | null; uploaded_by_name: string | null;
};
export type LoadResult = {
  now: string; full: boolean; count: StockCount; me: string | null; can_run: boolean; can_count: boolean; rows: number; parts: PartRaw[]; entries: EntryRaw[];
  holds: Record<string, number>; waits: Record<string, number>; files: YanmarFile[]; warehouse: string | null; drift: string[];
};
export type CountIo = {
  load: (since: string | null) => Promise<LoadResult>;
  save: (key: string, items: SaveItem[]) => Promise<SaveResult>;
  undo: (key: string) => Promise<UndoResult>;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  newKey?: () => string;
  /** 같은 휴대폰을 다른 사람이 써도 남의 저장이 내 이름으로 가지 않게 */
  who?: string;
};

/** 다시 보내면 될 오류인지 (끊김·시간 초과·서버 잠깐 바쁨). 아니면 서버가 이유를 대고 거절한 것 */
export function isPassing(e: unknown): boolean {
  if (!(e instanceof RpcError)) return true;
  return !e.code || /^(57014|40001|40P01|55P03|53\d{3}|08\d{3}|PGRST00\d|PGRST30\d|5\d\d)$/.test(e.code);
}

const TRY_AGAIN = 8_000;
const EMPTY: Record<string, number> = {};

export class CountStore {
  parts = new Map<string, CountPart>();
  /** 부품마다 되돌리지 않은 마지막 기록 */
  latest = new Map<string, CountEntry>();
  queue: Save[] = [];
  asked = new Map<string, Asked>();
  info: Omit<LoadResult, "parts" | "entries"> | null = null;
  /** 받는 중이거나 못 받은 이유 */
  loadError: string | null = null;
  loading = false;
  version = 0;
  /** 부품의 자리가 바뀔 때만 오른다 (순서를 다시 짤 때) */
  shape = 0;
  /** 하나도 저장되지 않고 끝난 저장 (다시 물었거나 거절됨): 되돌릴 것이 없다 */
  void = new Set<string>();
  /** 받은 내용(재고·기록)이 바뀔 때마다 오른다: 결과·얀마 줄을 새로 읽을 때 */
  changes = 0;
  private entries = new Map<string, CountEntry[]>();
  private over = new Map<string, { item: SaveItem; save: Save }>();
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private closed = false;

  constructor(readonly id: string, private io: CountIo) { this.restore(); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  snapshot = () => this.version;
  private tell() { this.version++; this.listeners.forEach((f) => f()); }
  open() { this.closed = false; this.pump(); }
  close() { this.closed = true; clearTimeout(this.timer); }

  /* ── 받기 ── */
  async refresh(full = false): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    if (!this.info) this.tell();
    try {
      const r = await this.io.load(full || !this.info ? null : this.info.now);
      this.merge(r);
      this.loadError = null;
      if (!r.full && this.parts.size !== r.rows) this.merge(await this.io.load(null)); // 그 사이 지워진 부품이 있다
    } catch (e) { this.loadError = e instanceof Error ? e.message : String(e); }
    this.loading = false;
    this.tell();
  }
  private merge({ parts, entries, ...info }: LoadResult) {
    if (info.full) {
      this.parts = new Map(parts.map((p) => [p[0], readPart(p)]));
      this.entries.clear(); this.latest.clear(); this.shape++;
    } else for (const p of parts) this.putPart(readPart(p));
    for (const e of entries) this.putEntry(readEntry(e));
    this.info = { ...info, holds: info.holds ?? EMPTY, waits: info.waits ?? EMPTY };
  }
  private putPart(p: CountPart) {
    const old = this.parts.get(p.code);
    if (old && old.qty === p.qty && old.main === p.main && old.sub === p.sub && old.name === p.name) return;
    if (!old || old.main !== p.main || old.sub !== p.sub || (!homeOf(p) && (old.qty === 0) !== (p.qty === 0))) this.shape++;
    this.parts.set(p.code, p);
    this.changes++;
  }
  private putEntry(e: CountEntry) {
    const list = this.entries.get(e.code) ?? [];
    const at = list.findIndex((x) => x.id === e.id);
    if (at >= 0 && list[at].undone === e.undone) return;
    const next = at >= 0 ? list.map((x, i) => (i === at ? e : x)) : [...list, e].sort((a, b) => a.id - b.id);
    this.entries.set(e.code, next);
    this.changes++;
    const last = next.filter((x) => !x.undone).pop();
    if (last) this.latest.set(e.code, last); else this.latest.delete(e.code);
    if (!homeOf({ main: e.mainAfter, sub: e.subAfter }) || spotKey(e.mainBefore ?? e.subBefore) !== spotKey(e.mainAfter ?? e.subAfter)) this.shape++;
  }
  /** 되돌리지 않은 기록 전부 (순서 짜기·결과에 쓴다) */
  *kept(): Iterable<CountEntry> { for (const l of this.entries.values()) for (const e of l) if (!e.undone) yield e; }
  /** 세면서 하나라도 고친 부품 */
  changed = (code: string): boolean => (this.entries.get(code) ?? []).some((e) => !e.undone && isChange(e));
  /** 얀마에 올린 열인지: all 다 올림, some 올린 뒤에 더 셌거나 덜 센 것이 있음 */
  upload(col: PlanColumn): "all" | "some" | null {
    const f = this.info?.files.find((x) => x.uploaded_at && !x.only_fixed && x.columns.includes(col.key));
    if (!f) return this.info?.files.some((x) => x.uploaded_at && x.columns.includes(col.key)) ? "some" : null;
    if (f.with_left) return "all"; // 안 센 부품도 전산 수량 그대로 넣은 파일
    const at = Date.parse(f.created_at);
    return col.codes.every((c) => codeKind(c) !== "yanmar" || this.entriesOf(c).some((e) => !e.undone && Date.parse(e.at) <= at)) ? "all" : "some";
  }
  entriesOf(code: string): CountEntry[] { return this.entries.get(code) ?? []; }

  /* ── 보여 주기 ── */
  /** 방금 누른 것까지 반영한 부품 */
  shown(code: string): CountPart | undefined {
    const p = this.parts.get(code), o = this.over.get(code);
    return o && p ? { ...p, qty: o.item.qty, main: o.item.main, sub: o.item.sub } : p;
  }
  pending(code: string): Save | undefined { return this.over.get(code)?.save; }
  done = (code: string): boolean => this.latest.has(code) || this.over.has(code);
  get unsent(): Save[] { return this.queue; }

  /* ── 저장 ── */
  save(items: SaveItem[]): string {
    const key = (this.io.newKey ?? (() => crypto.randomUUID()))();
    const save: Save = { key, items, state: "wait", tried: false };
    for (const it of items) { this.over.set(it.code, { item: it, save }); this.asked.delete(it.code); }
    this.queue = [...this.queue, save];
    this.keep(); this.tell(); this.pump();
    return key;
  }
  /** 화면에 보이는 값 그대로 「맞아요」 */
  okItem(p: CountPart, spot: string | null): SaveItem { return { code: p.code, name: p.name, seen: { q: p.qty, m: p.main, s: p.sub }, qty: Math.max(0, p.qty), main: p.main, sub: p.sub, spot }; }

  retry = () => {
    clearTimeout(this.timer);
    this.queue = this.queue.map((s) => (s.state === "failed" ? { ...s, state: "wait" } : s));
    this.rebind(); this.tell(); this.pump();
  };
  /** 서버가 거절한 것 치우기 */
  drop(key: string) { this.queue = this.queue.filter((s) => s.key !== key); this.rebind(); this.keep(); this.tell(); }
  answered(code: string) { this.asked.delete(code); this.tell(); }

  private set(key: string, patch: Partial<Save>) { this.queue = this.queue.map((s) => (s.key === key ? { ...s, ...patch } : s)); this.rebind(); }
  /** 줄에 보이는 「보내는 중/안 됨」을 대기열과 맞춘다 */
  private rebind() {
    this.over.clear();
    for (const s of this.queue) if (s.state !== "refused") for (const it of s.items) this.over.set(it.code, { item: it, save: s });
  }

  private pump() {
    const next = this.queue.find((s) => s.state === "wait");
    if (this.busy || this.closed || !next || this.queue.some((s) => s.state === "failed")) return;
    this.busy = true;
    this.set(next.key, { state: "sending", tried: true, problem: undefined });
    this.keep(); this.tell();
    this.io.save(next.key, next.items).then((r) => {
      this.queue = this.queue.filter((s) => s.key !== next.key);
      this.rebind();
      const again: SaveItem[] = [];
      if (!r.items.some((x) => x.status === "saved")) this.void.add(next.key);
      for (const x of r.items) {
        const want = next.items.find((i) => i.code === x.code) ?? next.items.find((i) => i.create);
        if (x.part && x.status !== "missing") this.putPart(readPart(x.part));
        if (x.status === "saved" && x.entry) this.putEntry(readEntry(x.entry));
        else if (want && x.status === "changed") {
          const now = readPart(x.part!);
          // 바뀐 값이 내가 센 값과 같으면 다시 물을 것 없이 맞음으로 적는다
          if (!want.create && now.qty === want.qty && spotKey(now.main) === spotKey(want.main) && (now.sub ?? "") === (tidyLoc(want.sub) ?? "")) again.push({ ...want, seen: { q: now.qty, m: now.main, s: now.sub }, main: now.main, sub: now.sub });
          else this.asked.set(x.code, { want, now });
        } else if (want && x.status === "missing") { this.parts.delete(x.code); this.shape++; this.asked.set(x.code, { want, now: null }); }
      }
      if (again.length) this.save(again);
    }, (e: unknown) => {
      if (isPassing(e)) {
        this.set(next.key, { state: "failed", problem: "인터넷이 약해 아직 저장하지 못했어요" });
        clearTimeout(this.timer);
        this.timer = setTimeout(this.retry, TRY_AGAIN);
      } else { this.void.add(next.key); this.set(next.key, { state: "refused", problem: e instanceof Error ? e.message : String(e) }); }
    }).then(() => { this.busy = false; this.keep(); this.tell(); this.pump(); });
  }

  /** 되돌리기. 아직 안 보낸 것은 보내지 않고 지운다. 서버가 거절하면 이유를 던진다 */
  async undo(key: string): Promise<void> {
    const waiting = this.queue.find((s) => s.key === key);
    if (waiting && !waiting.tried) { this.drop(key); return; }
    if (waiting?.state === "sending") throw new Error("저장하는 중이에요. 잠깐 뒤에 다시 눌러 주세요");
    try {
      const r = await this.io.undo(key);
      for (const x of r.items) {
        this.putEntry(readEntry(x.entry));
        if (x.part) this.putPart(readPart(x.part)); else { this.parts.delete(x.code); this.shape++; }
      }
    } catch (e) {
      // 보냈지만 답을 못 받은 것: 서버에 없으면 대기열에서만 빼면 된다
      if (!waiting || isPassing(e) || !/못 찾았어요/.test((e as Error).message)) throw e;
    }
    this.queue = this.queue.filter((s) => s.key !== key);
    this.rebind(); this.keep(); this.tell(); this.pump();
  }

  /* ── 기기에 남기기 ── */
  private get place() { return `stockCount.queue.v1.${this.io.who ?? ""}.${this.id}`; }
  private keep() {
    try {
      if (this.queue.length) this.io.storage?.setItem(this.place, JSON.stringify(this.queue));
      else this.io.storage?.removeItem(this.place);
    } catch { /* 저장 공간이 없으면 이 화면에서만 */ }
  }
  private restore() {
    try {
      const raw = this.io.storage?.getItem(this.place);
      if (raw) this.queue = (JSON.parse(raw) as Save[]).map((s) => ({ ...s, state: s.state === "refused" ? "refused" : "wait" }));
    } catch { this.queue = []; }
    this.rebind();
  }
}
