/**
 * 직원(employee) 세부 권한 정의.
 * admin 은 항상 모든 권한을 가지며, customer 는 권한 대상이 아님.
 */

export type PermissionKey = string;

/** 모든 직원이 항상 갖는 권한 (고객·기계 정보는 회사 전체가 함께 본다). 수정·삭제 권한은 따로. */
export const STAFF_SHARED_PERMISSIONS: readonly PermissionKey[] = ["view_customers", "view_machines"];

/** 조심해서 줘야 하는 권한: 지우기, 돈, 개인정보, 재고 수량 */
export type PermissionRisk = "delete" | "money" | "personal" | "stock";

export const RISK_LABEL: Record<PermissionRisk, string> = {
  delete: "삭제",
  money: "돈",
  personal: "개인정보",
  stock: "재고",
};

export interface PermissionDef {
  key: PermissionKey;
  label: string;
  /** 이 권한이 없으면 의미가 없는 상위(조회) 권한 */
  requires?: PermissionKey;
  /** 이 권한으로 무엇을 할 수 있는지 (권한 설정 창에 작게 보인다) */
  hint?: string;
  /** 조심해서 줄 권한이면 무엇이 위험한지 (「주의」 표시, 권한 한눈에) */
  risk?: PermissionRisk;
}

export interface PermissionGroup {
  group: string;
  items: PermissionDef[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    group: "작업 현황",
    items: [
      { key: "view_operations", label: "작업현황판 조회", hint: "장흥·강진 작업현황판을 봐요" },
      { key: "manage_operations", label: "작업현황판 등록·수정", requires: "view_operations", hint: "입고 등록, 상태·기사 바꾸기, 수리내역 기록, 방문수리로 옮기기" },
      { key: "view_onsite", label: "방문수리 조회", hint: "방문수리 목록·지도·오늘 동선을 봐요" },
      { key: "manage_onsite", label: "방문수리 등록·수정", requires: "view_onsite", hint: "방문수리 등록·수정·완료 처리" },
    ],
  },
  {
    group: "고객",
    items: [
      { key: "view_customers", label: "고객 목록 조회 (모든 직원)", hint: "모든 직원이 항상 가져요" },
      { key: "edit_customers", label: "고객 등록·수정", requires: "view_customers", hint: "고객 등록, 이름·연락처·주소 고치기" },
      { key: "delete_customers", label: "고객 삭제", requires: "view_customers", hint: "고객을 지우면 그 고객 기록이 함께 사라질 수 있어요", risk: "delete" },
      { key: "view_resident_numbers", label: "주민등록번호 보기·입력", requires: "view_customers", hint: "고객 주민등록번호를 넣고 봐요. 볼 때마다 기록이 남아요", risk: "personal" },
    ],
  },
  {
    group: "기계 · 작업기",
    items: [
      { key: "view_machines", label: "기계 목록 조회 (모든 직원)", hint: "모든 직원이 항상 가져요" },
      { key: "add_machines", label: "기계 등록", requires: "view_machines", hint: "새 기계·중고 기계 등록" },
      { key: "edit_machines", label: "기계 수정 (판매·중고인수)", requires: "view_machines", hint: "판매 처리, 중고 인수, 기계 정보 고치기" },
      { key: "delete_machines", label: "기계 삭제", requires: "view_machines", hint: "기계를 지우면 수리이력 연결이 끊길 수 있어요", risk: "delete" },
      { key: "view_attachments", label: "작업기 카탈로그 조회", hint: "작업기 목록을 봐요" },
      { key: "manage_attachments", label: "작업기 카탈로그 관리", requires: "view_attachments", hint: "작업기 등록·수정" },
    ],
  },
  {
    group: "수리",
    items: [
      { key: "view_repairs", label: "수리이력 조회", hint: "수리이력과 수리 내용을 봐요" },
      { key: "manage_repairs", label: "수리이력 등록", requires: "view_repairs", hint: "수리 등록 (부품 재고가 빠지고, 외상이면 미수금이 생겨요)" },
      { key: "edit_repairs", label: "수리이력 수정", requires: "view_repairs", hint: "등록된 수리 내용·금액 고치기", risk: "money" },
      { key: "delete_repairs", label: "수리이력 삭제", requires: "view_repairs", hint: "수리이력 지우기 (재고·미수금도 되돌아가요)", risk: "delete" },
      { key: "view_first_service", label: "50시간 A/S 조회", hint: "새 트랙터·콤바인 50시간 점검 대상을 봐요" },
      { key: "manage_first_service", label: "50시간 A/S 기록", requires: "view_first_service", hint: "받음·YCMS 등록·해당없음 기록, 출장 잡기(방문수리 권한도 필요)" },
      { key: "view_error_codes", label: "에러코드 조회", hint: "에러코드 매뉴얼과 우리 수리 기록을 봐요" },
      { key: "manage_error_codes", label: "에러코드 기록 관리", requires: "view_error_codes", hint: "에러코드 기록 추가, 완료 표시, 기록 지우기" },
      { key: "view_repair_templates", label: "수리 템플릿 조회", hint: "수리 템플릿을 보고 수리 등록 때 써요" },
      { key: "manage_repair_templates", label: "수리 템플릿 관리", requires: "view_repair_templates", hint: "템플릿 만들기·고치기·지우기" },
    ],
  },
  {
    group: "부품 도면",
    items: [
      { key: "view_diagrams", label: "부품 도면 보기", hint: "도면·기계 사진을 보고 부품을 찾아요" },
      { key: "manage_diagrams", label: "도면 올리기·영역 편집", requires: "view_diagrams", hint: "도면·사진 등록, 사진과 도면 맞추기, 부품 상자 그리기·고치기, 번호 자동 찾기" },
      { key: "delete_diagrams", label: "도면 지우기 (휴지통)", requires: "view_diagrams", hint: "도면을 휴지통으로 옮기고 되살려요. 완전 삭제는 관리자만", risk: "delete" },
    ],
  },
  {
    group: "부품 · 재고",
    items: [
      { key: "view_parts", label: "부품·재고 조회", hint: "부품 목록, 창고별 재고·위치, 가격을 봐요" },
      { key: "edit_parts", label: "부품 등록·가격 수정", requires: "view_parts", hint: "부품 등록, 판매가·매입가 고치기", risk: "money" },
      { key: "adjust_inventory", label: "재고 조정", requires: "view_parts", hint: "재고 수량을 직접 고쳐요", risk: "stock" },
      { key: "view_part_sales", label: "부품 판매 조회", hint: "카운터 부품 판매 기록을 봐요" },
      { key: "manage_part_sales", label: "부품 판매 등록·취소", requires: "view_part_sales", hint: "부품 판매 등록·취소 (재고와 미수금이 같이 바뀌어요)", risk: "money" },
    ],
  },
  {
    group: "업체 · 매입",
    items: [
      { key: "view_vendors", label: "업체 조회", hint: "거래처·미지급 잔액을 봐요" },
      { key: "manage_vendors", label: "업체 등록·수정", requires: "view_vendors", hint: "거래처 등록, 기초 잔액, 거래 품목", risk: "money" },
      { key: "view_purchases", label: "매입·미지급 조회", hint: "매입 내역, 거래처 미지급·출금 내역·원장을 봐요" },
      { key: "manage_purchases", label: "매입 등록·출금 처리", requires: "view_purchases", hint: "매입 등록(부품 입고 대기·기계 재고·지출이 같이 생김), 명세서 올리기, 출금, 매입 지우기", risk: "money" },
    ],
  },
  {
    group: "보험수리",
    items: [
      { key: "view_insurance", label: "보험수리 조회", hint: "보험수리 건과 견적을 봐요" },
      { key: "manage_insurance", label: "보험수리 등록·수정", requires: "view_insurance", hint: "보험수리 등록, 견적 작성·인쇄" },
    ],
  },
  {
    group: "견적 · 자산",
    items: [
      { key: "view_quotes", label: "견적서 조회", hint: "견적서를 봐요 (담당자는 자기 견적을 늘 봐요)" },
      { key: "manage_quotes", label: "견적서 작성·수정", requires: "view_quotes", hint: "견적서 작성·수정" },
      { key: "view_assets", label: "자산 조회", hint: "회사 자산 목록을 봐요" },
      { key: "manage_assets", label: "자산 등록·수정", requires: "view_assets", hint: "자산 등록·수정" },
      { key: "view_documents", label: "문서함 조회", hint: "계약서·보험증권·등록증과 안전교육 기록을 봐요 (직원 서류는 관리자만)" },
      { key: "manage_documents", label: "문서함 넣기·고치기", requires: "view_documents", hint: "서류 올리기, 새 서류로 바꾸기, 안전교육 적기와 서명받기" },
    ],
  },
  {
    group: "재무",
    items: [
      { key: "view_receivables", label: "미수금 조회", hint: "미수금·입금 약속·천년경영 원장 미수를 봐요", risk: "money" },
      { key: "manage_receivables", label: "미수금 등록·입금 처리", requires: "view_receivables", hint: "입금·할인 처리, 거래 입력, 천년경영 미수 맞추기", risk: "money" },
      { key: "view_expenses", label: "지출 조회", hint: "지출·카드 사용 내역을 봐요", risk: "money" },
      { key: "manage_expenses", label: "지출 등록 (영수증 AI 판독)", requires: "view_expenses", hint: "지출 등록, 영수증 AI 판독. 명세서로 부품 입고 대기까지 만들려면 「매입 등록·출금 처리」도 켜요", risk: "money" },
      { key: "view_bank", label: "통장·자금 조회", hint: "회사 통장 잔액과 입출금 내역을 봐요", risk: "money" },
      { key: "manage_bank", label: "통장 거래 정리", requires: "view_bank", hint: "NH 엑셀 올리기, 출금을 거래처·지출·카드대금·이체로 정리하기 (통장 등록은 관리자만)", risk: "money" },
      { key: "view_accounting", label: "세무·마감 조회", hint: "부가세 집계(매출·매입 부가세, 예상 납부세액), 세금계산서, 영세율 고객 목록을 보고, 매입 관리의 얀마 월 정산서(공급가·장려금)를 보고 넣어요. 「매입 등록」 권한도 있으면 홈택스 엑셀을 올리고 연결해요", risk: "money" },
      { key: "manage_accounting", label: "전표 입력", requires: "view_accounting", hint: "회계 장부에서 전표를 직접 치고 기초 잔액을 넣어요. 승인은 관리자만 해요", risk: "money" },
    ],
  },
  {
    group: "통계 · 근태",
    items: [
      { key: "view_management", label: "경영 현황 조회", hint: "매출·받을 돈·줄 돈·통장을 한 화면에서 봐요. 칸마다 그 화면 권한도 있어야 보여요", risk: "money" },
      { key: "view_stats", label: "실적 현황 조회", hint: "매출·수리 실적 통계를 봐요", risk: "money" },
      { key: "view_overtime", label: "초과근무 현황 조회", hint: "내 연장 시간을 보고 초과수당에 서명해요 (관리자는 모두)" },
    ],
  },
  {
    group: "AI · 지식베이스",
    items: [
      { key: "view_knowledge", label: "지식베이스 조회", hint: "AI 지식베이스 자료를 보고 물어봐요" },
      { key: "manage_knowledge", label: "지식베이스 자료 업로드·삭제", requires: "view_knowledge", hint: "자료 올리기·지우기", risk: "delete" },
    ],
  },
];

export const ALL_PERMISSIONS: PermissionDef[] = PERMISSION_GROUPS.flatMap((g) => g.items);

export const PERMISSION_LABELS: Record<string, string> = Object.fromEntries(
  ALL_PERMISSIONS.map((p) => [p.key, p.label]),
);

/** 팀별 권장 프리셋 */
export const PERMISSION_PRESETS: Record<string, { label: string; keys: PermissionKey[] }> = {
  기사팀: {
    label: "기사팀 기본",
    keys: [
      "view_operations", "manage_operations", "view_onsite", "manage_onsite",
      "view_customers", "view_machines", "add_machines", "edit_machines",
      "view_repairs", "manage_repairs", "edit_repairs",
      "view_parts", "adjust_inventory",
      "view_diagrams", "manage_diagrams",
      "view_first_service", "manage_first_service", "view_error_codes", "manage_error_codes",
      "view_part_sales", "manage_part_sales",
      "view_repair_templates", "view_attachments",
      "view_insurance", "manage_insurance",
      "view_stats", "view_overtime", "view_knowledge",
    ],
  },
  영업팀: {
    label: "영업팀 기본",
    keys: [
      "view_operations", "view_customers", "edit_customers",
      "view_machines", "add_machines", "edit_machines",
      "view_repairs", "view_parts", "view_diagrams", "view_first_service", "view_error_codes",
      "view_part_sales", "manage_part_sales",
      "view_quotes", "manage_quotes",
      "view_insurance",
      "view_attachments", "view_stats", "view_knowledge",
      "view_receivables",
    ],
  },
  사무팀: {
    label: "사무팀 기본",
    keys: [
      "view_operations", "manage_operations",
      "view_customers", "edit_customers",
      "view_machines", "view_repairs", "edit_repairs",
      "view_parts", "edit_parts", "adjust_inventory",
      "view_diagrams", "manage_diagrams", "view_first_service", "manage_first_service", "view_error_codes",
      "view_part_sales", "manage_part_sales",
      "view_vendors", "manage_vendors", "view_purchases", "manage_purchases",
      "view_insurance", "manage_insurance",
      "view_quotes", "manage_quotes",
      "view_assets", "manage_assets",
      "view_receivables", "manage_receivables",
      "view_stats", "view_overtime",
      "view_knowledge", "manage_knowledge",
      "view_repair_templates", "manage_repair_templates",
    ],
  },
  최소: { label: "최소 권한 (조회만)", keys: ["view_operations", "view_machines", "view_repairs", "view_diagrams", "view_error_codes"] },
};

/** 조심해서 줄 권한 (권한 한눈에 표의 열) */
export const RISKY_PERMISSIONS: PermissionDef[] = ALL_PERMISSIONS.filter((p) => p.risk && (p.risk === "personal" || !p.key.startsWith("view_")));

/** 한 사람이 가진 조심할 권한을 종류별로 (관리자는 전부) */
export function riskSummary(allowed: (key: string) => boolean): Record<PermissionRisk, PermissionDef[]> {
  const out: Record<PermissionRisk, PermissionDef[]> = { delete: [], money: [], personal: [], stock: [] };
  for (const p of ALL_PERMISSIONS) if (p.risk && allowed(p.key)) out[p.risk].push(p);
  return out;
}

/** 켜진 권한 중 상위(조회) 권한이 꺼져 있어 쓸 수 없는 것 */
export function orphanPermissions(allowed: (key: string) => boolean): PermissionDef[] {
  return ALL_PERMISSIONS.filter((p) => p.requires && allowed(p.key) && !allowed(p.requires) && !STAFF_SHARED_PERMISSIONS.includes(p.requires));
}

export type OverviewUser = { id: string; name: string; team: string | null; role: string; resigned?: boolean };
export type OverviewPerson = OverviewUser & { allowed: Set<PermissionKey> };

/**
 * 권한 한눈에: 관리자와 직원, 직원마다 켜진 권한, 권한마다 가진 사람.
 * employee_permissions.employee_id 는 보통 로그인 id 지만 옛 줄은 employees.id 라서 empToUser 로 맞춘다(has_permission 과 같은 규칙).
 */
export function permissionOverview(
  users: OverviewUser[],
  rows: { employee_id: string; permission_key: string; is_allowed: boolean }[],
  empToUser: Record<string, string> = {},
) {
  const admins = users.filter((u) => u.role === "admin").sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const people: OverviewPerson[] = users
    .filter((u) => u.role === "employee")
    .map((u) => ({ ...u, allowed: new Set<PermissionKey>(STAFF_SHARED_PERMISSIONS) }));
  const byId = new Map(people.map((p) => [p.id, p]));
  // 로그인 id 로 적힌 줄이 employees.id 로 적힌 줄보다 앞선다
  const direct = new Set(rows.filter((r) => byId.has(r.employee_id)).map((r) => `${r.employee_id}|${r.permission_key}`));
  for (const r of rows) {
    const uid = byId.has(r.employee_id) ? r.employee_id : empToUser[r.employee_id];
    const p = uid ? byId.get(uid) : undefined;
    if (!p) continue;
    if (uid !== r.employee_id && direct.has(`${uid}|${r.permission_key}`)) continue;
    if (r.is_allowed) p.allowed.add(r.permission_key);
    else if (!STAFF_SHARED_PERMISSIONS.includes(r.permission_key)) p.allowed.delete(r.permission_key);
  }
  people.sort((a, b) => Number(!!a.resigned) - Number(!!b.resigned) || (a.team ?? "힣").localeCompare(b.team ?? "힣", "ko") || a.name.localeCompare(b.name, "ko"));
  const holders: Record<PermissionKey, OverviewPerson[]> = {};
  for (const def of ALL_PERMISSIONS) holders[def.key] = people.filter((p) => p.allowed.has(def.key));
  // 퇴사했는데 조심할 권한이 남은 사람
  const resignedWithRisk = people.filter((p) => p.resigned && RISKY_PERMISSIONS.some((d) => p.allowed.has(d.key)));
  return { admins, people, holders, resignedWithRisk };
}
