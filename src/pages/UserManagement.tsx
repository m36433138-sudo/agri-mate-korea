import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Search, Plus, Settings, Shield, ShieldCheck, User, Briefcase, Wrench, ClipboardList, Pencil, Trash2, Calendar, MapPin, Phone, Banknote, Link2, UserPlus, Unlink } from "lucide-react";
import type { AppRole } from "@/hooks/useUserRole";
import type { Customer } from "@/types/database";
import { PERMISSION_GROUPS, PERMISSION_LABELS, PERMISSION_PRESETS, ALL_PERMISSIONS, STAFF_SHARED_PERMISSIONS, RISK_LABEL, riskSummary, type PermissionRisk } from "@/lib/permissions";
import RemoveEmployeeDialog from "@/components/users/RemoveEmployeeDialog";
import PermissionOverview, { RiskBadge, RISK_TONE } from "@/components/users/PermissionOverview";
import { PageHeader, SectionNav } from "@/components/page/PageParts";
import { USER_SECTIONS, validTab } from "@/lib/sectionTabs";
import { todayKst } from "@/lib/kstDate";

type TeamType = "영업팀" | "기사팀" | "사무팀";

const ROLE_ICONS: Record<string, typeof Shield> = {
  admin: ShieldCheck,
  employee: Shield,
  customer: User,
};

const TEAM_CONFIG: Record<TeamType, { color: string; bg: string; icon: typeof Briefcase }> = {
  영업팀: { color: "text-blue-700", bg: "bg-blue-50 dark:bg-blue-500/15", icon: Briefcase },
  기사팀: { color: "text-orange-700", bg: "bg-orange-50 dark:bg-orange-500/15", icon: Wrench },
  사무팀: { color: "text-purple-700", bg: "bg-purple-50 dark:bg-purple-500/15", icon: ClipboardList },
};


// ─── 직원 타입 ───────────────────────────────────────────────
type Employee = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  resident_number: string | null;
  team: string | null;
  position: string | null;
  salary: number | null;
  join_date: string | null;
  notes: string | null;
  user_id: string | null;
  created_at: string;
  is_active?: boolean;
  resigned_at?: string | null;
};

// ─── 메인 컴포넌트 ────────────────────────────────────────────
export default function UserManagement() {
  const [params, setParams] = useSearchParams();
  const tab = validTab(USER_SECTIONS, params.get("tab"));
  const [overviewPerm, setOverviewPerm] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <PageHeader title="사용자 관리" sub="로그인 계정과 직원 정보를 잇고, 메뉴마다 볼 수 있는 사람을 정해요" />
      <SectionNav label="사용자 관리 화면" groups={USER_SECTIONS} value={tab} onChange={(v) => setParams(v === "accounts" ? {} : { tab: v }, { replace: true })} />
      {tab === "employees" ? <EmployeesTab /> : tab === "overview" ? <PermissionOverview onOpen={setOverviewPerm} /> : <AccountsTab />}
      {overviewPerm && <PermissionsDialog employeeId={overviewPerm} onClose={() => setOverviewPerm(null)} />}
    </div>
  );
}

// ─── 계정 관리 탭 ─────────────────────────────────────────────
function AccountsTab() {
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [permOpen, setPermOpen] = useState<string | null>(null);
  const [linkEmployeeFor, setLinkEmployeeFor] = useState<string | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  // 사용자 목록 + 연동 직원 정보
  const { data: users, isLoading } = useQuery({
    queryKey: ["all-users"],
    queryFn: async () => {
      const { data: profiles, error } = await supabase
        .from("profiles").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      const { data: roles } = await supabase.from("user_roles").select("user_id, role");
      const roleMap: Record<string, string> = {};
      roles?.forEach((r: any) => { roleMap[r.user_id] = r.role; });
      // 직원 연동 정보
      const { data: employees } = await supabase.from("employees").select("id, name, team, user_id").not("user_id", "is", null);
      const empByUserId: Record<string, { id: string; name: string; team: string | null }> = {};
      employees?.forEach((e: any) => { if (e.user_id) empByUserId[e.user_id] = e; });
      return profiles.map((p: any) => ({
        ...p,
        role: roleMap[p.id] || "customer",
        linkedEmployee: empByUserId[p.id] || null,
      }));
    },
  });

  const changeRoleMutation = useMutation({
    mutationFn: async ({ userId, newRole }: { userId: string; newRole: AppRole }) => {
      await supabase.from("user_roles").delete().eq("user_id", userId);
      const { error } = await supabase.from("user_roles").insert({ user_id: userId, role: newRole });
      if (error) throw error;
      if (newRole === "employee") {
        const { data: existing } = await supabase.from("employee_permissions").select("id").eq("employee_id", userId);
        if (!existing || existing.length === 0) {
          await supabase.from("employee_permissions").insert(
            Object.keys(PERMISSION_LABELS).map(key => ({ employee_id: userId, permission_key: key, is_allowed: false }))
          );
        }
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["all-users"] }); qc.invalidateQueries({ queryKey: ["permission-overview"] }); toast({ title: "역할이 변경되었습니다." }); },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const changeTeamMutation = useMutation({
    mutationFn: async ({ userId, team }: { userId: string; team: string | null }) => {
      const { error } = await supabase.from("profiles").update({ team }).eq("id", userId);
      if (error) throw error;
      // 연동된 직원 레코드 팀도 동기화
      const { data: emp } = await supabase.from("employees").select("id").eq("user_id", userId).maybeSingle();
      if (emp) {
        await supabase.from("employees").update({ team }).eq("id", emp.id);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["all-users"] });
      qc.invalidateQueries({ queryKey: ["employees"] });
      toast({ title: "팀이 변경되었습니다." });
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  // 직원 연동 해제
  const unlinkMutation = useMutation({
    mutationFn: async ({ userId }: { userId: string }) => {
      const { error } = await supabase.from("employees").update({ user_id: null }).eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["all-users"] });
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["unlinked-employees"] });
      toast({ title: "직원 연동이 해제되었습니다." });
    },
    onError: (e: any) => toast({ title: "연동을 풀지 못했어요", description: e.message, variant: "destructive" }),
  });

  const filtered = users?.filter((u: any) => {
    const s = search.toLowerCase();
    return u.display_name?.toLowerCase().includes(s) || u.email?.toLowerCase().includes(s) || u.phone?.includes(s) || u.team?.includes(s);
  });

  const teamStats = {
    영업팀: users?.filter((u: any) => u.team === "영업팀").length ?? 0,
    기사팀: users?.filter((u: any) => u.team === "기사팀").length ?? 0,
    사무팀: users?.filter((u: any) => u.team === "사무팀").length ?? 0,
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">전체 {users?.length ?? 0}명</p>
        <Button onClick={() => setCreateOpen(true)} className="h-11 rounded-xl px-5">
          <Plus className="h-4 w-4" /> 계정 생성
        </Button>
      </div>

      {!isLoading && (
        <div className="grid grid-cols-3 gap-3">
          {(Object.entries(TEAM_CONFIG) as [TeamType, typeof TEAM_CONFIG[TeamType]][]).map(([team, cfg]) => {
            const Icon = cfg.icon;
            return (
              <Card key={team}>
                <CardContent className="p-3 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${cfg.bg} shrink-0`}>
                    <Icon className={`h-4 w-4 ${cfg.color}`} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{team}</p>
                    <p className="text-xl font-bold tabular-nums">{teamStats[team]}명</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div className="relative max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input placeholder="이름, 이메일, 팀 검색..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
      </div>

      {isLoading ? (
        <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left p-3 font-medium text-muted-foreground">이름</th>
                  <th className="text-left p-3 font-medium text-muted-foreground">이메일</th>
                  <th className="text-left p-3 font-medium text-muted-foreground hidden sm:table-cell">연락처</th>
                  <th className="text-left p-3 font-medium text-muted-foreground">팀</th>
                  <th className="text-left p-3 font-medium text-muted-foreground">역할</th>
                  <th className="text-left p-3 font-medium text-muted-foreground hidden md:table-cell">직원연동</th>
                  <th className="text-right p-3 font-medium text-muted-foreground">설정</th>
                </tr>
              </thead>
              <tbody>
                {filtered?.map((u: any) => {
                  const RoleIcon = ROLE_ICONS[u.role] || User;
                  return (
                    <tr key={u.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                      <td className="p-3 font-medium">{u.display_name || "-"}</td>
                      <td className="p-3 text-muted-foreground text-xs">{u.email || "-"}</td>
                      <td className="p-3 text-muted-foreground hidden sm:table-cell">{u.phone || "-"}</td>
                      <td className="p-3">
                        {u.role === "employee" ? (
                          <Select value={u.team || "__none__"} onValueChange={v => changeTeamMutation.mutate({ userId: u.id, team: v === "__none__" ? null : v })}>
                            <SelectTrigger className="w-[110px] h-8 text-xs"><SelectValue placeholder="팀 없음" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">팀 없음</SelectItem>
                              <SelectItem value="영업팀">영업팀</SelectItem>
                              <SelectItem value="기사팀">기사팀</SelectItem>
                              <SelectItem value="사무팀">사무팀</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : <span className="text-xs text-muted-foreground">-</span>}
                      </td>
                      <td className="p-3">
                        <Select value={u.role} onValueChange={v => {
                          // 역할은 잘못 누르면 큰일이라 한 번 더 묻는다
                          const who = u.linkedEmployee?.name || u.display_name || "이 계정";
                          const msg = v === "admin" ? `${who}님을 관리자로 바꿀까요?\n관리자는 모든 권한이 있어요 (삭제·돈·개인정보·권한 바꾸기까지).`
                            : v === "customer" ? `${who}님을 고객 계정으로 바꿀까요?\n직원 메뉴를 더 이상 못 써요.`
                            : `${who}님을 직원으로 바꿀까요?\n권한은 「권한」에서 따로 켜야 해요.`;
                          if (window.confirm(msg)) changeRoleMutation.mutate({ userId: u.id, newRole: v as AppRole });
                        }}>
                          <SelectTrigger className="w-[100px] h-8 text-xs">
                            <div className="flex items-center gap-1.5"><RoleIcon className="h-3.5 w-3.5" /><SelectValue /></div>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">관리자</SelectItem>
                            <SelectItem value="employee">직원</SelectItem>
                            <SelectItem value="customer">고객</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="p-3 hidden md:table-cell">
                        {u.role === "employee" && (
                          u.linkedEmployee ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] flex items-center gap-0.5 text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-500/15 px-1.5 py-0.5 rounded-md">
                                <Link2 className="h-3 w-3" /> {u.linkedEmployee.name}
                              </span>
                              <button
                                className="text-muted-foreground hover:text-destructive transition-colors"
                                title="연동 해제"
                                onClick={() => { if (confirm(`${u.linkedEmployee.name} 직원 연동을 해제하시겠습니까?`)) unlinkMutation.mutate({ userId: u.id }); }}
                              >
                                <Unlink className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={() => setLinkEmployeeFor(u.id)}>
                              <Link2 className="h-3 w-3 mr-1" /> 연동
                            </Button>
                          )
                        )}
                      </td>
                      <td className="p-3 text-right">
                        {u.role === "employee" && (
                          <Button variant="ghost" size="sm" onClick={() => setPermOpen(u.id)}>
                            <Settings className="h-4 w-4 mr-1" /> 권한
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <CreateAccountDialog open={createOpen} onOpenChange={setCreateOpen} />
      {permOpen && <PermissionsDialog employeeId={permOpen} onClose={() => setPermOpen(null)} />}
      {linkEmployeeFor && <LinkEmployeeDialog userId={linkEmployeeFor} onClose={() => setLinkEmployeeFor(null)} />}
    </div>
  );
}

// ─── 직원 연동 다이얼로그 ─────────────────────────────────────
function LinkEmployeeDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selectedEmpId, setSelectedEmpId] = useState("");

  const { data: unlinkedEmployees } = useQuery({
    queryKey: ["unlinked-employees"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*").is("user_id", null).order("name");
      if (error) throw error;
      return data as Employee[];
    },
  });

  const linkMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmpId) throw new Error("직원을 선택하세요.");
      const emp = unlinkedEmployees?.find(e => e.id === selectedEmpId);
      // 직원 레코드에 user_id 연결
      const { error } = await supabase.from("employees").update({ user_id: userId }).eq("id", selectedEmpId);
      if (error) throw error;
      // 프로필 팀 동기화
      if (emp?.team) {
        await supabase.from("profiles").update({ team: emp.team }).eq("id", userId);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["all-users"] });
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["unlinked-employees"] });
      toast({ title: "직원이 연동되었습니다." });
      onClose();
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>직원 레코드 연동</DialogTitle></DialogHeader>
        {!unlinkedEmployees || unlinkedEmployees.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">연동 가능한 직원이 없습니다. 직원 관리에서 먼저 등록해주세요.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <Label>직원 선택</Label>
              <Select value={selectedEmpId} onValueChange={setSelectedEmpId}>
                <SelectTrigger><SelectValue placeholder="직원을 선택하세요" /></SelectTrigger>
                <SelectContent>
                  {unlinkedEmployees.map(e => (
                    <SelectItem key={e.id} value={e.id}>{e.name} {e.team ? `(${e.team})` : ""} {e.position ? `- ${e.position}` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>취소</Button>
          <Button onClick={() => linkMutation.mutate()} disabled={!selectedEmpId || linkMutation.isPending}>
            {linkMutation.isPending ? "연동 중..." : "연동"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── 직원 관리 탭 ─────────────────────────────────────────────
function EmployeesTab() {
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  // 주민번호는 암호화 보관: 목록은 가린 값만, 「보기」를 누를 때만 원래 번호를 20초 보여 준다 (볼 때마다 기록)
  const [revealed, setRevealed] = useState<{ id: string; value: string } | null>(null);
  const [createAccountFor, setCreateAccountFor] = useState<Employee | null>(null);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: employees, isLoading } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*").order("name");
      if (error) throw error;
      return data as Employee[];
    },
  });

  const { data: residentMasked } = useQuery({
    queryKey: ["employee-resident-masked"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("employee_resident_masked");
      if (error) throw error;
      return new Map<string, string>(((data ?? []) as { employee_id: string; masked: string }[]).map((r) => [r.employee_id, r.masked]));
    },
  });

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setRevealed(null), 20_000);
    return () => clearTimeout(t);
  }, [revealed]);

  const revealResident = async (id: string) => {
    if (revealed?.id === id) { setRevealed(null); return; }
    const { data, error } = await (supabase as any).rpc("get_employee_resident", { p_employee: id });
    if (error) { toast({ title: "주민번호를 못 불러왔어요", description: error.message, variant: "destructive" }); return; }
    if (data) setRevealed({ id, value: String(data) });
  };

  // 계정 연동된 직원 확인용
  const { data: profiles } = useQuery({
    queryKey: ["all-users"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, display_name, email");
      return data ?? [];
    },
  });

  // 지우기: 기록이 있으면 「퇴사 처리」로만 (RemoveEmployeeDialog)
  const [removing, setRemoving] = useState<Employee | null>(null);
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("employees").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["employees"] }); setRemoving(null); toast({ title: "직원을 지웠어요" }); },
    onError: (e: any) => toast({ title: "지우지 못했어요", description: e.message, variant: "destructive" }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const updates: any = {
        is_active: isActive,
        resigned_at: isActive ? null : todayKst(),
      };
      const { error } = await (supabase as any).from("employees").update(updates).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["attendance-employees"] });
      toast({ title: vars.isActive ? "복직 처리되었습니다." : "퇴사 처리되었습니다." });
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const filtered = employees?.filter(e => {
    const s = search.toLowerCase();
    return e.name.toLowerCase().includes(s) || e.phone?.includes(s) || e.team?.includes(s) || e.position?.includes(s);
  }) ?? [];

  const teamStats = {
    영업팀: employees?.filter(e => e.team === "영업팀").length ?? 0,
    기사팀: employees?.filter(e => e.team === "기사팀").length ?? 0,
    사무팀: employees?.filter(e => e.team === "사무팀").length ?? 0,
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">전체 {employees?.length ?? 0}명</p>
        <Button onClick={() => { setEditTarget(null); setAddOpen(true); }} className="h-11 rounded-xl px-5">
          <Plus className="h-4 w-4" /> 직원 등록
        </Button>
      </div>

      {/* 팀별 현황 */}
      {!isLoading && (
        <div className="grid grid-cols-3 gap-3">
          {(Object.entries(TEAM_CONFIG) as [TeamType, typeof TEAM_CONFIG[TeamType]][]).map(([team, cfg]) => {
            const Icon = cfg.icon;
            return (
              <Card key={team}>
                <CardContent className="p-3 flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${cfg.bg} shrink-0`}><Icon className={`h-4 w-4 ${cfg.color}`} /></div>
                  <div>
                    <p className="text-xs text-muted-foreground">{team}</p>
                    <p className="text-xl font-bold tabular-nums">{teamStats[team]}명</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div className="relative max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input placeholder="이름, 연락처, 팀 검색..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
      </div>

      {isLoading ? (
        <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-20 w-full" />)}</div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground text-sm">
            {search ? `"${search}"에 해당하는 직원이 없습니다.` : "등록된 직원이 없습니다."}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map(emp => {
            const teamCfg = emp.team ? TEAM_CONFIG[emp.team as TeamType] : null;
            const linkedProfile = profiles?.find((p: any) => p.id === emp.user_id);
            const residentMask = residentMasked?.get(emp.id) ?? null;
            const residentShown = revealed?.id === emp.id ? revealed.value : residentMask;

            return (
              <Card key={emp.id} className="overflow-hidden">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    {/* 아바타 + 기본정보 */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0"
                        style={{ backgroundColor: teamCfg ? (emp.team === "영업팀" ? "#3b82f6" : emp.team === "기사팀" ? "#f97316" : "#a855f7") : "#94a3b8" }}
                      >
                        {emp.name.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`font-semibold ${emp.is_active === false ? "line-through text-muted-foreground" : ""}`}>{emp.name}</p>
                          {emp.position && <span className="text-xs text-muted-foreground">{emp.position}</span>}
                          {teamCfg && (
                            <span className={`text-[11px] px-1.5 py-0.5 rounded-md font-medium ${teamCfg.bg} ${teamCfg.color}`}>
                              {emp.team}
                            </span>
                          )}
                          {emp.is_active === false && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded-md font-medium bg-rose-500/10 text-rose-600">
                              퇴사{emp.resigned_at ? ` (${emp.resigned_at})` : ""}
                            </span>
                          )}
                          {linkedProfile ? (
                            <span className="text-[11px] flex items-center gap-0.5 text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-500/15 px-1.5 py-0.5 rounded-md">
                              <Link2 className="h-3 w-3" /> 계정연동 ({linkedProfile.email})
                            </span>
                          ) : (
                            <Button
                              variant="ghost" size="sm"
                              className="h-6 text-[11px] px-2 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 rounded-md"
                              onClick={() => setCreateAccountFor(emp)}
                            >
                              <UserPlus className="h-3 w-3 mr-0.5" /> 계정 생성
                            </Button>
                          )}
                        </div>
                        <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted-foreground">
                          {emp.phone && (
                            <span className="flex items-center gap-1"><Phone className="h-3 w-3 shrink-0" />{emp.phone}</span>
                          )}
                          {emp.join_date && (
                            <span className="flex items-center gap-1"><Calendar className="h-3 w-3 shrink-0" />입사 {emp.join_date}</span>
                          )}
                          {emp.address && (
                            <span className="flex items-center gap-1 sm:col-span-2"><MapPin className="h-3 w-3 shrink-0" />{emp.address}</span>
                          )}
                          {emp.salary && (
                            <span className="flex items-center gap-1"><Banknote className="h-3 w-3 shrink-0" />{emp.salary.toLocaleString()}원</span>
                          )}
                          {residentMask && (
                            <span className="flex items-center gap-1">
                              <button
                                className="underline text-primary/70 hover:text-primary text-xs"
                                onClick={() => revealResident(emp.id)}
                              >
                                주민번호: {residentShown}
                              </button>
                            </span>
                          )}
                        </div>
                        {emp.notes && <p className="mt-1 text-xs text-muted-foreground/70 italic">{emp.notes}</p>}
                      </div>
                    </div>

                    {/* 액션 버튼 */}
                    <div className="flex gap-1 shrink-0">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setEditTarget(emp); setAddOpen(true); }}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost" size="sm"
                        className={`h-8 text-xs ${emp.is_active === false ? "text-emerald-600" : "text-amber-600"}`}
                        onClick={() => {
                          const action = emp.is_active === false ? "복직" : "퇴사";
                          if (confirm(`${emp.name} 직원을 ${action} 처리하시겠습니까?`)) {
                            toggleActiveMutation.mutate({ id: emp.id, isActive: emp.is_active === false });
                          }
                        }}
                      >
                        {emp.is_active === false ? "복직" : "퇴사"}
                      </Button>
                      <Button
                        variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive"
                        onClick={() => setRemoving(emp)} aria-label={`${emp.name} 지우기`} title="지우기"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <EmployeeFormDialog
        open={addOpen}
        onOpenChange={v => { setAddOpen(v); if (!v) setEditTarget(null); }}
        editTarget={editTarget}
        residentMask={editTarget ? residentMasked?.get(editTarget.id) ?? null : null}
      />

      {removing && (
        <RemoveEmployeeDialog target={removing} busy={deleteMutation.isPending || toggleActiveMutation.isPending} onClose={() => setRemoving(null)}
          onResign={() => toggleActiveMutation.mutate({ id: removing.id, isActive: false }, { onSuccess: () => setRemoving(null) })}
          onDelete={() => deleteMutation.mutate(removing.id)} />
      )}

      {/* 직원에서 바로 계정 생성 */}
      {createAccountFor && (
        <CreateAccountDialog
          open={true}
          onOpenChange={v => { if (!v) setCreateAccountFor(null); }}
          prefillEmployee={createAccountFor}
        />
      )}
    </div>
  );
}

// ─── 직원 등록/수정 다이얼로그 ───────────────────────────────
type EmployeeForm = {
  name: string; phone: string; address: string; resident_number: string;
  team: string; position: string; salary: string; join_date: string; notes: string;
};

const emptyForm = (): EmployeeForm => ({
  name: "", phone: "", address: "", resident_number: "",
  team: "", position: "", salary: "", join_date: "", notes: "",
});

function EmployeeFormDialog({ open, onOpenChange, editTarget, residentMask }: {
  open: boolean; onOpenChange: (v: boolean) => void; editTarget: Employee | null; residentMask?: string | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const isEdit = !!editTarget;
  const [clearResident, setClearResident] = useState(false);
  const [form, setForm] = useState<EmployeeForm>(emptyForm());

  useEffect(() => {
    if (open && editTarget) {
      setForm({
        name: editTarget.name,
        phone: editTarget.phone ?? "",
        address: editTarget.address ?? "",
        resident_number: "",
        team: editTarget.team ?? "",
        position: editTarget.position ?? "",
        salary: editTarget.salary ? String(editTarget.salary) : "",
        join_date: editTarget.join_date ?? "",
        notes: editTarget.notes ?? "",
      });
    } else if (open) {
      setForm(emptyForm());
    }
    if (open) setClearResident(false);
  }, [open, editTarget]);

  const f = (field: keyof EmployeeForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }));

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name,
        phone: form.phone || null,
        address: form.address || null,
        // 적은 값만 보낸다: DB가 암호화해 따로 보관하고 이 칸은 비운다. 빈칸이면 그대로 둔다
        resident_number: form.resident_number.trim() || null,
        team: form.team || null,
        position: form.position || null,
        salary: form.salary ? parseInt(form.salary.replace(/,/g, "")) : null,
        join_date: form.join_date || null,
        notes: form.notes || null,
      };
      if (isEdit) {
        const { error } = await supabase.from("employees").update(payload).eq("id", editTarget!.id);
        if (error) throw error;
        if (clearResident && !payload.resident_number) {
          const { error: clearErr } = await (supabase as any).rpc("set_employee_resident", { p_employee: editTarget!.id, p_value: "" });
          if (clearErr) throw clearErr;
        }
        // 연동된 계정이 있으면 프로필도 동기화 (팀, 이름)
        if (editTarget!.user_id) {
          const updates: { team?: string; display_name?: string; phone?: string } = {};
          if (form.team) updates.team = form.team;
          if (form.name) updates.display_name = form.name;
          if (form.phone) updates.phone = form.phone;
          if (Object.keys(updates).length > 0) {
            await supabase.from("profiles").update(updates).eq("id", editTarget!.user_id);
          }
        }
      } else {
        const { error } = await supabase.from("employees").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["employee-resident-masked"] });
      qc.invalidateQueries({ queryKey: ["unlinked-employees"] });
      qc.invalidateQueries({ queryKey: ["all-users"] });
      qc.invalidateQueries({ queryKey: ["profiles-basic"] });
      toast({ title: isEdit ? "직원 정보가 수정되었습니다." : "직원이 등록되었습니다." });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{isEdit ? "직원 정보 수정" : "직원 등록"}</DialogTitle>
          {isEdit && editTarget?.user_id && (
            <p className="text-xs text-green-600 flex items-center gap-1 mt-1">
              <Link2 className="h-3 w-3" /> 계정 연동됨 — 이름, 팀, 연락처 변경 시 계정 정보도 함께 업데이트됩니다.
            </p>
          )}
        </DialogHeader>
        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><Label>이름 *</Label><Input value={form.name} onChange={f("name")} placeholder="홍길동" /></div>
              <div><Label>연락처</Label><Input value={form.phone} onChange={f("phone")} placeholder="010-0000-0000" /></div>
              <div><Label>입사일</Label><Input type="date" value={form.join_date} onChange={f("join_date")} /></div>
              <div className="col-span-2"><Label>주소</Label><Input value={form.address} onChange={f("address")} placeholder="전남 장흥군..." /></div>
              <div className="col-span-2">
                <Label>주민등록번호</Label>
                <Input value={form.resident_number} onChange={f("resident_number")}
                  placeholder={residentMask && !clearResident ? `${residentMask} (바꿀 때만 적어 주세요)` : "000000-0000000"} />
                <p className="text-xs text-muted-foreground mt-1">
                  암호화해서 따로 보관해요. 목록에는 가린 번호만 보이고, 눌러서 볼 때마다 기록이 남아요.
                  {isEdit && residentMask && (
                    <button type="button" className="ml-1 underline text-destructive/80" onClick={() => setClearResident((v) => !v)}>
                      {clearResident ? "지우기 취소" : "주민번호 지우기"}
                    </button>
                  )}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>팀</Label>
                <Select value={form.team || "__none__"} onValueChange={v => setForm(p => ({ ...p, team: v === "__none__" ? "" : v }))}>
                  <SelectTrigger><SelectValue placeholder="팀 선택" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">미지정</SelectItem>
                    <SelectItem value="영업팀">영업팀</SelectItem>
                    <SelectItem value="기사팀">기사팀</SelectItem>
                    <SelectItem value="사무팀">사무팀</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div><Label>직책</Label><Input value={form.position} onChange={f("position")} placeholder="기사, 과장..." /></div>
            </div>
            <div>
              <Label>급여 (월, 원)</Label>
              <Input value={form.salary} onChange={f("salary")} placeholder="3000000" type="number" />
            </div>
            <div>
              <Label>비고</Label>
              <Input value={form.notes} onChange={f("notes")} placeholder="특이사항 등" />
            </div>
          </div>
        </ScrollArea>
        <DialogFooter className="pt-4 border-t">
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!form.name || mutation.isPending}>
            {mutation.isPending ? (isEdit ? "수정 중..." : "등록 중...") : (isEdit ? "수정" : "등록")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── 계정 생성 다이얼로그 ────────────────────────────────────
function CreateAccountDialog({ open, onOpenChange, prefillEmployee }: {
  open: boolean; onOpenChange: (v: boolean) => void; prefillEmployee?: Employee | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    loginId: "", email: "", password: "", display_name: "", phone: "",
    role: "employee" as AppRole, team: "" as TeamType | "", customer_id: "", employee_id: "",
  });

  // prefillEmployee가 있으면 자동 채우기
  useEffect(() => {
    if (open && prefillEmployee) {
      setForm({
        loginId: "", email: "", password: "",
        display_name: prefillEmployee.name,
        phone: prefillEmployee.phone || "",
        role: "employee",
        team: (prefillEmployee.team as TeamType) || "",
        customer_id: "",
        employee_id: prefillEmployee.id,
      });
    } else if (open && !prefillEmployee) {
      setForm({ loginId: "", email: "", password: "", display_name: "", phone: "", role: "employee", team: "", customer_id: "", employee_id: "" });
    }
  }, [open, prefillEmployee]);

  const isCustomerRole = form.role === "customer";
  const isEmployeeRole = form.role === "employee";

  const { data: unlinkedCustomers } = useQuery({
    queryKey: ["unlinked-customers"],
    enabled: open && isCustomerRole,
    queryFn: async () => {
      const all: Customer[] = [];
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await supabase.from("customers").select("*").is("user_id", null).order("name").range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...(data as Customer[]));
        if (data.length < PAGE) break;
        from += PAGE;
      }
      return all;
    },
  });

  const { data: unlinkedEmployees } = useQuery({
    queryKey: ["unlinked-employees"],
    enabled: open && isEmployeeRole && !prefillEmployee,
    queryFn: async () => {
      const { data, error } = await supabase.from("employees").select("*").is("user_id", null).order("name");
      if (error) throw error;
      return data as Employee[];
    },
  });

  const autoGenerateId = (phone: string) => {
    const digits = phone.replace(/\D/g, "");
    const last4 = digits.slice(-4);
    return last4 ? `ym${last4}` : "";
  };

  const handlePhoneChange = (phone: string) => {
    const updates: any = { phone };
    if (isCustomerRole) { updates.loginId = autoGenerateId(phone); updates.password = autoGenerateId(phone); }
    setForm(f => ({ ...f, ...updates }));
  };

  const handleRoleChange = (role: AppRole) => {
    const updates: any = { role, customer_id: "", employee_id: "", team: "" };
    if (role === "customer") { updates.loginId = autoGenerateId(form.phone); updates.password = autoGenerateId(form.phone); updates.email = ""; }
    else { updates.loginId = ""; }
    setForm(f => ({ ...f, ...updates }));
  };

  const handleEmployeeSelect = (empId: string) => {
    if (empId === "__new__") { setForm(f => ({ ...f, employee_id: "" })); return; }
    const emp = unlinkedEmployees?.find(e => e.id === empId);
    if (emp) {
      setForm(f => ({
        ...f, employee_id: empId,
        display_name: f.display_name || emp.name,
        phone: f.phone || emp.phone || "",
        team: (emp.team as TeamType) || f.team,
      }));
    }
  };

  const handleCustomerSelect = (customerId: string) => {
    if (customerId === "__new__") { setForm(f => ({ ...f, customer_id: "" })); return; }
    const customer = unlinkedCustomers?.find(c => c.id === customerId);
    if (customer) {
      setForm(f => ({
        ...f, customer_id: customerId,
        display_name: f.display_name || customer.name,
        phone: f.phone || customer.phone,
        loginId: autoGenerateId(f.phone || customer.phone),
        password: autoGenerateId(f.phone || customer.phone),
      }));
    }
  };

  const getEmail = () => isCustomerRole ? `${form.loginId}@ym.local` : form.email;

  const isValid = () => {
    if (!form.display_name || !form.password || form.password.length < 6) return false;
    if (isCustomerRole) return !!form.loginId && /^[a-zA-Z0-9]+$/.test(form.loginId);
    return !!form.email && /\S+@\S+\.\S+/.test(form.email);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인이 필요합니다.");
      const res = await supabase.functions.invoke("create-user", {
        body: {
          email: getEmail(), password: form.password, display_name: form.display_name,
          phone: form.phone || null, role: form.role,
          customer_id: form.customer_id || null,
          employee_id: form.employee_id || null,
          team: isEmployeeRole && form.team ? form.team : null,
        },
      });
      if (res.error) throw new Error(res.error.message || "사용자 생성 실패");
      if (res.data?.error) throw new Error(res.data.error);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["all-users"] });
      qc.invalidateQueries({ queryKey: ["unlinked-customers"] });
      qc.invalidateQueries({ queryKey: ["unlinked-employees"] });
      qc.invalidateQueries({ queryKey: ["employees"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["profiles-basic"] });
      toast({ title: "계정이 생성되었습니다.", description: isCustomerRole ? `로그인 ID: ${form.loginId}` : form.team ? `팀: ${form.team}` : "" });
      onOpenChange(false);
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {prefillEmployee ? `${prefillEmployee.name} 계정 생성` : "계정 생성"}
          </DialogTitle>
          {prefillEmployee && (
            <p className="text-xs text-muted-foreground mt-1">
              직원 관리의 "{prefillEmployee.name}" 레코드와 자동 연동됩니다.
            </p>
          )}
        </DialogHeader>
        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="space-y-4 py-1">
            {!prefillEmployee && (
              <div>
                <Label>역할</Label>
                <Select value={form.role} onValueChange={v => handleRoleChange(v as AppRole)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">관리자</SelectItem>
                    <SelectItem value="employee">직원</SelectItem>
                    <SelectItem value="customer">고객</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* 직원 연동 - prefill이 없을 때만 표시 */}
            {isEmployeeRole && !prefillEmployee && (
              <>
                {unlinkedEmployees && unlinkedEmployees.length > 0 && (
                  <div>
                    <Label>기존 직원 연동 (선택)</Label>
                    <Select value={form.employee_id || "__new__"} onValueChange={handleEmployeeSelect}>
                      <SelectTrigger><SelectValue placeholder="새로 생성" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__new__">직원 연동 없이 생성</SelectItem>
                        {unlinkedEmployees.map(e => (
                          <SelectItem key={e.id} value={e.id}>{e.name} {e.team ? `(${e.team})` : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">직원 관리에 등록된 직원과 계정을 연결합니다.</p>
                  </div>
                )}
                <div>
                  <Label>팀</Label>
                  <div className="grid grid-cols-3 gap-2 mt-1.5">
                    {(["영업팀", "기사팀", "사무팀"] as TeamType[]).map(team => {
                      const cfg = TEAM_CONFIG[team];
                      const Icon = cfg.icon;
                      const selected = form.team === team;
                      return (
                        <button key={team} type="button"
                          onClick={() => setForm(f => ({ ...f, team: selected ? "" : team }))}
                          className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border-2 transition-all text-sm font-medium ${selected ? `border-primary bg-primary/5 ${cfg.color}` : "border-border text-muted-foreground hover:border-primary/40"}`}
                        >
                          <Icon className="h-4 w-4" />{team}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* prefill 직원일 때 팀 표시 */}
            {isEmployeeRole && prefillEmployee && form.team && (
              <div className="flex items-center gap-2 p-2 rounded-lg bg-muted/40 text-sm">
                <span className="text-muted-foreground">팀:</span>
                <span className="font-medium">{form.team}</span>
              </div>
            )}

            {/* 고객 연동 */}
            {isCustomerRole && unlinkedCustomers && unlinkedCustomers.length > 0 && (
              <div>
                <Label>기존 고객 연동 (선택)</Label>
                <Select value={form.customer_id || "__new__"} onValueChange={handleCustomerSelect}>
                  <SelectTrigger><SelectValue placeholder="새 고객으로 생성" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__new__">새 고객으로 생성</SelectItem>
                    {unlinkedCustomers.map(c => <SelectItem key={c.id} value={c.id}>{c.name} ({c.phone})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div><Label>이름 *</Label><Input value={form.display_name} onChange={e => setForm(f => ({...f, display_name: e.target.value}))} placeholder="홍길동" /></div>
            <div>
              <Label>연락처{isCustomerRole ? " *" : ""}</Label>
              <Input value={form.phone} onChange={e => handlePhoneChange(e.target.value)} placeholder="010-0000-0000" />
            </div>

            {isCustomerRole ? (
              <div>
                <Label>로그인 ID *</Label>
                <Input value={form.loginId} onChange={e => setForm(f => ({...f, loginId: e.target.value}))} placeholder="ym1234" />
                <p className="text-xs text-muted-foreground mt-1">연락처 입력 시 자동 생성 (ym + 뒷자리 4자리)</p>
              </div>
            ) : (
              <div>
                <Label>이메일 *</Label>
                <Input type="email" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} placeholder="example@email.com" />
                {form.email && !/\S+@\S+\.\S+/.test(form.email) && <p className="text-xs text-destructive mt-1">올바른 이메일 형식을 입력하세요.</p>}
              </div>
            )}

            <div>
              <Label>비밀번호 * (6자 이상)</Label>
              <Input type="password" value={form.password} onChange={e => setForm(f => ({...f, password: e.target.value}))} minLength={6} />
              {form.password && form.password.length < 6 && <p className="text-xs text-destructive mt-1">비밀번호는 6자 이상이어야 합니다.</p>}
            </div>
          </div>
        </ScrollArea>
        <DialogFooter className="pt-4 border-t">
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={() => mutation.mutate()} disabled={!isValid() || mutation.isPending}>
            {mutation.isPending ? "생성 중..." : "생성"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── 권한 설정 다이얼로그 ─────────────────────────────────────
function PermissionsDialog({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: perms, isLoading } = useQuery({
    queryKey: ["employee-perms", employeeId],
    queryFn: async () => {
      const { data, error } = await supabase.from("employee_permissions").select("*").eq("employee_id", employeeId);
      if (error) throw error;
      return data;
    },
  });

  const { data: profile } = useQuery({
    queryKey: ["profile", employeeId],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("display_name, team").eq("id", employeeId).single();
      return data;
    },
  });

  // 연동된 직원 정보
  const { data: linkedEmployee } = useQuery({
    queryKey: ["linked-employee", employeeId],
    queryFn: async () => {
      const { data } = await supabase.from("employees").select("id, name, team, position").eq("user_id", employeeId).maybeSingle();
      return data;
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async (changes: { permission_key: string; is_allowed: boolean }[]) => {
      const rows = changes.map((c) => ({ employee_id: employeeId, permission_key: c.permission_key, is_allowed: c.is_allowed }));
      const { error } = await supabase
        .from("employee_permissions")
        .upsert(rows, { onConflict: "employee_id,permission_key" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["employee-perms", employeeId] });
      qc.invalidateQueries({ queryKey: ["user-permissions", employeeId] });
      qc.invalidateQueries({ queryKey: ["permission-overview"] });
      toast({ title: "권한이 변경되었습니다." });
    },
    onError: (e: any) => toast({ title: "오류", description: e.message, variant: "destructive" }),
  });

  const permMap: Record<string, boolean> = {};
  perms?.forEach((p: any) => { permMap[p.permission_key] = p.is_allowed; });

  const teamCfg = profile?.team ? TEAM_CONFIG[profile.team as TeamType] : null;

  // 단일 토글 (조회 권한 끄면 하위 권한도 함께 끄고, 하위 권한 켜면 조회 권한도 함께 켬)
  const toggle = (key: string, allowed: boolean) => {
    const changes = [{ permission_key: key, is_allowed: allowed }];
    const def = ALL_PERMISSIONS.find((p) => p.key === key);
    // 지우기·돈·개인정보·재고 권한은 켤 때 한 번 더 묻는다
    if (allowed && def?.risk && !window.confirm(`「${def.label}」 권한을 켤까요?\n주의 · ${RISK_LABEL[def.risk]}: ${def.hint ?? ""}`)) return;
    if (allowed && def?.requires && !permMap[def.requires]) {
      changes.push({ permission_key: def.requires, is_allowed: true });
    }
    if (!allowed) {
      ALL_PERMISSIONS.filter((p) => p.requires === key && permMap[p.key])
        .forEach((p) => changes.push({ permission_key: p.key, is_allowed: false }));
    }
    bulkMutation.mutate(changes);
  };

  const applyPreset = (presetKey: string) => {
    const preset = PERMISSION_PRESETS[presetKey];
    if (!preset) return;
    bulkMutation.mutate(
      ALL_PERMISSIONS.map((p) => ({ permission_key: p.key, is_allowed: preset.keys.includes(p.key) })),
    );
  };

  const setAll = (allowed: boolean) => {
    if (allowed && !window.confirm("전체 허용하면 삭제·돈·개인정보 권한까지 모두 켜져요.\n보통은 팀 프리셋을 고른 뒤 필요한 것만 켜는 게 안전해요. 그래도 모두 켤까요?")) return;
    bulkMutation.mutate(ALL_PERMISSIONS.map((p) => ({ permission_key: p.key, is_allowed: allowed })));
  };

  // 모든 직원 공통 권한(고객·기계 조회)은 켜진 것으로 센다 (권한 한눈에와 같은 수)
  const isOn = (k: string) => STAFF_SHARED_PERMISSIONS.includes(k) || !!permMap[k];
  const allowedCount = ALL_PERMISSIONS.filter((p) => isOn(p.key)).length;
  const risks = riskSummary((k) => !!permMap[k]);
  const riskKinds = (Object.keys(risks) as PermissionRisk[]).filter((k) => risks[k].length);

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-2xl p-4 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            {linkedEmployee?.name || profile?.display_name || "직원"} 권한 설정
            {teamCfg && (
              <span className={`text-xs px-2 py-0.5 rounded-full ${teamCfg.bg} ${teamCfg.color}`}>{profile?.team}</span>
            )}
            <span className="text-xs text-muted-foreground font-normal">
              허용 {allowedCount} / {ALL_PERMISSIONS.length}
            </span>
          </DialogTitle>
          {linkedEmployee && (
            <p className="text-xs text-green-600 flex items-center gap-1 mt-1">
              <Link2 className="h-3 w-3" /> 직원 레코드: {linkedEmployee.name} {linkedEmployee.position ? `(${linkedEmployee.position})` : ""}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1 mt-1 text-xs text-muted-foreground">
            조심할 권한:
            {riskKinds.length ? riskKinds.map((k) => (
              <span key={k} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${RISK_TONE[k]}`} title={risks[k].map((d) => d.label).join(", ")}>{RISK_LABEL[k]} {risks[k].length}</span>
            )) : <span>없음</span>}
          </div>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 pb-2 border-b">
          <span className="text-xs text-muted-foreground">프리셋</span>
          {Object.entries(PERMISSION_PRESETS).map(([key, preset]) => (
            <Button key={key} size="sm" variant="outline" className="h-7 text-xs"
              disabled={bulkMutation.isPending}
              onClick={() => applyPreset(key)}>
              {preset.label}
            </Button>
          ))}
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkMutation.isPending} onClick={() => setAll(true)}>전체 허용</Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={bulkMutation.isPending} onClick={() => setAll(false)}>전체 해제</Button>
          </div>
        </div>

        {isLoading ? <Skeleton className="h-64 w-full" /> : (
          <ScrollArea className="h-[55vh] pr-3">
            <div className="space-y-5">
              {PERMISSION_GROUPS.map((group) => {
                const on = group.items.filter((i) => isOn(i.key)).length;
                return (
                  <div key={group.group} className="rounded-xl border bg-card/50 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-sm font-semibold">{group.group}</h4>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">{on}/{group.items.length}</span>
                        <Button size="sm" variant="ghost" className="h-6 text-[11px] px-2"
                          disabled={bulkMutation.isPending}
                          onClick={() => bulkMutation.mutate(group.items.map((i) => ({ permission_key: i.key, is_allowed: on !== group.items.length })))}>
                          {on === group.items.length ? "그룹 해제" : "그룹 허용"}
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      {group.items.map((item) => (
                        <div key={item.key} className={`flex items-center justify-between gap-3 ${item.requires ? "pl-4" : ""}`}>
                          <Label htmlFor={`perm-${item.key}`} className="text-sm font-normal flex items-start gap-2 min-w-0 cursor-pointer">
                            {item.requires && <span className="text-muted-foreground text-xs pt-0.5">↳</span>}
                            <span className="min-w-0">
                              <span className="flex flex-wrap items-center gap-1.5">{item.label}{item.risk && <RiskBadge risk={item.risk} />}</span>
                              {item.hint && <span className="block text-xs text-muted-foreground leading-snug mt-0.5">{item.hint}</span>}
                            </span>
                          </Label>
                          <Switch
                            id={`perm-${item.key}`}
                            className="shrink-0"
                            checked={STAFF_SHARED_PERMISSIONS.includes(item.key) || (permMap[item.key] ?? false)}
                            disabled={bulkMutation.isPending || STAFF_SHARED_PERMISSIONS.includes(item.key)}
                            onCheckedChange={(checked) => toggle(item.key, checked)}
                            aria-label={item.label}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
        <DialogFooter><Button onClick={onClose}>닫기</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

