const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const test = require('node:test');
const { sql } = require('@forge/sql');

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './names' ? `${specifier}.ts` : specifier, context);
  },
});

const { listProductsAndLabels, listProductionAndShipments } = require('../src/db/repositories/ui.ts');

test('product registry retains each immutable label version and scopes declarations to it', async () => {
  const original = sql.prepare;
  const rows = [
    {
      product_id: 'p1', product_name: 'Snack bar', sku: 'BAR-1', label_id: 'l1',
      label_version: 1, effective_date: '2025-01-01', label_text: 'Old label',
      declaration_type: 'CONTAINS', allergen_name: 'Milk',
    },
    {
      product_id: 'p1', product_name: 'Snack bar', sku: 'BAR-1', label_id: 'l1',
      label_version: 1, effective_date: '2025-01-01', label_text: 'Old label',
      declaration_type: 'MAY_CONTAIN', allergen_name: 'Soy',
    },
    {
      product_id: 'p1', product_name: 'Snack bar', sku: 'BAR-1', label_id: 'l2',
      label_version: 2, effective_date: '2026-01-01', label_text: 'New label',
      declaration_type: 'CROSS_CONTACT', allergen_name: 'Peanut',
    },
  ];
  let query = '';
  sql.prepare = (text) => {
    query = text;
    return { async execute() { return { rows }; } };
  };
  try {
    const result = await listProductsAndLabels();
    assert.equal(result.length, 2);
    assert.deepEqual(result.map((item) => item.labelVersion), [1, 2]);
    assert.deepEqual(result[0].declarations, ['Milk: CONTAINS', 'Soy: MAY_CONTAIN']);
    assert.deepEqual(result[1].declarations, ['Peanut: CROSS_CONTACT']);
    assert.match(query, /pl\.version_number/);
    assert.match(query, /o\.target_id = pl\.id/);
    assert.match(query, /LEFT JOIN \(\s*SELECT pl\.\* FROM product_labels pl\s*LEFT JOIN registry_operations o ON o\.target_id = pl\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) pl ON pl\.product_id = p\.id/);
    assert.match(query, /LEFT JOIN \(\s*SELECT la\.\* FROM label_allergens la\s*LEFT JOIN registry_operations o ON o\.target_id = la\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) la ON la\.product_label_id = pl\.id/);
    assert.doesNotMatch(query, /ON[^\n]*\n\s+AND NOT EXISTS/);
  } finally {
    sql.prepare = original;
  }
});

test('production and shipment reads filter pending writes without subqueries in join conditions', async () => {
  const original = sql.prepare;
  const queries = [];
  sql.prepare = (text) => {
    queries.push(text);
    return { async execute() { return { rows: [] }; } };
  };
  try {
    await listProductionAndShipments();
    assert.equal(queries.length, 1);
    assert.match(queries[0], /LEFT JOIN \(\s*SELECT lc\.\* FROM lot_consumptions lc\s*LEFT JOIN registry_operations o ON o\.target_id = lc\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) lc ON lc\.production_lot_id = pl\.id/);
    assert.match(queries[0], /LEFT JOIN \(\s*SELECT sl\.\* FROM shipment_lots sl\s*LEFT JOIN registry_operations o ON o\.target_id = sl\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) sl ON sl\.production_lot_id = pl\.id/);
    assert.match(queries[0], /LEFT JOIN \(\s*SELECT s\.\* FROM shipments s\s*LEFT JOIN registry_operations o ON o\.target_id = s\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) s ON s\.id = sl\.shipment_id/);
    assert.doesNotMatch(queries[0], /ON[^\n]*\n\s+AND NOT EXISTS/);
  } finally {
    sql.prepare = original;
  }
});
