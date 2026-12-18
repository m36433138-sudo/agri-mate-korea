export type Catalog = {
  catalog_edition?: string | null;
  serial_start?: string | null;
  serial_end?: string | null;
};

export function catalogLabel(d: Catalog) {
  return [d.catalog_edition, d.serial_start && `${d.serial_start} ~ ${d.serial_end}`].filter(Boolean).join(" · ");
}

export function sameEdition(a: Catalog, b: Catalog) {
  return (a.catalog_edition ?? "") === (b.catalog_edition ?? "")
    && (a.serial_start ?? "") === (b.serial_start ?? "")
    && (a.serial_end ?? "") === (b.serial_end ?? "");
}

// 존디어 등은 접두부와 자릿수까지 같은 범위만 비교한다. 다른 시리즈의 같은 뒷번호를 섞지 않는다.
export function serialInRange(serial: string, { serial_start: start, serial_end: end }: Catalog) {
  const value = serial.trim().toUpperCase();
  if (!start || !end || ![value, start, end].every(s => /^[A-Z0-9-]{0,39}\d$/.test(s))) return false;
  const prefix = (s: string) => s.replace(/\d+$/, "");
  return start.length === value.length && end.length === value.length
    && prefix(start) === prefix(value) && prefix(end) === prefix(value)
    && start <= value && value <= end;
}

export function seriesLabel(model?: string | null) {
  const series = model?.toUpperCase().split(/\s*[/,·]\s*/).map(name => {
    const m = name.match(/^(?:YT|EG)\d+(AR|A|R)?$/);
    return m ? m[1] || "기본" : "";
  });
  if (!series?.[0] || new Set(series).size !== 1) return "";
  return ({ A: "A · 변경형", AR: "AR · 변경형 자율주행", R: "R · 자율주행" } as Record<string, string>)[series[0]] ?? "기본형";
}
