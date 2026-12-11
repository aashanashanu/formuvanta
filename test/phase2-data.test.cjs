const assert = require('node:assert/strict');
const test = require('node:test');
const { DOMAIN_SCHEMA } = require('../src/db/migrations/002-domain-schema.ts');
const { nutricraftSeed } = require('../src/db/seed/nutricraft.ts');
const { executeSeed } = require('../src/db/seed/execute.ts');
const { assertNoNonDemoData, demoSeedIdsByTable, hasJiraAdminPermission } = require('../src/db/seed/policy.ts');

const byTable = (rows, table) => rows.filter((row) => row.table === table).map((row) => row.values);

test('domain migrations contain one unique idempotent operation per required table', () => {
  const expected = [
    'suppliers', 'ingredients', 'ingredient_versions', 'allergens', 'version_allergens',
    'ingredient_components', 'recipes', 'recipe_ingredients', 'products', 'product_recipes',
    'product_labels', 'label_allergens', 'facilities', 'production_lots', 'lot_consumptions',
    'shipments', 'shipment_lots', 'change_events', 'impact_assessments', 'impact_findings',
    'evidence_documents', 'quality_tasks', 'approvals', 'jira_links', 'audit_events',
  ];
  assert.equal(new Set(DOMAIN_SCHEMA.map((operation) => operation.name)).size, expected.length);
  assert.deepEqual(DOMAIN_SCHEMA.map((operation) =>
    operation.ddl.match(/^CREATE TABLE IF NOT EXISTS (\w+)/)?.[1]), expected);
});

test('seed is deterministic and preserves the suggested dataset sizes', () => {
  const rows = nutricraftSeed();
  assert.deepEqual(rows, nutricraftSeed());
  for (const [table, count] of Object.entries({
    suppliers: 8, ingredients: 30, ingredient_versions: 40, allergens: 9,
    recipes: 15, products: 20, product_labels: 20, facilities: 3,
    production_lots: 30, shipments: 15, change_events: 5,
  })) {
    assert.equal(byTable(rows, table).length, count, table);
  }
  for (const row of rows) {
    assert.match(row.values.id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  }
});

test('synthetic chocolate change traces through nested ingredients, products, lots and shipments', () => {
  const rows = nutricraftSeed();
  const chocolate = byTable(rows, 'ingredients').find((row) => row.name === 'Dark Chocolate');
  const blend = byTable(rows, 'ingredients').find((row) => row.name === 'Chocolate Blend');
  const versions = byTable(rows, 'ingredient_versions');
  const chocolateV1 = versions.find((row) => row.ingredient_id === chocolate.id && row.version_number === 1);
  const chocolateV2 = versions.find((row) => row.ingredient_id === chocolate.id && row.version_number === 2);
  const blendV1 = versions.find((row) => row.ingredient_id === blend.id && row.version_number === 1);
  const soy = byTable(rows, 'allergens').find((row) => row.code === 'SOY');
  const declarations = byTable(rows, 'version_allergens');
  assert.equal(declarations.some((row) => row.ingredient_version_id === chocolateV1.id && row.allergen_id === soy.id), false);
  assert.ok(declarations.some((row) => row.ingredient_version_id === chocolateV2.id && row.allergen_id === soy.id && row.declaration_type === 'CONTAINS'));
  assert.ok(byTable(rows, 'ingredient_components').some((row) =>
    row.parent_version_id === blendV1.id && row.component_version_id === chocolateV1.id));
  const recipe = byTable(rows, 'recipe_ingredients').find((row) => row.ingredient_version_id === blendV1.id);
  const product = byTable(rows, 'product_recipes').find((row) => row.recipe_id === recipe.recipe_id);
  const lot = byTable(rows, 'production_lots').find((row) => row.product_id === product.product_id);
  assert.ok(byTable(rows, 'lot_consumptions').some((row) =>
    row.production_lot_id === lot.id && row.ingredient_version_id === chocolateV1.id));
  assert.ok(byTable(rows, 'shipment_lots').some((row) => row.production_lot_id === lot.id));
  assert.ok(byTable(rows, 'label_allergens').every((row) => row.allergen_id !== soy.id));
});

test('every synthetic relationship refers to a row in its target table', () => {
  const rows = nutricraftSeed();
  const relations = {
    ingredients: { supplier_id: 'suppliers' },
    ingredient_versions: { ingredient_id: 'ingredients' },
    version_allergens: { ingredient_version_id: 'ingredient_versions', allergen_id: 'allergens' },
    ingredient_components: { parent_version_id: 'ingredient_versions', component_ingredient_id: 'ingredients', component_version_id: 'ingredient_versions' },
    recipe_ingredients: { recipe_id: 'recipes', ingredient_version_id: 'ingredient_versions' },
    product_recipes: { product_id: 'products', recipe_id: 'recipes' },
    product_labels: { product_id: 'products' },
    label_allergens: { product_label_id: 'product_labels', allergen_id: 'allergens' },
    production_lots: { facility_id: 'facilities', product_id: 'products' },
    lot_consumptions: { production_lot_id: 'production_lots', ingredient_version_id: 'ingredient_versions' },
    shipment_lots: { shipment_id: 'shipments', production_lot_id: 'production_lots' },
    change_events: { ingredient_id: 'ingredients', previous_version_id: 'ingredient_versions', proposed_version_id: 'ingredient_versions' },
    evidence_documents: { ingredient_version_id: 'ingredient_versions' },
  };
  for (const [table, fields] of Object.entries(relations)) {
    for (const [field, target] of Object.entries(fields)) {
      const ids = new Set(byTable(rows, target).map((row) => row.id));
      for (const row of byTable(rows, table)) {
        assert.ok(ids.has(row[field]), `${table}.${field}: ${row[field]}`);
      }
    }
  }
});

test('demo seed refuses installations holding non-demo records and requires explicit Jira admin permission', () => {
  assert.doesNotThrow(() => assertNoNonDemoData({ suppliers: 0, ingredients: 0, products: 0 }));
  assert.throws(() => assertNoNonDemoData({ suppliers: 0, ingredients: 1, products: 0 }), /ingredients/);
  const ids = demoSeedIdsByTable([{ table: 'products', values: { id: 'p1' } }, { table: 'recipes', values: { id: 'r1' } }]);
  assert.deepEqual(ids.get('products'), ['p1']);
  assert.equal(ids.has('recipes'), false);
  assert.equal(hasJiraAdminPermission({ permissions: { ADMINISTER: { havePermission: true } } }), true);
  for (const response of [null, {}, { permissions: { ADMINISTER: { havePermission: false } } }]) {
    assert.equal(hasJiraAdminPermission(response), false);
  }
});

test('repeat seed preserves existing data and rejects conflicting records', async () => {
  const saved = new Map();
  const insertQueries = [];
  const database = {
    async exists(_query, values) {
      return JSON.stringify(saved.get(values[0])) === JSON.stringify(values);
    },
    async insert(query, values) {
      insertQueries.push(query);
      if (saved.has(values[0])) throw new Error('duplicate key');
      saved.set(values[0], values);
    },
  };
  const rows = [
    { table: 'suppliers', values: { id: 'id-1', name: "Synthetic 'name'" } },
    { table: 'ingredient_versions', values: { id: 'version-1', ingredient_id: 'ingredient-1', version_number: 1 } },
    { table: 'ingredient_versions', values: { id: 'version-2', ingredient_id: 'ingredient-1', version_number: 2 } },
  ];
  await executeSeed(rows, database);
  await executeSeed(rows, database);
  assert.equal(insertQueries.length, rows.length);
  assert.ok(insertQueries[0].includes('VALUES (?, ?)'));
  assert.ok(!insertQueries[0].includes(rows[0].values.name));
  await assert.rejects(executeSeed([{ table: 'suppliers', values: { id: 'id-1', name: 'changed' } }], database), /duplicate key/);
  assert.deepEqual(saved.get('id-1'), ['id-1', "Synthetic 'name'"]);
  assert.deepEqual(saved.get('version-1'), ['version-1', 'ingredient-1', 1]);
  assert.deepEqual(saved.get('version-2'), ['version-2', 'ingredient-1', 2]);
});
