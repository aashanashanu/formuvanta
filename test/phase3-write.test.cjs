const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const test = require('node:test');
const { sql } = require('@forge/sql');

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../../domain/component-validation' ? `${specifier}.ts` : specifier, context);
  },
});
const { createSupplier } = require('../src/db/repositories/registry-write.ts');
const { createVersion } = require('../src/db/repositories/registry-write.ts');
const { listIngredientVersions } = require('../src/db/repositories/registry.ts');

test('a failed write stays pending and an identical retry completes without overwriting data', async () => {
  const original = sql.prepare;
  const operations = new Map();
  const suppliers = new Map();
  const audit = new Map();
  let failAudit = true;
  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.includes('INSERT INTO registry_operations')) {
          if (!operations.has(params[0])) operations.set(params[0], {
            actor_account_id: params[3], operation_type: params[2], payload_hash: params[4], state: params[5],
          });
          return { rows: {} };
        }
        if (query.includes('SELECT actor_account_id')) return { rows: operations.has(params[0]) ? [operations.get(params[0])] : [] };
        if (query.includes('INSERT INTO suppliers')) {
          if (!suppliers.has(params[0])) suppliers.set(params[0], [...params]);
          return { rows: {} };
        }
        if (query.includes('SELECT id AS id FROM suppliers')) {
          return { rows: JSON.stringify(suppliers.get(params[0])) === JSON.stringify(params) ? [{ id: params[0] }] : [] };
        }
        if (query.includes('INSERT INTO audit_events')) {
          if (failAudit) { failAudit = false; throw new Error('injected audit failure'); }
          if (!audit.has(params[0])) audit.set(params[0], [...params]);
          return { rows: {} };
        }
        if (query.includes('SELECT id AS id FROM audit_events')) {
          const stored = audit.get(params[0]);
          return { rows: stored && JSON.stringify(stored.filter((value) => value !== null)) === JSON.stringify(params) ? [{ id: params[0] }] : [] };
        }
        if (query.startsWith('UPDATE registry_operations')) {
          const operation = operations.get(params[1]);
          if (operation.actor_account_id === params[2] && operation.state === params[3]) operation.state = params[0];
          return { rows: {} };
        }
        if (query.startsWith('SELECT state FROM registry_operations')) return { rows: [operations.get(params[0])] };
        throw new Error(`Unexpected SQL: ${query}`);
      },
    };
  };
  try {
    const input = { requestId: '00000000-0000-4000-8000-000000000001', name: 'Example', reference: 'EX-1' };
    await assert.rejects(createSupplier(input, 'admin'), /injected audit failure/);
    assert.equal(operations.get(input.requestId).state, 'PENDING');
    assert.deepEqual(await createSupplier(input, 'admin'), { id: input.requestId });
    assert.equal(operations.get(input.requestId).state, 'COMPLETE');
    await createSupplier(input, 'admin');
    await assert.rejects(createSupplier({ ...input, name: 'Changed' }, 'admin'), /Idempotency key/);
    await assert.rejects(createSupplier(input, 'other-admin'), /Idempotency key/);
    assert.equal(suppliers.size, 1);
    assert.equal(suppliers.get(input.requestId)[1], 'Example');
    assert.equal(audit.size, 1);
  } finally {
    sql.prepare = original;
  }
});

test('a partially written version is hidden until an identical retry publishes it', async () => {
  const original = sql.prepare;
  const rows = new Map();
  const operations = new Map();
  let failContext = true;
  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.startsWith('SELECT i.id FROM ingredients')) return { rows: [{ id: params[0] }] };
        if (query.includes('INSERT INTO registry_operations')) {
          if (!operations.has(params[0])) operations.set(params[0], {
            actor_account_id: params[3], operation_type: params[2], payload_hash: params[4], state: params[5],
          });
          return { rows: {} };
        }
        if (query.startsWith('SELECT actor_account_id')) return { rows: [operations.get(params[0])] };
        if (query.includes('FROM ingredient_versions v WHERE v.ingredient_id')) {
          const version = rows.get('ingredient_versions');
          const operation = version && operations.get(version[0]);
          return { rows: version && operation.state === 'COMPLETE' ? [{ id: version[0] }] : [] };
        }
        const insert = query.match(/INSERT INTO (ingredient_versions|specification_context|audit_events)/);
        if (insert) {
          if (insert[1] === 'specification_context' && failContext) {
            failContext = false;
            throw new Error('injected context failure');
          }
          if (!rows.has(insert[1])) rows.set(insert[1], [...params]);
          return { rows: {} };
        }
        const verify = query.match(/SELECT (?:id|ingredient_version_id) AS id FROM (ingredient_versions|specification_context|audit_events)/);
        if (verify) {
          const stored = rows.get(verify[1]);
          return { rows: stored && JSON.stringify(stored.filter((value) => value !== null)) === JSON.stringify(params)
            ? [{ id: stored[0] }] : [] };
        }
        if (query.startsWith('UPDATE registry_operations')) {
          operations.get(params[1]).state = params[0];
          return { rows: {} };
        }
        if (query.startsWith('SELECT state FROM registry_operations')) return { rows: [operations.get(params[0])] };
        throw new Error(`Unexpected SQL: ${query}`);
      },
    };
  };
  try {
    const ingredientId = '00000000-0000-4000-8000-000000000010';
    const input = {
      requestId: '00000000-0000-4000-8000-000000000011', ingredientId, versionNumber: 1,
      effectiveDate: '2026-01-01', formulationText: 'Example', verificationStatus: 'UNKNOWN',
      declarationCompleteness: 'UNKNOWN', supplierName: 'Example', supplierReference: 'EX',
      declarations: [], components: [], evidence: [],
    };
    await assert.rejects(createVersion(input, 'admin'), /injected context failure/);
    assert.equal(operations.get(input.requestId).state, 'PENDING');
    assert.deepEqual(await listIngredientVersions(ingredientId, 100), []);
    await createVersion(input, 'admin');
    assert.equal(operations.get(input.requestId).state, 'COMPLETE');
    assert.deepEqual(await listIngredientVersions(ingredientId, 100), [{ id: input.requestId }]);
  } finally {
    sql.prepare = original;
  }
});
