import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { useUserRole } from "@/hooks/useUserRole";
import { usePartErrorCodes } from "./serviceNoteData";

const FIRST = 5;

/** 이 부품이 원인일 수 있는 에러코드들: 누르면 에러코드 화면에서 그 코드가 열린다 */
export function PartErrorCodes({ code }: { code: string }) {
  const allowed = useUserRole().hasPermission("view_error_codes"), rows = usePartErrorCodes(code, allowed);
  const [more, setMore] = useState(false);
  if (!rows?.length) return null;
  return (
    <section className="rounded-xl border bg-card" aria-label="이 부품 에러코드">
      <h3 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" /> 이 부품 에러코드 {rows.length}개</h3>
      <ul className="divide-y border-t">
        {(more ? rows : rows.slice(0, FIRST)).map((r) => (
          <li key={r.id}>
            <Link to={`/error-codes?code=${r.id}`} className="flex min-h-[2.75rem] items-center gap-2 px-3 py-2 hover:bg-muted/50">
              <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                <b className="mr-1.5 font-mono">{r.code}</b>{r.part || r.symptom}
                <span className="block truncate text-xs text-muted-foreground">{r.series}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > FIRST && <button type="button" className="h-11 w-full border-t text-sm font-medium text-primary" onClick={() => setMore((v) => !v)}>{more ? "접기" : `${rows.length - FIRST}개 더 보기`}</button>}
    </section>
  );
}
