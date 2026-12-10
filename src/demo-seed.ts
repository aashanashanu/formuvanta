import { Queue, type AsyncEvent } from '@forge/events';
import { sql } from '@forge/sql';
import { randomUUID } from 'node:crypto';

import { seedNutricraft } from './db/seed/run';
import { nutricraftSeed } from './db/seed/nutricraft';
import { assertNoNonDemoData, demoSeedIdsByTable } from './db/seed/policy';
import { requireJiraAdmin } from './authorization';

type SeedRequest = {
  actorAccountId: string;
  requestId: string;
};

const queue = new Queue<SeedRequest>({ key: 'demo-seed-queue' });

async function assertOnlyDemoData(): Promise<void> {
  const counts: Record<string, number> = {};
  for (const [table, ids] of demoSeedIdsByTable(nutricraftSeed())) {
    const placeholders = ids.map(() => '?').join(', ');
    const result = await sql.prepare<{ id: string }>(
      `SELECT id FROM ${table} WHERE id NOT IN (${placeholders}) LIMIT 1`,
    ).bindParams(...ids).execute();
    counts[table] = result.rows.length;
  }
  assertNoNonDemoData(counts);
}

export async function enqueueSeed(payload: unknown, accountId: unknown): Promise<{ jobId: string }> {
  if (typeof payload !== 'object' || payload === null
      || !('confirm' in payload) || payload.confirm !== true
      || typeof accountId !== 'string' || accountId.length === 0) {
    throw new Error('An authenticated user and explicit confirmation are required.');
  }
  const actorAccountId = await requireJiraAdmin(accountId);
  await assertOnlyDemoData();
  const request = { actorAccountId, requestId: randomUUID() };
  return queue.push({
    body: request,
    concurrency: { key: 'nutricraft-seed', limit: 1 },
  });
}

export async function runSeed(event: AsyncEvent<SeedRequest>): Promise<void> {
  const { actorAccountId, requestId } = event.body;
  if (typeof actorAccountId !== 'string' || actorAccountId.length === 0
      || typeof requestId !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error('Invalid demo seed event.');
  }
  await assertOnlyDemoData();
  await seedNutricraft();
  await sql.prepare(
    `INSERT INTO audit_events (id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(requestId, actorAccountId, 'DEMO_SEED', 'DEMO_DATASET', requestId,
    'Synthetic NutriCraft seed requested by a Jira administrator.').execute();
  console.info('NutriCraft demo seed completed', { jobId: event.jobId, requestId });
}
