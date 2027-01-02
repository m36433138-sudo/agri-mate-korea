/** together: 몇 쪽을 같이 받을지. 차례가 정해져 있고(ORDER BY) 쪽마다 오래 걸리는 조회에만 쓴다 */
export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  together = 1,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize * together) {
    const pages = await Promise.all(Array.from({ length: together }, (_, i) => fetchPage(from + i * pageSize, from + (i + 1) * pageSize - 1)));
    for (const { data, error } of pages) {
      if (error) throw new Error(error.message);
      const page = data ?? [];
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }
}