import { describe, it, expect } from 'vitest';
import { fetchAllRows } from './pagination';

describe('machine list completeness', () => {
  it('includes machines after the first 1000 records', async () => {
    const machines = Array.from({ length: 1468 }, (_, id) => ({ id, model: id === 1467 ? 'D4351' : 'other' }));
    const rows = await fetchAllRows(async (from, to) => ({ data: machines.slice(from, to + 1), error: null }));
    expect(rows).toHaveLength(1468);
    expect(rows[1467].model).toBe('D4351');
  });
  it('does not accept incomplete data when a later page fails', async () => {
    await expect(fetchAllRows(async (from) => from === 0
      ? { data: Array.from({ length: 1000 }, (_, id) => id), error: null }
      : { data: null, error: { message: 'failed' } })).rejects.toThrow('failed');
  });

  it("여러 쪽을 같이 받아도 차례와 줄 수가 같고, 끝난 뒤 쪽의 오류는 보지 않는다", async () => {
    const all = Array.from({ length: 23 }, (_, i) => i); let calls = 0;
    const page = async (a: number, b: number) => { calls++; await new Promise((r) => setTimeout(r, (a * 7) % 5)); return a > 24 ? { data: null, error: { message: "범위 밖" } } : { data: all.slice(a, b + 1), error: null }; };
    expect(await fetchAllRows(page, 5, 4)).toEqual(all); expect(calls).toBe(8);
    await expect(fetchAllRows(async (a) => (a === 5 ? { data: null, error: { message: "끊김" } } : { data: all.slice(a, a + 5), error: null }), 5, 4)).rejects.toThrow("끊김");
  });
});