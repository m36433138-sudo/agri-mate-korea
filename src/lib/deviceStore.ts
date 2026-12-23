/**
 * 기기 저장소(IndexedDB) 한 칸짜리 보관함. localStorage(약 5MB)에 안 들어가는 큰 목록용.
 * 못 쓰는 환경(비공개 창, 저장 공간 부족)이나 답이 없는 경우엔 없는 것으로 보고 넘어간다.
 */
const DB = "agrimate";
const STORE = "kv";
const LIMIT = 2000;

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
    req.onblocked = () => no(new Error("blocked"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  const job = (async () => {
    const db = await open();
    try {
      return await new Promise<T>((ok, no) => {
        const tx = db.transaction(STORE, mode);
        const req = work(tx.objectStore(STORE));
        tx.oncomplete = () => ok(req.result);
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    } finally { db.close(); }
  })();
  try {
    return await Promise.race([job, new Promise<undefined>((ok) => setTimeout(() => ok(undefined), LIMIT))]);
  } catch { return undefined; }
}

export const readDevice = (key: string) => run<unknown>("readonly", (s) => s.get(key));
export const writeDevice = (key: string, value: unknown) => run("readwrite", (s) => s.put(value, key));
