import { sql } from '@forge/sql';

import { executeSeed } from './execute';
import { nutricraftSeed } from './nutricraft';

export async function seedNutricraft(): Promise<void> {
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
