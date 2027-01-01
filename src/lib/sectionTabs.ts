/**
 * 화면 안 구역 탭. 큰 갈래(밑줄 탭) 몇 개로 묶고, 갈래 안에서 다시 고른다.
 * 값은 예전 ?tab= 주소 그대로라 알림·바로가기 링크가 계속 열린다.
 * 위쪽 검색창에서도 이 이름으로 화면을 바로 찾는다 (menuTargets).
 */
export type SectionTab = { value: string; label: string; /** 검색에서 같이 찾을 다른 말 */ also?: string };
export type SectionGroup = { id: string; label: string; tabs: SectionTab[] };

const single = (value: string, label: string, also?: string): SectionGroup => ({ id: value, label, tabs: [{ value, label, also }] });

export const PART_SECTIONS: SectionGroup[] = [
  { id: "stock", label: "재고", tabs: [
    { value: "inventory", label: "부품현황", also: "재고 부품 목록" }, { value: "lowstock", label: "부족재고" }, { value: "compare", label: "지점 비교", also: "장흥 강진 재고 비교" },
  ] },
  { id: "in", label: "입고·조달", tabs: [
    { value: "receiving", label: "부품 입고", also: "입고 대기 명세서" }, { value: "procurement", label: "부품조달", also: "발주 주문" }, { value: "holds", label: "빼놓은 부품" },
  ] },
  { id: "move", label: "이동·조정", tabs: [{ value: "transfer", label: "창고 이동", also: "지점 이동" }, { value: "adjustment", label: "재고조정", also: "엑셀 일괄 조정" },
    { value: "count", label: "재고 실사", also: "재고 파악 재고조사 얀마 재고조정 엑셀" }] },
  { id: "price", label: "단가·품번", tabs: [
    { value: "lookup", label: "단가 조회", also: "부품 단가표" }, { value: "codes", label: "품번 변경", also: "설계 변경 비슷한 번호" }, { value: "price", label: "매출가 일괄수정", also: "판매가" },
  ] },
];

export const PURCHASE_SECTIONS: SectionGroup[] = [
  single("list", "매입", "매입 전표"),
  { id: "vendor", label: "미지급·출금", tabs: [{ value: "payable", label: "미지급", also: "외상 줄 돈" }, { value: "payments", label: "출금 내역" }, { value: "ledger", label: "거래처 원장" }] },
  { id: "report", label: "단가·현황", tabs: [{ value: "prices", label: "단가 이력", also: "매입 단가" }, { value: "report", label: "월별 현황", also: "매입 현황" }] },
  single("settle", "얀마 정산", "정산서 어음 조기결제 판매금융 융자금"),
];

export const RECEIVABLE_SECTIONS: SectionGroup[] = [
  single("app", "미수금", "외상 받을 돈"),
  { id: "in", label: "입금·약속", tabs: [{ value: "payments", label: "입금 내역", also: "입금전표" }, { value: "promise", label: "입금 약속" }, { value: "advance", label: "맡아 둔 계약금", also: "선수금" }] },
  single("limits", "못 받은 돈 정리", "시효 독촉 문자 내용증명 잔액 확인서"),
  { id: "check", label: "장부 점검", tabs: [{ value: "mj", label: "천년경영 비교", also: "미수 비교" }, { value: "overlap", label: "겹침 검토", also: "두 번 잡힌 거래" }] },
];

export const HR_SECTIONS: SectionGroup[] = [
  single("people", "직원", "인사카드"),
  { id: "leave", label: "휴가", tabs: [{ value: "leave", label: "휴가 승인", also: "연차" }, { value: "calendar", label: "휴가 달력" }] },
  { id: "attendance", label: "근태", tabs: [{ value: "fingerprint", label: "지문 근태", also: "연장 계산 출퇴근 도장" }, { value: "attendance", label: "근태 현황", also: "지각 조퇴" }, { value: "workclose", label: "근태 확정", also: "달 마감 급여 시간" }] },
  { id: "papers", label: "서류", tabs: [{ value: "papers", label: "직원 서류", also: "근로계약서 동의서 자격증" }, { value: "moves", label: "입사·퇴사", also: "새 직원 그만두는 직원 4대보험 신고" }, { value: "safety", label: "안전교육", also: "정기교육 성희롱 예방 법정교육 서명" }] },
];

export const DOC_SECTIONS: SectionGroup[] = [single("sign", "서명 문서", "보관증 인수증 동의서 매매계약서 근로계약서"), single("box", "보관함", "계약서 보험증권 허가증 만기")];

export const BANK_SECTIONS: SectionGroup[] = [
  single("out", "출금 정리"), single("tx", "거래 내역", "통장 입출금"), single("cash", "현금", "현금 출납부"), single("loan", "대출", "이자 만기"),
];

export const ACCOUNTING_SECTIONS: SectionGroup[] = [
  { id: "todo", label: "할 일", tabs: [{ value: "now", label: "지금 할 일", also: "세무 마감 순서" }, { value: "calendar", label: "세무 달력", also: "신고 납부 기한 원천세 법인세 종합소득세" }] },
  { id: "vatgroup", label: "부가세", tabs: [{ value: "vat", label: "집계", also: "부가세 집계 신고 예상" }, { value: "invoice", label: "계산서", also: "세금계산서 홈택스" }, { value: "farm", label: "영세율·농민", also: "농민 확인 농업경영체 영세율" }, { value: "deduct", label: "지출 공제", also: "증빙 접대 승용차 불공제" }] },
  single("company", "사업자", "사업자별 나누기 어느 사업자"),
  { id: "books", label: "장부", tabs: [{ value: "close", label: "월마감", also: "마감 잠금" }, { value: "stock", label: "수불부", also: "재고 수불부 기말 재고" }, { value: "export", label: "세무사 자료", also: "더존 전표 분개" }] },
  { id: "result", label: "손익·전표", tabs: [{ value: "profit", label: "월 손익", also: "번 돈 이익 매출총이익 손익계산서" }, { value: "vouchers", label: "전표", also: "분개 정정 전표 저장된 전표" }, { value: "assets", label: "장부 자산", also: "고정자산 감가상각 내용연수" }, { value: "pack", label: "세무사 꾸러미", also: "세무사 보내기 묶음 자료" }] },
];

/** 회계 (/books) */
/** 회계 장부(/books)의 메뉴. 이름은 회계 프로그램에서 흔히 쓰는 메뉴 이름 그대로, ?tab= 값은 바꾸지 않는다. 전체메뉴(src/lib/booksMenu.ts)도 이것을 쓴다 */
export const BOOKS_SECTIONS: SectionGroup[] = [
  { id: "voucher", label: "전표", tabs: [
    { value: "entry", label: "일반전표입력", also: "전표 입력 일반전표 분개 직접 입력 대체전표 출금 입금" }, { value: "trade", label: "매입매출전표입력", also: "매입매출 부가세 전표 세금계산서 과세 유형" },
    { value: "approve", label: "승인", also: "전표 결재 승인 기다림" }, { value: "slips", label: "전표출력", also: "전표 인쇄 입금전표 출금전표 대체전표" }] },
  { id: "book", label: "주요장부", tabs: [
    { value: "journal", label: "분개장", also: "분개 날짜순 전표 목록" }, { value: "day", label: "일월계표", also: "일계표 월계표 하루 합계" }, { value: "general", label: "총계정원장", also: "총계정 원장 월별 일별" },
    { value: "cash", label: "현금출납장", also: "현금 출납 전일이월" }, { value: "account", label: "계정별원장", also: "계정별 원장 계정 원장 보통예금" }, { value: "partner", label: "거래처원장", also: "거래처별 원장 외상 잔액" },
    { value: "tradebook", label: "매입매출장", also: "매입장 매출장 유형별 부가세" }] },
  { id: "statement", label: "결산", tabs: [
    { value: "closing", label: "결산자료입력", also: "결산 기말 정리 감가상각 대손" }, { value: "trial", label: "합계잔액시산표", also: "시산표" }, { value: "bs", label: "재무상태표", also: "대차대조표 자산 부채 자본" },
    { value: "is", label: "손익계산서", also: "당기순이익 영업이익" }, { value: "period", label: "기간별손익", also: "기간별 손익 월별 분기별 비교" }] },
  { id: "vat", label: "부가세", tabs: [
    { value: "vatform", label: "부가세신고서", also: "부가가치세 신고서 일반과세자 예상" }, { value: "taxsum", label: "세금계산서합계표", also: "매출처별 매입처별 합계표" },
    { value: "cardsum", label: "카드·현금영수증 명세", also: "신용카드 매출전표 수령명세서 현금영수증" }, { value: "nodeduct", label: "공제 못 받는 매입세액", also: "공제받지 못할 매입세액 불공제" }] },
  { id: "fund", label: "자금", tabs: [
    { value: "fund", label: "일일자금명세", also: "경리일보 자금 일보 통장 잔액" }, { value: "plan", label: "자금계획", also: "자금 계획 들어올 돈 나갈 돈 예상" }, { value: "deposits", label: "예적금·차입금·어음", also: "예금 적금 대출 차입금 어음 현황" }] },
  { id: "base", label: "기초정보", tabs: [
    { value: "opening", label: "전기이월", also: "기초 잔액 이월 잔액 전기 시산표 전기분 재무상태표" }, { value: "popening", label: "거래처별 초기이월", also: "거래처 초기이월 외상 기초" },
    { value: "partners", label: "거래처 코드", also: "거래처등록 거래처 번호" }, { value: "chart", label: "계정과목", also: "계정 번호 계정코드 계정과목및적요" }] },
];

export const PAYROLL_SECTIONS: SectionGroup[] = [
  { id: "month", label: "이번 월급", tabs: [{ value: "run", label: "급여대장", also: "월급 계산 임금대장" }, { value: "work", label: "근태 확정" }, { value: "remits", label: "세금·보험", also: "원천세 4대보험" }, { value: "compare", label: "세무사와 맞춰 보기" }] },
  { id: "setup", label: "조건·설정", tabs: [{ value: "terms", label: "직원 조건", also: "기본급 연봉 계좌" }, { value: "rates", label: "요율·설정", also: "최저임금 국민연금 건강보험 월급날" }, { value: "viewers", label: "볼 사람", also: "급여 권한" }] },
];

export const MY_PAY_SECTIONS: SectionGroup[] = [single("slips", "임금명세서", "월급 급여 명세서"), single("work", "내 근태", "출퇴근 도장 기록")];

export const WORK_SECTIONS: SectionGroup[] = [
  single("assigned", "내 담당", "맡은 일"), single("tasks", "할 일"),
  { id: "records", label: "기록", tabs: [{ value: "logs", label: "업무 로그" }, { value: "documents", label: "문서" }, { value: "finance", label: "재무", also: "만기" }] },
];

export const ASSET_SECTIONS: SectionGroup[] = [single("equipment", "전자장비", "컴퓨터 노트북"), single("vehicles", "차량", "정기검사 자동차"), single("properties", "토지·부동산")];

export const USER_SECTIONS: SectionGroup[] = [single("accounts", "계정", "계정 관리 로그인 권한"), single("employees", "직원", "직원 관리"), single("overview", "권한 한눈에")];

/** 이 값이 든 갈래 (모르는 값이면 첫 갈래) */
export function sectionOf(groups: SectionGroup[], value: string): SectionGroup {
  return groups.find((g) => g.tabs.some((t) => t.value === value)) ?? groups[0];
}

/** 주소의 ?tab= 값이 이 화면에 있는 탭이면 그대로, 아니면 처음 탭 */
export function validTab(groups: SectionGroup[], value: string | null | undefined): string {
  return groups.some((g) => g.tabs.some((t) => t.value === value)) ? (value as string) : groups[0].tabs[0].value;
}

/** 볼 수 없는 탭 빼기 (빈 갈래도 뺀다) */
export function withoutTabs(groups: SectionGroup[], hidden: string[]): SectionGroup[] {
  if (hidden.length === 0) return groups;
  return groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => !hidden.includes(t.value)) })).filter((g) => g.tabs.length > 0);
}

// ───────── 메뉴 찾기 (위쪽 검색창) ─────────

export type MenuTarget = { id: string; label: string; sub: string; link: string; key: string };
type MenuItem = { title: string; url: string; short?: string };
type MenuGroup = { label: string; hubs: { title: string; tabs: MenuItem[] }[] };

const PAGE_SECTIONS: Record<string, SectionGroup[]> = {
  "/parts": PART_SECTIONS, "/purchases": PURCHASE_SECTIONS, "/receivables": RECEIVABLE_SECTIONS, "/hr": HR_SECTIONS, "/documents": DOC_SECTIONS, "/payroll": PAYROLL_SECTIONS, "/my-pay": MY_PAY_SECTIONS,
  "/bank": BANK_SECTIONS, "/accounting": ACCOUNTING_SECTIONS, "/books": BOOKS_SECTIONS, "/assets": ASSET_SECTIONS, "/users": USER_SECTIONS, "/workspace": WORK_SECTIONS,
};

const keyOf = (...s: (string | undefined)[]) => s.filter(Boolean).join(" ").toLowerCase().replace(/[\s·.\-/]+/g, "");

/** 볼 수 있는 화면과 화면 안 탭을 검색용으로 펼친다. canSettle: 얀마 정산(세무·마감 권한) */
export function menuTargets(groups: MenuGroup[], canSettle: boolean): MenuTarget[] {
  const out: MenuTarget[] = [];
  for (const g of groups) for (const h of g.hubs) for (const it of h.tabs) {
    out.push({ id: `menu:${it.url}`, label: it.title, sub: h.title === it.title ? g.label : `${g.label} › ${h.title}`, link: it.url, key: keyOf(it.title, it.short) });
    const sections = PAGE_SECTIONS[it.url];
    if (!sections) continue;
    for (const s of withoutTabs(sections, canSettle ? [] : ["settle"])) for (const t of s.tabs) {
      if (t.label === it.title) continue;
      out.push({ id: `menu:${it.url}:${t.value}`, label: t.label, sub: `${it.title} 안의 탭`, link: `${it.url}?tab=${t.value}`, key: keyOf(t.label, t.also) });
    }
  }
  return out;
}

/** 이름이 맞는 화면 (이름이 그 말로 시작하는 것 먼저, 최대 max개) */
export function searchMenus(targets: MenuTarget[], query: string, max = 5): MenuTarget[] {
  const q = keyOf(query);
  if (q.length < 1 || /^\d+$/.test(q)) return [];
  const rank = (t: MenuTarget) => { const l = keyOf(t.label); return l === q ? 0 : l.startsWith(q) ? 1 : l.includes(q) ? 2 : t.key.includes(q) ? 3 : 9; };
  return targets.map((t, i) => ({ t, i, r: rank(t) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, max).map((x) => x.t);
}
