import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ALL_PERMISSIONS } from "./permissions";
import { ACCOUNTING_SECTIONS, BOOKS_SECTIONS, DOC_SECTIONS, PART_SECTIONS, PURCHASE_SECTIONS, RECEIVABLE_SECTIONS } from "./sectionTabs";
import { canDo, GLOSSARY, GUIDE_GROUPS, guideForScreen, guideOf, guideText, homeGuides, MACHINE_FLOW, pickPath, searchGuides, searchWords, startsFor, WORK_GUIDES } from "./workGuide";

const app = readFileSync("src/App.tsx", "utf8");
const pageOf: Record<string, string> = {
  "/machines": "MachinesList", "/used-machines": "UsedMachinesPage", "/part-sales": "PartSalesPage", "/onsite-repairs": "OnsiteRepairs", "/purchases": "PurchasesPage",
  "/dashboard/operations": "OperationsDashboard", "/repairs": "RepairsList", "/calendar": "CompanyCalendar", "/due": "DuePage", "/receivables": "ReceivablesPage", "/diagrams": "DiagramsPage", "/documents": "DocumentsPage",
};
const starts = WORK_GUIDES.flatMap((g) => (g.starts ?? []).map((s) => ({ id: g.id, ...s })));
const staff = (...keys: string[]) => (k: string) => keys.includes(k);

describe("업무 길잡이 내용", () => {
  it("일감 이름표가 겹치지 않고, 순서와 저절로 되는 일이 다 있다", () => {
    expect(new Set(WORK_GUIDES.map((g) => g.id)).size).toBe(WORK_GUIDES.length);
    for (const g of WORK_GUIDES) {
      expect(g.steps.length, g.id).toBeGreaterThanOrEqual(2);
      expect(g.steps.length, g.id).toBeLessThanOrEqual(5);
      expect(g.auto.length, g.id).toBeGreaterThan(0);
      expect(!!g.pick || !!g.starts?.length, g.id).toBe(true);
      expect(GUIDE_GROUPS.some((x) => x.id === g.group)).toBe(true);
    }
  });

  it("「시작」이 여는 주소가 앱에 있고, 화면이 그 표시(?new=1 등)를 읽는다", () => {
    for (const s of starts) {
      const [path, qs] = s.to.split("?");
      expect(app.includes(`path="${path}"`) || path === "/quotes/new" || path === "/quotes/parts/new", s.to).toBe(true);
      for (const key of new URLSearchParams(qs ?? "").keys()) {
        if (key === "tab") continue;
        const page = readFileSync(`src/pages/${pageOf[path]}.tsx`, "utf8");
        expect(page.includes(`useOpenParam("${key}"`) || page.includes(`params.get("${key}")`), s.to).toBe(true);
      }
    }
    const tabs = (g: { tabs: { value: string }[] }[]) => g.flatMap((x) => x.tabs.map((t) => t.value));
    for (const s of starts.filter((x) => x.to.includes("tab="))) {
      const tab = new URLSearchParams(s.to.split("?")[1]).get("tab")!;
      expect(tabs(s.to.startsWith("/parts") ? PART_SECTIONS : s.to.startsWith("/receivables") ? RECEIVABLE_SECTIONS : s.to.startsWith("/accounting") ? ACCOUNTING_SECTIONS : s.to.startsWith("/books") ? BOOKS_SECTIONS : s.to.startsWith("/documents") ? DOC_SECTIONS : PURCHASE_SECTIONS), s.to).toContain(tab);
    }
  });

  it("권한 이름과 이어지는 일감이 실제로 있다", () => {
    const keys = new Set(ALL_PERMISSIONS.map((p) => p.key as string));
    for (const k of [...WORK_GUIDES.flatMap((g) => g.need), ...starts.flatMap((s) => s.need ?? [])]) expect(keys, k).toContain(k);
    for (const id of [...WORK_GUIDES.flatMap((g) => g.next ?? []), ...MACHINE_FLOW.flatMap((s) => s.guides)]) expect(guideOf(id), id).toBeTruthy();
    // 할 수 있는 일이면 여는 버튼도 하나는 보인다
    for (const g of WORK_GUIDES.filter((x) => !x.pick)) for (const k of g.need.length ? g.need : [""]) {
      const can = staff(k, k.replace("manage_", "view_"));
      expect(startsFor(g, can).length, `${g.id} ${k}`).toBeGreaterThan(0);
    }
  });

  it("한 창 이름은 한 일감에만 이어진다", () => {
    const names = WORK_GUIDES.flatMap((g) => g.screens ?? []);
    expect(new Set(names).size).toBe(names.length);
    expect(guideForScreen("판매 처리")?.id).toBe("sell");
    expect(guideForScreen("입금전표 · 고객가")?.id).toBe("money-in");
    expect(guideForScreen("조달/필요사항")?.id).toBe("parts-wait");
    expect(guideForScreen("대시보드")).toBeUndefined();
    expect(guideForScreen("")).toBeUndefined();
  });

  it("도우미가 읽는 글에 모든 일감과 낱말이 들어간다", () => {
    const t = guideText();
    for (const g of WORK_GUIDES) expect(t).toContain(g.title);
    for (const w of GLOSSARY) expect(t).toContain(w.word);
    expect(t).not.toContain("`");
  });
});

describe("업무 길잡이 찾기 (직원이 실제로 묻는 말투)", () => {
  it.each([
    ["기계매출은 어디서 하나요", "sell"],
    ["기계가 나가면 어디로 올려요?", "sell"],
    ["기계 팔았어요", "sell"],
    ["부품 반납은 어디서 하나요", "part-return"],
    ["배선이나 회로도는 어디쪽에 있어요", "wiring"],
    ["퓨즈 어디 있는지", "wiring"],
    ["벨트 장력 얼마로 맞춰요", "service-values"],
    ["미션오일 몇 리터 들어가요", "service-values"],
    ["거래원장은 어디로 가야 하나요", "ledger"],
    ["입금", "money-in"],
    ["잘못 올렸는데 취소하려면", "undo"],
    ["거래원장 수정은 어떻게 하나요", "ledger-edit"],
    ["금액을 잘못 적었어요", "ledger-edit"],
    ["중고 이앙기 수리는 어디에 올리나요", "stock-repair"],
    ["업체 입금 어디서", "vendor-pay"],
    ["휴가 신청", "leave"],
    ["수리 등록", "repair-done"],
    ["미수금 정정", "balance-fix"],
    ["창고 이동", "part-move"],
    ["판매 취소", "sale-cancel"],
    ["타사기계 등록", "customer-machine"],
  ])("%s → %s", (q, id) => {
    expect(searchGuides(q, 3).map((g) => g.id)).toContain(id);
  });
  it("묻는 말만 있거나 부품번호면 아무것도 안 나온다", () => {
    expect(searchGuides("어디서 하나요")).toEqual([]);
    expect(searchGuides("1A2345-67890", 3, 3)).toEqual([]);
    expect(searchGuides("")).toEqual([]);
  });
  it("어려운 말도 찾는다", () => {
    expect(searchWords("대물").map((w) => w.word)).toContain("보상 중고");
    expect(searchWords("").length).toBe(GLOSSARY.length);
  });
});

describe("홈에 보일 일감", () => {
  const tech = staff("view_operations", "manage_operations", "manage_repairs", "view_onsite", "manage_onsite", "view_diagrams", "view_parts");
  it("팀마다 다르고 여섯 개를 넘지 않는다", () => {
    expect(homeGuides("기사팀", false, tech).map((g) => g.id)).toEqual(["repair-done", "visit-done", "repair-in", "parts-wait", "part-find", "visit-in"]);
    expect(homeGuides("영업팀", false, staff("add_machines", "manage_quotes")).map((g) => g.id)[0]).toBe("sell");
    expect(homeGuides(null, true, () => true)).toHaveLength(6);
  });
  it("권한이 없는 일은 빼고 누구나 하는 일로 채운다", () => {
    const none = homeGuides("사무팀", false, () => false);
    expect(none.every((g) => canDo(g, () => false))).toBe(true);
    expect(none.map((g) => g.id)).toEqual(["ledger", "leave", "schedule", "restore"]);
  });
});

it("손님을 고르면 그 손님 화면의 자리로 간다", () => {
  expect(pickPath("ledger", "c1")).toBe("/customers/c1#customer-ledger");
  const page = readFileSync("src/pages/CustomerDetail.tsx", "utf8");
  for (const p of ["ledger", "machines"] as const) expect(page).toContain(`id="${pickPath(p, "x").split("#")[1]}" data-service-target`);
});
