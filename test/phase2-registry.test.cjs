const assert = require('node:assert/strict');
const test = require('node:test');
const { sql } = require('@forge/sql');
const { listSuppliers, listIngredients, listIngredientVersions } = require('../src/db/repositories/registry.ts');

test('registry bounds result sizes and binds the supplier ID without binding LIMIT', async () => {
  const original = sql.prepare;
  const calls = [];
  sql.prepare = (query) => {
    const call = { query, params: [] };
    calls.push(call);
    return {
      bindParams(...params) { call.params = params; return this; },
      async execute() { return { rows: [{ id: 'one' }, { id: 'two' }, { id: 'three' }] }; },
    };
  };
  try {
    const supplierId = 'c7519f3c-3bf5-4db4-b032-f8ae464be58b';
    assert.equal((await listSuppliers(2)).length, 2);
    assert.equal((await listIngredients(supplierId, 1)).length, 1);
    assert.equal((await listIngredientVersions(supplierId, 3)).length, 3);
    assert.match(calls[0].query, /LIMIT 100/);
    assert.match(calls[1].query, /supplier_id = \?/);
    assert.deepEqual(calls[1].params, [supplierId]);
    assert.match(calls[2].query, /ingredient_id = \?/);
    assert.deepEqual(calls[2].params, [supplierId]);
    await assert.rejects(listSuppliers(101), /limit/);
    await assert.rejects(listIngredients('invalid', 1), /supplierId/);
    await assert.rejects(listIngredientVersions('invalid', 1), /ingredientId/);
    assert.equal(calls.length, 3);
  } finally {
    sql.prepare = original;
  }
});
