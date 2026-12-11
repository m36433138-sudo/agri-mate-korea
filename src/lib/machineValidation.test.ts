import { describe, it, expect } from 'vitest';
import { keyNumberForSave, validateMachineTypeClassification } from './machineValidation';
describe('customer machine registration', () => {
  it('requires a machine classification so sold tractors remain in their category', () => {
    expect(validateMachineTypeClassification({ machine_type: '중고기계', classification: '' }).ok).toBe(false);
    expect(validateMachineTypeClassification({ machine_type: '중고기계', classification: '농업용트랙터' }).ok).toBe(true);
  });
});
describe("keyNumberForSave", () => {
  it("공백을 정리하고 대문자로 바꾼다", () => {
    expect(keyNumberForSave("  a5127 ")).toBe("A5127");
    expect(keyNumberForSave("k  12")).toBe("K 12");
  });
  it("비었으면 null", () => {
    expect(keyNumberForSave("   ")).toBeNull();
    expect(keyNumberForSave(null)).toBeNull();
  });
  it("40자를 넘기지 않는다", () => {
    expect(keyNumberForSave("x".repeat(60))).toHaveLength(40);
  });
});
