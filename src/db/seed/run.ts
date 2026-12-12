import { sql } from '@forge/sql';

import { executeSeed, renameLegacySeedRows } from './execute';
import { legacyNutricraftNames, nutricraftSeed } from './nutricraft';

export async function seedNutricraft(): Promise<void> {
  await renameLegacySeedRows(legacyNutricraftNames(), async (query, values) => {
    await sql.prepare(query).bindParams(...values).execute();
  });
  await executeSeed(nutricraftSeed(), {
    async exists(query, values) {
      const result = await sql.prepare<{ id: string }>(query).bindParams(...values).execute();
      return result.rows.length > 0;
    },
    async insert(query, values) {
      await sql.prepare(query).bindParams(...values).execute();
    },
  });
}
