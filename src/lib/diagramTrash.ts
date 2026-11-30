/**
 * 부품 도면 휴지통: 지운 도면은 diagram_trash 에 부품 상자·다른 도면에서 오는 연결·견적 연결까지 함께 보관되고
 * restore_diagram 으로 그대로 되살린다. 완전 삭제(purge_diagram)는 관리자만, 그때만 사진 파일을 지운다.
 */

export type DiagramTrashRow = {
  id: string;
  diagram_id: string;
  title: string | null;
  model_name: string | null;
  kind: string | null;
  image_path: string | null;
  hotspots: unknown[] | null;
  inbound: unknown[] | null;
  estimate_items: string[] | null;
  deleted_by_name: string | null;
  deleted_at: string;
};

/** 「부품 상자 12개 · 다른 도면 연결 2개 · 견적 1줄」 */
export function trashDetail(r: Pick<DiagramTrashRow, "hotspots" | "inbound" | "estimate_items">): string {
  const parts: string[] = [];
  const h = r.hotspots?.length ?? 0;
  const i = r.inbound?.length ?? 0;
  const e = r.estimate_items?.length ?? 0;
  if (h) parts.push(`부품 상자 ${h}개`);
  if (i) parts.push(`다른 도면 연결 ${i}개`);
  if (e) parts.push(`견적 ${e}줄`);
  return parts.join(" · ") || "부품 상자 없음";
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, "");

/** 도면 이름·기종·지운 사람으로 찾기 */
export function filterTrash<T extends Pick<DiagramTrashRow, "title" | "model_name" | "deleted_by_name">>(rows: T[], q: string): T[] {
  const k = norm(q);
  if (!k) return rows;
  return rows.filter((r) => norm(r.title).includes(k) || norm(r.model_name).includes(k) || norm(r.deleted_by_name).includes(k));
}

/** 완전 삭제 뒤 버킷에서 지울 파일 (앱에 들어 있는 사진 "/…" 은 건드리지 않는다) */
export function storagePathsToRemove(path: string | null | undefined): string[] {
  if (!path || path.startsWith("/")) return [];
  return [path, `thumbs/${path}`];
}

/** 「오늘 14:05」 「어제」 「3일 전」 「2026-10-02」 */
export function deletedAgo(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const kst = (x: Date) => new Date(x.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
  const diff = day(kst(now)) - day(kst(d));
  if (diff <= 0) return `오늘 ${new Date(d.getTime() + 9 * 3600_000).toISOString().slice(11, 16)}`;
  if (diff === 1) return "어제";
  if (diff < 30) return `${diff}일 전`;
  return kst(d);
}
