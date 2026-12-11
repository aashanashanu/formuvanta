const assert = require('node:assert/strict');
const test = require('node:test');

const uuid = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const {
  parseFacility, parseProduct, parseProductLabel, parseProductionLot, parseRecipe, parseShipment,
} = require('../src/domain/registry-input.ts');
const { buildImpactGraph } = require('../src/domain/impact-graph.ts');

test('Phase 5 management inputs validate references, dates, and immutable label declarations', () => {
  assert.deepEqual(parseRecipe({
    requestId: uuid(1), name: 'Blend', ingredientVersionIds: [uuid(6)],
  }), { requestId: uuid(1), name: 'Blend', ingredientVersionIds: [uuid(6)] });
  assert.equal(parseProduct({
    requestId: uuid(2), name: 'Bar', sku: 'BAR-1', recipeIds: [uuid(20)],
  }).sku, 'BAR-1');
  assert.equal(parseFacility({ requestId: uuid(3), name: 'Plant', reference: 'PLANT-1' }).reference, 'PLANT-1');
  assert.equal(parseProductionLot({
    requestId: uuid(4), facilityId: uuid(3), productId: uuid(2), lotCode: 'LOT-1', producedOn: '2026-03-01',
    consumptions: [{ ingredientVersionId: uuid(6), supplierLotCode: 'SUP-LOT-1' }],
  }).consumptions[0].ingredientVersionId, uuid(6));
  assert.equal(parseProductLabel({
    requestId: uuid(7), productId: uuid(2), versionNumber: 1, effectiveDate: '2026-03-01',
    labelText: 'Label', declarations: [{ allergenId: uuid(9), declarationType: 'CROSS_CONTACT' }],
  }).versionNumber, 1);
  assert.equal(parseShipment({
    requestId: uuid(10), reference: 'SHIP-1', shippedOn: '2026-03-01', status: 'PLANNED',
    productionLotIds: [uuid(4)],
  }).status, 'PLANNED');

  assert.throws(() => parseProductionLot({
    requestId: uuid(4), facilityId: uuid(3), productId: uuid(2), lotCode: 'LOT-1', producedOn: '2026-02-30',
    consumptions: [{ ingredientVersionId: uuid(6), supplierLotCode: 'SUP-LOT-1' }],
  }), /valid YYYY-MM-DD/);
  assert.throws(() => parseShipment({
    requestId: uuid(10), reference: 'SHIP-1', shippedOn: '2026-03-01', status: 'RELEASED',
    productionLotIds: [uuid(4)],
  }), /Shipment status/);
  assert.throws(() => parseRecipe({ requestId: uuid(1), name: 'Empty', ingredientVersionIds: [] }), /at least one/);
  assert.throws(() => parseProductLabel({
    requestId: uuid(7), productId: uuid(2), versionNumber: 1, effectiveDate: '2026-03-01',
    labelText: 'Label', declarations: [{ allergenId: uuid(9), declarationType: 'SAFE' }],
  }), /declaration type/);
});

test('Phase 5 explorer renders persisted relationship chains, not root-to-finding shortcuts', () => {
  const root = uuid(1);
  const recipe = uuid(2);
  const product = uuid(3);
  const label = uuid(4);
  const lot = uuid(5);
  const shipment = uuid(6);
  const assessment = {
    comparison: { after: { ingredientId: root } },
    findings: [
      { id: 'f-root', entityType: 'INGREDIENT', entityId: root, entityName: 'Soy', severity: 'HIGH', description: 'Changed', evidenceReferences: [] },
      { id: 'f-recipe', entityType: 'RECIPE', entityId: recipe, entityName: 'Blend recipe', severity: 'HIGH', description: 'Uses soy', evidenceReferences: [] },
      { id: 'f-product', entityType: 'PRODUCT', entityId: product, entityName: 'Snack bar', severity: 'HIGH', description: 'Uses recipe', evidenceReferences: [] },
      { id: 'f-label', entityType: 'LABEL', entityId: label, entityName: 'Label v1', severity: 'HIGH', description: 'Label requires review', evidenceReferences: [] },
      { id: 'f-shipment', entityType: 'SHIPMENT', entityId: shipment, entityName: 'Shipment 1', severity: 'LOW', description: 'Historical', evidenceReferences: [] },
    ],
    paths: [
      {
        rootIngredientId: root, ingredientIds: [root], recipeId: recipe, productId: product,
        labelId: label, productionLotId: null, shipmentId: null, indirect: false,
        edges: [
          { sourceType: 'INGREDIENT', sourceId: root, relationship: 'USED_IN_RECIPE', targetType: 'RECIPE', targetId: recipe },
          { sourceType: 'RECIPE', sourceId: recipe, relationship: 'USED_IN_PRODUCT', targetType: 'PRODUCT', targetId: product },
          { sourceType: 'PRODUCT', sourceId: product, relationship: 'HAS_LABEL', targetType: 'LABEL', targetId: label },
        ],
      },
      {
        rootIngredientId: root, ingredientIds: [root], recipeId: null, productId: null,
        labelId: null, productionLotId: lot, shipmentId: shipment, indirect: false,
        edges: [
          { sourceType: 'INGREDIENT', sourceId: root, relationship: 'CONSUMED_BY_LOT', targetType: 'PRODUCTION_LOT', targetId: lot },
          { sourceType: 'PRODUCTION_LOT', sourceId: lot, relationship: 'INCLUDED_IN_SHIPMENT', targetType: 'SHIPMENT', targetId: shipment },
        ],
      },
    ],
  };
  const graph = buildImpactGraph(assessment, 'Snack bar', 'ALL');
  assert.equal(graph.findingCount, 1);
  assert.deepEqual(graph.edges.map(({ source, target }) => [source, target]), [
    [`INGREDIENT:${root}`, `RECIPE:${recipe}`],
    [`RECIPE:${recipe}`, `PRODUCT:${product}`],
  ]);
  assert.equal(graph.edges.some((edge) => edge.source === `INGREDIENT:${root}` && edge.target === `PRODUCT:${product}`), false);
  assert.equal(graph.nodes.some((node) => node.entityType === 'LABEL'), false);

  const severityFiltered = buildImpactGraph(assessment, '', 'LOW');
  assert.equal(severityFiltered.findingCount, 1);
  assert.deepEqual(severityFiltered.edges.map(({ source, target }) => [source, target]), [
    [`INGREDIENT:${root}`, `PRODUCTION_LOT:${lot}`],
    [`PRODUCTION_LOT:${lot}`, `SHIPMENT:${shipment}`],
  ]);
});
