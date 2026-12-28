import { Box3, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { detailShapes } from "./detailShapes";

describe("상세 부품 모형", () => {
  for (const kind of ["lateral", "divider", "cleaner"] as const) {
    it(kind + " 조립·분해 위치와 부품 이름", () => {
      const root = detailShapes(kind);
      expect(new Set(root.children.map((g) => g.name)).size).toBe(root.children.length);
      expect(root.children.length).toBeGreaterThan(3);
      for (const group of root.children) {
        expect(group.name).toBeTruthy();
        expect(group.userData.travel).toHaveLength(3);
        for (const k of [0, 1]) {
          group.position.fromArray(group.userData.travel).multiplyScalar(k);
          const bounds = new Box3().setFromObject(group);
          expect(bounds.isEmpty()).toBe(false);
          expect([...bounds.min, ...bounds.max].every(Number.isFinite)).toBe(true);
        }
        for (const mesh of group.children) {
          expect(mesh).toBeInstanceOf(Mesh);
          if (mesh instanceof Mesh) {
            expect(mesh.geometry.getAttribute("normal").count).toBe(mesh.geometry.getAttribute("position").count);
          }
        }
      }
    });
  }
});
