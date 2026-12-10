import api, { route } from '@forge/api';

import { hasJiraAdminPermission } from './db/seed/policy';

export async function requireJiraAdmin(accountId: unknown): Promise<string> {
  if (typeof accountId !== 'string' || accountId.length === 0 || accountId.length > 128) {
    throw new Error('An authenticated user is required.');
  }
  const response = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?permissions=ADMINISTER`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`Jira administrator permission check failed (${response.status}).`);
  }
  const result: unknown = await response.json();
  if (!hasJiraAdminPermission(result)) throw new Error('Jira administrator permission is required.');
  return accountId;
}
