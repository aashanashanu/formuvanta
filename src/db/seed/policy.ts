export const DEMO_GUARD_TABLES = ['suppliers', 'ingredients', 'products'] as const;

interface SeedRowLike {
  table: string;
  values: Record<string, string | number | null>;
}

export function demoSeedIdsByTable(rows: SeedRowLike[]): Map<string, string[]> {
  const ids = new Map<string, string[]>(DEMO_GUARD_TABLES.map((table) => [table, []]));
  for (const row of rows) {
    const list = ids.get(row.table);
    if (list && typeof row.values.id === 'string') {
      list.push(row.values.id);
    }
  }
  return ids;
}

// Seeding is refused when any supplier, ingredient, or product exists that is not part of the synthetic dataset.
export function assertNoNonDemoData(foreignRowCounts: Record<string, number>): void {
  const conflicts = Object.entries(foreignRowCounts).filter(([, count]) => count > 0).map(([table]) => table);
  if (conflicts.length > 0) {
    throw new Error(`Demo data can only be loaded into an installation without your own records. Found non-demo rows in: ${conflicts.join(', ')}.`);
  }
}

export function hasJiraAdminPermission(result: unknown): boolean {
  return typeof result === 'object' && result !== null && 'permissions' in result
    && typeof result.permissions === 'object' && result.permissions !== null
    && 'ADMINISTER' in result.permissions
    && typeof result.permissions.ADMINISTER === 'object' && result.permissions.ADMINISTER !== null
    && 'havePermission' in result.permissions.ADMINISTER
    && result.permissions.ADMINISTER.havePermission === true;
}
