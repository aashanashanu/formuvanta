const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const test = require('node:test');
const { sql } = require('@forge/sql');

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../../domain/component-validation' ? `${specifier}.ts` : specifier, context);
  },
});

const {
  createFacility, createProduct, createProductLabel, createProductionLot, createRecipe, createShipment,
} = require('../src/db/repositories/registry-write.ts');

function createSqlMock() {
  const names = [
    'suppliers', 'ingredients', 'ingredient_versions', 'allergens', 'recipes', 'recipe_ingredients',
    'products', 'product_recipes', 'product_labels', 'label_allergens', 'facilities',
    'production_lots', 'lot_consumptions', 'shipments', 'shipment_lots', 'evidence_documents', 'audit_events',
  ];
  const tables = new Map(names.map((name) => [name, new Map()]));
  const operations = new Map();

  function getTable(name) {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  }

  return {
    tables,
    operations,
    prepare(query) {
      let params = [];
      return {
        bindParams(...values) { params = values; return this; },
        async execute() {
          if (query.startsWith('INSERT INTO registry_operations')) {
            if (!operations.has(params[0])) operations.set(params[0], {
              actor_account_id: params[3], operation_type: params[2], payload_hash: params[4], state: params[5],
            });
            return { rows: [] };
          }
          if (query.startsWith('SELECT actor_account_id')) {
            return { rows: operations.has(params[0]) ? [operations.get(params[0])] : [] };
          }
          if (query.startsWith('UPDATE registry_operations')) {
            const operation = operations.get(params[1]);
            if (operation?.actor_account_id === params[2] && operation.state === params[3]) operation.state = params[0];
            return { rows: [] };
          }
          if (query.startsWith('SELECT state FROM registry_operations')) {
            return { rows: operations.has(params[0]) ? [operations.get(params[0])] : [] };
          }
          const existing = query.match(/^SELECT id FROM ([a-z_]+) WHERE id = \?/);
          if (existing) return { rows: getTable(existing[1]).has(params[0]) ? [{ id: params[0] }] : [] };
          const insert = query.match(/^INSERT INTO ([a-z_]+) \(([^)]+)\)/);
          if (insert) {
            const columns = insert[2].split(',').map((column) => column.trim());
            const row = Object.fromEntries(columns.map((column, index) => [column, params[index]]));
            const table = getTable(insert[1]);
            if (!table.has(row.id)) table.set(row.id, row);
            return { rows: [] };
          }
          const verify = query.match(/^SELECT ([a-z_]+) AS id FROM ([a-z_]+) WHERE (.+)$/);
          if (verify) {
            const columns = verify[3].split(' AND ').map((predicate) => predicate.match(/^([a-z_]+) (?:= \?|IS NULL)$/)?.[1]);
            let parameter = 0;
            const predicates = query.match(/(?:[a-z_]+ = \?|[a-z_]+ IS NULL)/g) ?? [];
            const expected = new Map(predicates.map((predicate, index) => {
              const column = columns[index];
              return [column, predicate.endsWith('IS NULL') ? null : params[parameter++]];
            }));
            const rows = [...getTable(verify[2]).values()].filter((row) =>
              [...expected].every(([column, value]) => row[column] === value));
            return { rows: rows.map((row) => ({ id: row[verify[1]] })) };
          }
          throw new Error(`Unexpected SQL in management write test: ${query}`);
        },
      };
    },
  };
}

test('admin management writes preserve relationships and publish idempotently', async () => {
  const original = sql.prepare;
  const mock = createSqlMock();
  sql.prepare = mock.prepare.bind(mock);
  try {
    const actor = 'jira-admin';
    const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
    const recipe = { requestId: id(1), name: 'Blend', ingredientVersionIds: [id(6)] };
    const product = { requestId: id(2), name: 'Snack bar', sku: 'BAR-1', recipeIds: [recipe.requestId] };
    const facility = { requestId: id(3), name: 'Plant', reference: 'PLANT-1' };
    const lot = {
      requestId: id(4), facilityId: facility.requestId, productId: product.requestId,
      lotCode: 'LOT-1', producedOn: '2026-03-01',
      consumptions: [{ ingredientVersionId: id(6), supplierLotCode: 'SUP-LOT-1' }],
    };
    const shipment = {
      requestId: id(5), reference: 'SHIP-1', shippedOn: '2026-03-02', status: 'PLANNED',
      productionLotIds: [lot.requestId],
    };
    const ingredientVersionId = id(6);
    mock.tables.get('ingredient_versions').set(ingredientVersionId, { id: ingredientVersionId });
    const allergenId = id(7);
    mock.tables.get('allergens').set(allergenId, { id: allergenId });

    await createRecipe(recipe, actor);
    await createProduct(product, actor);
    await createProductLabel({
      requestId: id(10), productId: product.requestId, versionNumber: 1,
      effectiveDate: '2026-03-01', labelText: 'Immutable text',
      declarations: [{ allergenId, declarationType: 'CONTAINS' }],
    }, actor);
    await createFacility(facility, actor);
    await createProductionLot(lot, actor);
    await createShipment(shipment, actor);

    assert.equal(mock.tables.get('recipes').get(id(1)).status, 'ACTIVE');
    assert.equal([...mock.tables.get('recipe_ingredients').values()][0].ingredient_version_id, ingredientVersionId);
    assert.equal([...mock.tables.get('product_recipes').values()][0].recipe_id, recipe.requestId);
    assert.equal(mock.tables.get('product_labels').get(id(10)).label_text, 'Immutable text');
    assert.equal([...mock.tables.get('label_allergens').values()][0].declaration_type, 'CONTAINS');
    assert.equal(mock.tables.get('production_lots').get(id(4)).status, 'RECORDED');
    assert.equal([...mock.tables.get('lot_consumptions').values()][0].ingredient_version_id, ingredientVersionId);
    assert.equal([...mock.tables.get('shipment_lots').values()][0].production_lot_id, lot.requestId);
    assert.equal([...mock.operations.values()].every((operation) => operation.state === 'COMPLETE'), true);

    await createShipment(shipment, actor);
    assert.equal(mock.tables.get('shipments').size, 1);
    assert.equal(mock.tables.get('audit_events').size, 6);
    await assert.rejects(createShipment({ ...shipment, reference: 'CHANGED' }, actor), /Idempotency key/);
    await assert.rejects(createProductionLot({
      ...lot, requestId: id(14),
      consumptions: [{ ingredientVersionId: id(99), supplierLotCode: 'INVALID' }],
    }, actor), /does not exist or is not published/);
    assert.equal(mock.operations.has(id(14)), false);
  } finally {
    sql.prepare = original;
  }
});
