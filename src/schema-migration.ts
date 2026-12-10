import { Queue, type AsyncEvent } from '@forge/events';
import { migrationRunner } from '@forge/sql';

import { CREATE_APP_SETTINGS } from './db/migrations/001-app-settings';
import { DOMAIN_SCHEMA } from './db/migrations/002-domain-schema';
import { REGISTRY_SCHEMA } from './db/migrations/003-registry-operations';

const migrationQueue = new Queue({ key: 'schema-migration-queue' });

export async function enqueue(): Promise<void> {
  await migrationQueue.push({
    body: { requestedAt: new Date().toISOString() },
    concurrency: { key: 'schema-migration', limit: 1 },
  });
}

export async function run(event: AsyncEvent): Promise<void> {
  console.info('Applying Forge SQL migrations', { jobId: event.jobId });

  const runner = migrationRunner.enqueue('v001_create_app_settings', CREATE_APP_SETTINGS);
  for (const operation of [...DOMAIN_SCHEMA, ...REGISTRY_SCHEMA]) {
    runner.enqueue(operation.name, operation.ddl);
  }
  const appliedMigrations = await runner.run();

  console.info('Forge SQL migrations completed', {
    jobId: event.jobId,
    appliedMigrations,
  });
}
