import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/callRpc";
import { shrinkPhoto } from "@/lib/partHolds";
import { isPdf } from "@/lib/receiptFile";
import type { CompanyDoc, DocFile, DocTemplate, DocsHome, HrMove, HrPapers, NewFile, PrivacyHome, PrivacyRow, SafetyHome, SafetySession, SignedDoc, SignedRow } from "@/lib/documents";

export const DOCS_KEY = ["docs"] as const;
const BUCKET = "company-docs", MAX = 20 * 1024 * 1024;

export const invalidateDocs = (qc: QueryClient) => { for (const k of [DOCS_KEY, ["due"], ["flow"], ["hr-employees"]]) void qc.invalidateQueries({ queryKey: k }); };
const fresh = { staleTime: 0, refetchOnMount: "always" as const };

export const useDocsHome = (enabled = true) => useQuery({ queryKey: [...DOCS_KEY, "home"], enabled, staleTime: 30_000, queryFn: () => callRpc<DocsHome>("documents_home") });
export type DocLog = { action: string; detail: string | null; by: string | null; at: string };
export const useCompanyDoc = (id: string | null) => useQuery({ queryKey: [...DOCS_KEY, "doc", id], enabled: !!id, ...fresh, retry: false, queryFn: () => callRpc<{ doc: CompanyDoc; files: DocFile[]; log: DocLog[] }>("open_company_document", { p_id: id }) });
export const useTemplates = (all = false) => useQuery({ queryKey: [...DOCS_KEY, "templates", all], staleTime: 5 * 60_000, queryFn: () => callRpc<DocTemplate[]>("doc_templates_list", { p_all: all }) });
export const useSignedList = (p: Record<string, string | number | undefined>, enabled = true) => useQuery({ queryKey: [...DOCS_KEY, "signed", p], enabled, staleTime: 15_000, queryFn: () => callRpc<SignedRow[]>("signed_docs_list", { p }) });
export const useSignedDoc = (id: string | null) => useQuery({ queryKey: [...DOCS_KEY, "signed-doc", id], enabled: !!id, ...fresh, refetchOnWindowFocus: false, retry: false, queryFn: () => callRpc<SignedDoc>("signed_doc", { p_id: id }) });
export const useHrPapers = () => useQuery({ queryKey: [...DOCS_KEY, "papers"], staleTime: 15_000, queryFn: () => callRpc<HrPapers>("hr_papers") });
export const useHrMove = (id: string | null) => useQuery({ queryKey: [...DOCS_KEY, "move", id], enabled: !!id, ...fresh, queryFn: () => callRpc<HrMove>("hr_move", { p_id: id }) });
export const useSafetyHome = (year: number | null) => useQuery({ queryKey: [...DOCS_KEY, "safety", year], staleTime: 15_000, queryFn: () => callRpc<SafetyHome>("safety_home", { p_year: year }) });
export const useSafetySession = (id: string | null) => useQuery({ queryKey: [...DOCS_KEY, "lesson", id], enabled: !!id, ...fresh, queryFn: () => callRpc<SafetySession>("safety_session", { p_id: id }) });
export type MyDocs = {
  linked: boolean; signed: { id: string; title: string; status: SignedRow["status"]; signed_at: string | null; created_at: string; doc_no: string | null; practice: boolean; paper_only: boolean }[]; docs: CompanyDoc[];
  lessons: { id: string; kind: string; topic: string; points: string | null; held_on: string; minutes: number; teacher: string | null; signed_at: string | null }[];
};
export const useMyDocs = () => useQuery({ queryKey: [...DOCS_KEY, "mine"], ...fresh, queryFn: () => callRpc<MyDocs>("my_docs") });
export const usePrivacy = () => useQuery({ queryKey: [...DOCS_KEY, "privacy"], ...fresh, queryFn: () => callRpc<PrivacyHome>("privacy_home") });
export const usePrivacyRows = (item: string) => useQuery({ queryKey: [...DOCS_KEY, "privacy", item], ...fresh, queryFn: () => callRpc<PrivacyRow[]>("privacy_list", { p_item: item }) });

/** 저장 함수 하나를 부르고 문서 화면을 새로 읽는다. 거절되면 서버가 한 말을 그대로 보여 준다 */
export function useDocCall<T = { id: string }>(name: string, opt: { ok?: string; quiet?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: Record<string, unknown>) => callRpc<T>(name, args),
    onSuccess: () => { invalidateDocs(qc); if (opt.ok) toast.success(opt.ok); },
    onError: (e: Error) => { if (!opt.quiet) toast.error("저장하지 못했어요", { description: e.message }); },
  });
}

/** 저장하기 전에 먼저 올린다. 하나라도 실패하면 올린 것을 거둔다 */
export async function putFiles(lead: "d" | "s" | "t", id: string, files: File[], onOne?: (done: number) => void): Promise<NewFile[]> {
  const out: NewFile[] = [];
  try {
    for (const f of files) {
      const pdf = isPdf(f);
      if (!pdf && !f.type.startsWith("image/")) throw new Error(`${f.name}: 사진이나 PDF만 올릴 수 있어요`);
      let blob: Blob = f;
      if (!pdf) { try { blob = await shrinkPhoto(f, 2200); } catch { throw new Error(`${f.name}: 이 사진은 읽을 수 없어요. 다시 찍어 주세요`); } }
      if (blob.size > MAX) throw new Error(`${f.name}: 20MB보다 커요. 나눠서 올려 주세요`);
      const path = `${lead}/${id}/${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`, mime = pdf ? "application/pdf" : "image/jpeg";
      const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: mime });
      if (up.error) throw new Error(`파일을 올리지 못했어요: ${up.error.message}`);
      out.push({ path, name: f.name, mime, size: blob.size });
      onOne?.(out.length);
    }
    return out;
  } catch (e) { await dropFiles(out.map((f) => f.path)); throw e; }
}
/** 줄이 지워진 뒤 남은 파일을 지운다. 못 지운 것은 「개인정보 정리 › 주인 없는 파일」 에 다시 나온다 */
export async function dropFiles(paths: string[] | undefined | null): Promise<boolean> {
  let ok = true;
  for (let i = 0; i < (paths?.length ?? 0); i += 100) { const r = await supabase.storage.from(BUCKET).remove(paths!.slice(i, i + 100)); if (r.error) ok = false; }
  return ok;
}
/** 5분만 열리는 주소 */
export const useFileUrls = (files: DocFile[] | undefined) => {
  const paths = (files ?? []).map((f) => f.path);
  return useQuery({ queryKey: [...DOCS_KEY, "urls", paths], enabled: paths.length > 0, staleTime: 4 * 60_000, gcTime: 4 * 60_000, queryFn: async () => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 300);
    if (error) throw new Error(error.message);
    return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
  } });
};
