import { useState } from "react";
import { Input } from "@/components/ui/input";
import { changes, compareProduction, thresholdLabel, type CatalogRow } from "@/lib/yanmarCatalog";

export function ModelUsagePanel({ rows, code, onSelect }: {
  rows: CatalogRow[]; code: string; onSelect?: (row: CatalogRow) => void;
}) {
  const [model, setModel] = useState("");
  const [serial, setSerial] = useState("");
  const [month, setMonth] = useState("");
  if (!rows.length) return null;
  const columns = rows[0].data.models;
  const active = columns.find(m => m.model === model)?.model;
  const conditions = rows.flatMap(r => r.data.models.filter(m => m.model === active && m.from));
  return (
    <section className="my-3 space-y-2 rounded-xl border p-3 text-xs text-left">
      <h3 className="font-semibold text-sm">모델별 소요 수량 · 설계 변경</h3>
      <div className="flex flex-wrap gap-1">
        {columns.map(m => (
          <button key={m.key} type="button" aria-pressed={active === m.model}
            onClick={() => { setModel(active === m.model ? "" : m.model); setSerial(""); setMonth(""); }}
            className={`rounded-lg border px-2 py-2 ${active === m.model ? "bg-primary text-primary-foreground" : "bg-background"}`}>
            ({m.key}) {m.model}
          </button>
        ))}
      </div>
      {!active && rows.some(r => r.data.models.some(m => m.from)) && <p className="text-muted-foreground">모델을 누르면 생산 연월이나 제조번호와 비교할 수 있어요.</p>}
      {conditions.some(m => m.from?.startsWith("F")) &&
        <label className="block">제조번호 (끝 6자리 비교)
          <Input placeholder="제조번호 또는 끝 6자리" value={serial} onChange={e => setSerial(e.target.value)} autoComplete="off" />
        </label>}
      {conditions.some(m => m.from?.startsWith("*")) &&
        <label className="block">생산 연월<Input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>}
      {rows.map(({ code: item, data }, i) => (
        <div key={i} className={`rounded-lg p-2 space-y-1.5 ${item === code ? "bg-primary/10" : "bg-muted/60"}`}>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
            <strong>{data.no}번 {data.no.includes("-") ? "변경품" : ""}</strong>
            {onSelect && code !== item ?
              <button type="button" className="font-mono font-semibold text-primary underline py-1" onClick={() => onSelect(rows[i])}>{item} 보기</button>
              : <span className="font-mono font-semibold">{item}</span>}
          </div>
          {data.parent && <p className="text-muted-foreground">{data.parent.no}번 묶음 부품 <span className="font-mono">{data.parent.code}</span>에 들어 있는 부품이에요.</p>}
          {data.change && <p className={`font-semibold ${["S", "Z", "F"].includes(data.change) ? "text-destructive" : "text-foreground"}`}>
            {data.change} · {changes[data.change] ?? "원본 기호 확인"}
          </p>}
          {data.models.filter(m => !active || m.model === active).map(m => {
            const result = active && m.from && compareProduction(m.from, serial, month);
            return <div key={m.key} className="border-t border-foreground/10 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span>({m.key}) {m.model}</span><strong>{m.qty == null ? "—" : `${m.qty}개`}</strong>
              </div>
              {m.from && <p className="mt-0.5 break-words">{thresholdLabel(m.from)} {result && <strong className="text-primary"> · {result}</strong>}</p>}
            </div>;
          })}
          {(data.remark || data.change === "F") && <p className="leading-relaxed break-words">
            비고 {data.detail || `${data.remark ?? ""} · 원본 도면에서 확인해 주세요.`}
          </p>}
        </div>
      ))}
      <p className="text-muted-foreground">— 는 수량 표기가 없는 칸이에요. 생산 기준과 교체 호환 여부는 따로 확인해 주세요.</p>
    </section>
  );
}
