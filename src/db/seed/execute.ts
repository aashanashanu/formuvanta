type Value = string | number | null;
interface SeedRow {
  table: string;
  values: Record<string, Value>;
}

export interface SeedDatabase {
  exists(query: string, values: Value[]): Promise<boolean>;
  insert(query: string, values: Value[]): Promise<void>;
}

export async function renameLegacySeedRows(
  updates: { table: 'suppliers' | 'recipes' | 'products' | 'facilities'; id: string; oldName: string; newName: string }[],
  update: (query: string, values: string[]) => Promise<void>,
): Promise<void> {
  for (const row of updates) {
    if (!['suppliers', 'recipes', 'products', 'facilities'].includes(row.table)) {
      throw new Error('Invalid seed rename table.');
    }
    await update(
      `UPDATE ${row.table} SET name = ? WHERE id = ? AND CAST(name AS BINARY) = CAST(? AS BINARY)`,
      [row.newName, row.id, row.oldName],
    );
  }
}

export async function executeSeed(rows: SeedRow[], database: SeedDatabase): Promise<void> {
  for (const row of rows) {
    const entries = Object.entries(row.values);
    if (!/^[a-z_]+$/.test(row.table) || entries.some(([column]) => !/^[a-z_]+$/.test(column))) {
      throw new Error('Invalid seed SQL identifier.');
    }
    const predicates = entries.map(([column, value]) => value === null ? `${column} IS NULL` : `${column} = ?`);
    const values = entries.flatMap(([, value]) => value === null ? [] : [value]);
    if (await database.exists(`SELECT id FROM ${row.table} WHERE ${predicates.join(' AND ')}`, values)) {
      continue;
    }
    await database.insert(
      `INSERT INTO ${row.table} (${entries.map(([column]) => column).join(', ')})
       VALUES (${entries.map(() => '?').join(', ')})`,
      entries.map(([, value]) => value),
    );
  }
}
