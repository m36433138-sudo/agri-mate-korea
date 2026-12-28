import { useState, useEffect, useMemo } from "react";
import { isRoughFarFix } from "@/lib/onsiteRoute";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useBaseMap } from "@/hooks/useBaseMap";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Clock, User, LogIn, LogOut, RefreshCw, Calendar } from "lucide-react";
import { PageHeader } from "@/components/page/PageParts";
import { nameColor, nameColors } from "@/lib/nameColor";
import { fetchAllRows } from "@/lib/pagination";

// DB 에는 clock_in / clock_out 으로 남아 있다 (아주 옛 기록은 한글)
const isIn = (action: string) => action === "출근" || action === "clock_in";

interface LocationRecord {
  id: string;
  technician_name: string;
  action: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  created_at: string;
}

function useLocationHistory(techFilter: string, dateFrom: string, dateTo: string) {
  return useQuery({
    queryKey: ["location-history", techFilter, dateFrom, dateTo],
    queryFn: async () => {
      let query = supabase
        .from("technician_locations")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);

      if (techFilter && techFilter !== "all") {
        query = query.eq("technician_name", techFilter);
      }
      if (dateFrom) {
        query = query.gte("created_at", `${dateFrom}T00:00:00+09:00`);
      }
      if (dateTo) {
        query = query.lte("created_at", `${dateTo}T23:59:59.999+09:00`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as LocationRecord[];
    },
  });
}

/** 고를 사람: 기록에 남아 있는 이름 (이름을 코드에 적지 않는다) */
function useLocationNames() {
  return useQuery({
    queryKey: ["location-history", "names"], staleTime: 10 * 60_000,
    queryFn: async () => {
      const rows = await fetchAllRows<{ technician_name: string }>((a, b) => supabase.from("technician_locations").select("technician_name").order("id").range(a, b));
      return [...new Set(rows.map((r) => r.technician_name))].sort((a, b) => a.localeCompare(b, "ko"));
    },
  });
}

function formatDateTime(dateStr: string) {
  return new Date(dateStr).toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Seoul",
  });
}

function createMarkerIcon(color: string, clockIn: boolean) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34" viewBox="0 0 24 34">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 9 12 22 12 22s12-13 12-22C24 5.37 18.63 0 12 0z" fill="${color}" stroke="white" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5" fill="white"/>
    ${clockIn ? '<circle cx="12" cy="12" r="2.5" fill="#22c55e"/>' : '<circle cx="12" cy="12" r="2.5" fill="#ef4444"/>'}
  </svg>`;
  return svg;
}

function HistoryMap({ records, colors }: { records: LocationRecord[]; colors: Map<string, string> }) {
  const [mapRef, map] = useBaseMap({ lat: 34.98, lng: 126.91 }, 10);

  useEffect(() => {
    if (!map) return;
    map.clear();
    // PC 출근은 인터넷 회선 위치(대개 서울)라 지도에 찍지 않는다 (표에는 「PC 위치」로 남김)
    const onMap = records.filter((r) => !isRoughFarFix({ lat: r.latitude, lng: r.longitude, accuracy: r.accuracy }));
    onMap.forEach((rec) => {
      const color = colors.get(rec.technician_name) ?? nameColor(rec.technician_name);
      map.marker({ lat: rec.latitude, lng: rec.longitude }, {
        html: createMarkerIcon(color, isIn(rec.action)), size: [24, 34], anchor: [12, 34],
        popup: `<div style="font-size:12px;line-height:1.5">
          <strong>${rec.technician_name}</strong><br/>
          ${isIn(rec.action) ? "출근" : "퇴근"}<br/>
          ${formatDateTime(rec.created_at)}
          ${rec.accuracy ? `<br/>정확도: ±${Math.round(rec.accuracy)}m` : ""}
        </div>`,
      });
    });
    if (onMap.length) map.fit(onMap.map((r) => ({ lat: r.latitude, lng: r.longitude })), 14);
  }, [map, records, colors]);

  return <div ref={mapRef} className="h-[400px] w-full rounded-lg" />;
}

export default function LocationHistory() {
  const [techFilter, setTechFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const { data: records, isLoading, refetch } = useLocationHistory(techFilter, dateFrom, dateTo);

  const { data: names = [] } = useLocationNames();
  const colors = useMemo(() => nameColors([...names, ...(records ?? []).map((r) => r.technician_name)]), [names, records]);

  const stats = useMemo(() => {
    if (!records) return { total: 0, clockIn: 0, clockOut: 0, techCount: 0 };
    return {
      total: records.length,
      clockIn: records.filter((r) => isIn(r.action)).length,
      clockOut: records.filter((r) => !isIn(r.action)).length,
      techCount: new Set(records.map((r) => r.technician_name)).size,
    };
  }, [records]);

  return (
    <div className="space-y-4">
      <PageHeader title="위치 이력" sub="앱의 출근·퇴근 버튼을 쓰던 때 남은 위치예요. 버튼을 없애서 새로 쌓이지 않아요" actions={
        <Button variant="outline" className="h-11 w-11 rounded-xl bg-card p-0" onClick={() => refetch()} disabled={isLoading} aria-label="새로고침" title="새로고침"><RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} /></Button>
      } />

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-4 items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">기사</label>
              <Select value={techFilter} onValueChange={setTechFilter}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue placeholder="전체" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">전체</SelectItem>
                  {names.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                <Calendar className="h-3 w-3" /> 시작일
              </label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-[160px]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                <Calendar className="h-3 w-3" /> 종료일
              </label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-[160px]"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "총 기록", value: stats.total, icon: Clock, color: "text-primary" },
          { label: "출근", value: stats.clockIn, icon: LogIn, color: "text-emerald-600" },
          { label: "퇴근", value: stats.clockOut, icon: LogOut, color: "text-rose-600" },
          { label: "기사 수", value: stats.techCount, icon: User, color: "text-primary" },
        ].map((s) => (
          <Card key={s.label}>
            <CardContent className="p-4 flex items-center gap-3">
              <s.icon className={`h-5 w-5 ${s.color}`} />
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="text-xl font-bold">{s.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Map */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">지도</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-hidden rounded-b-lg">
          {isLoading ? (
            <Skeleton className="h-[400px] w-full" />
          ) : (
            <HistoryMap records={records || []} colors={colors} />
          )}
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">상세 기록</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-3 font-medium">기사명</th>
                    <th className="text-left py-2 px-3 font-medium">구분</th>
                    <th className="text-left py-2 px-3 font-medium">일시</th>
                    <th className="text-right py-2 px-3 font-medium">위도</th>
                    <th className="text-right py-2 px-3 font-medium">경도</th>
                    <th className="text-right py-2 px-3 font-medium">정확도</th>
                  </tr>
                </thead>
                <tbody>
                  {records && records.length > 0 ? (
                    records.map((r) => (
                      <tr key={r.id} className="border-b hover:bg-muted/50">
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ backgroundColor: colors.get(r.technician_name) ?? nameColor(r.technician_name) }}
                            />
                            {r.technician_name}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <Badge variant={isIn(r.action) ? "default" : "secondary"}>
                            {isIn(r.action) ? (
                              <><LogIn className="h-3 w-3 mr-1" />출근</>
                            ) : (
                              <><LogOut className="h-3 w-3 mr-1" />퇴근</>
                            )}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 font-mono text-xs">{formatDateTime(r.created_at)}</td>
                        <td className="py-2 px-3 text-right font-mono text-xs">{r.latitude.toFixed(5)}</td>
                        <td className="py-2 px-3 text-right font-mono text-xs">{r.longitude.toFixed(5)}</td>
                        <td className="py-2 px-3 text-right font-mono text-xs">
                          {isRoughFarFix({ lat: r.latitude, lng: r.longitude, accuracy: r.accuracy }) ? "PC 위치(부정확)" : r.accuracy ? `±${Math.round(r.accuracy)}m` : "-"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground">
                        {dateFrom || dateTo || techFilter !== "all" ? "이 조건에 맞는 기록이 없어요. 날짜를 비우면 최근 500건이 보여요" : "남아 있는 기록이 없어요"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
