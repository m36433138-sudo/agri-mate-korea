import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, PERMISSION_PRESETS, RISKY_PERMISSIONS, orphanPermissions, permissionOverview, riskSummary } from "./permissions";

describe("permission definitions", () => {
  it("has unique keys and every requires points at a real permission", () => {
    const keys = ALL_PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of ALL_PERMISSIONS) if (p.requires) expect(keys).toContain(p.requires);
  });
  it("presets only use known keys and never hand out delete or personal-data rights", () => {
    const keys = new Set(ALL_PERMISSIONS.map((p) => p.key));
    for (const preset of Object.values(PERMISSION_PRESETS)) {
      for (const k of preset.keys) expect(keys.has(k)).toBe(true);
      const risky = ALL_PERMISSIONS.filter((p) => preset.keys.includes(p.key) && (p.key.startsWith("delete_") || p.risk === "personal"));
      expect(risky.map((p) => p.key)).toEqual([]);
    }
  });
  it("diagram deletion is its own risky permission", () => {
    const del = ALL_PERMISSIONS.find((p) => p.key === "delete_diagrams");
    expect(del?.risk).toBe("delete");
    expect(del?.requires).toBe("view_diagrams");
    expect(RISKY_PERMISSIONS.map((p) => p.key)).toContain("delete_diagrams");
    expect(RISKY_PERMISSIONS.map((p) => p.key)).toContain("view_resident_numbers");
    expect(RISKY_PERMISSIONS.map((p) => p.key)).not.toContain("view_stats");
  });
});

describe("riskSummary / orphanPermissions", () => {
  it("groups risky permissions a person holds", () => {
    const on = new Set(["delete_repairs", "view_repairs", "manage_receivables", "view_resident_numbers"]);
    const r = riskSummary((k) => on.has(k));
    expect(r.delete.map((p) => p.key)).toEqual(["delete_repairs"]);
    expect(r.money.map((p) => p.key)).toEqual(["manage_receivables"]);
    expect(r.personal.map((p) => p.key)).toEqual(["view_resident_numbers"]);
  });
  it("finds child permissions whose parent is off (shared parents count as on)", () => {
    const on = new Set(["manage_diagrams", "edit_customers"]);
    expect(orphanPermissions((k) => on.has(k)).map((p) => p.key)).toEqual(["manage_diagrams"]);
  });
});

describe("permissionOverview", () => {
  const users = [
    { id: "u-admin", name: "사장", team: null, role: "admin" },
    { id: "u1", name: "김영일", team: "기사팀", role: "employee" },
    { id: "u2", name: "마성수", team: "사무팀", role: "employee", resigned: true },
    { id: "c1", name: "고객", team: null, role: "customer" },
  ];
  it("lists who holds each permission, matching old employees.id rows like has_permission", () => {
    const o = permissionOverview(users, [
      { employee_id: "u1", permission_key: "delete_diagrams", is_allowed: true },
      { employee_id: "e1", permission_key: "manage_receivables", is_allowed: true }, // 옛 줄 (employees.id)
      { employee_id: "e1", permission_key: "delete_diagrams", is_allowed: false }, // 로그인 id 줄이 우선
      { employee_id: "u2", permission_key: "delete_customers", is_allowed: true },
      { employee_id: "u2", permission_key: "view_customers", is_allowed: false }, // 모든 직원 공통은 못 끈다
    ], { e1: "u1" });
    expect(o.admins.map((a) => a.name)).toEqual(["사장"]);
    expect(o.people.map((p) => p.name)).toEqual(["김영일", "마성수"]);
    expect(o.holders.delete_diagrams.map((p) => p.name)).toEqual(["김영일"]);
    expect(o.holders.manage_receivables.map((p) => p.name)).toEqual(["김영일"]);
    expect(o.holders.view_customers).toHaveLength(2);
    expect(o.resignedWithRisk.map((p) => p.name)).toEqual(["마성수"]);
  });
});
