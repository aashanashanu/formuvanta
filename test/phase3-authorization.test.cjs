const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const test = require('node:test');
const api = require('@forge/api');

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './db/seed/policy' ? `${specifier}.ts` : specifier, context);
  },
});
const { requireJiraAdmin } = require('../src/authorization.ts');

test('registry authorization rejects unauthenticated, non-admin, and failed permission checks', async () => {
  const original = api.asUser;
  try {
    let response = { ok: true, json: async () => ({ permissions: { ADMINISTER: { havePermission: false } } }) };
    api.asUser = () => ({ requestJira: async () => response });
    await assert.rejects(requireJiraAdmin(undefined), /authenticated user/);
    await assert.rejects(requireJiraAdmin('user'), /administrator permission is required/);
    response = { ok: false, status: 403 };
    await assert.rejects(requireJiraAdmin('user'), /permission check failed \(403\)/);
    response = { ok: true, json: async () => ({ permissions: { ADMINISTER: { havePermission: true } } }) };
    assert.equal(await requireJiraAdmin('admin'), 'admin');
  } finally {
    api.asUser = original;
  }
});
