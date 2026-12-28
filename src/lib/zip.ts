/**
 * 작은 zip 만들기 (엑셀 파일은 xml 여러 개를 묶은 zip). 새 라이브러리 없이 쓴다.
 * 브라우저가 압축(CompressionStream)을 할 줄 알면 줄이고, 못 하면 그대로 담는다 — 둘 다 올바른 zip 이다.
 */
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate-raw");
    const w = cs.writable.getWriter();
    void w.write(data as BufferSource).catch(() => undefined);
    void w.close().catch(() => undefined);
    const out: Uint8Array[] = [];
    const r = cs.readable.getReader();
    for (;;) { const { done, value } = await r.read(); if (done) break; out.push(value); }
    return join(out);
  } catch { return null; }
}

function join(list: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) { all.set(b, at); at += b.length; }
  return all;
}

/** text 나 data(이미 만든 파일) 가운데 하나 */
export type ZipEntry = { path: string; text: string } | { path: string; data: Uint8Array };

/** path 에 한글이 있으면 그 파일에 UTF-8 이름 표시를 켠다 (영문 이름의 결과는 예전과 같다). store: 압축하지 않기 */
export async function makeZip(files: ZipEntry[], opts: { store?: boolean; date?: Date } = {}): Promise<Uint8Array> {
  const enc = new TextEncoder(), d = opts.date ?? new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const day = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const body: Uint8Array[] = [], dir: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = enc.encode(f.path), raw = "data" in f ? f.data : enc.encode(f.text), utf8 = name.length === f.path.length ? 0 : 0x0800;
    const small = opts.store ? null : await deflate(raw);
    const data = small && small.length < raw.length ? small : raw;
    const head = (sig: number, central: boolean) => {
      const b = new Uint8Array(central ? 46 : 30), v = new DataView(b.buffer);
      let p = 0;
      const u16 = (n: number) => { v.setUint16(p, n, true); p += 2; }, u32 = (n: number) => { v.setUint32(p, n, true); p += 4; };
      u32(sig); if (central) u16(20); u16(20); u16(utf8); u16(data === raw ? 0 : 8); u16(time); u16(day); u32(crc32(raw)); u32(data.length); u32(raw.length); u16(name.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(at); }
      return b;
    };
    dir.push(head(0x02014b50, true), name);
    const local = head(0x04034b50, false);
    body.push(local, name, data);
    at += local.length + name.length + data.length;
  }
  const dirSize = dir.reduce((n, b) => n + b.length, 0);
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, dirSize, true); v.setUint32(16, at, true);
  return join([...body, ...dir, end]);
}
