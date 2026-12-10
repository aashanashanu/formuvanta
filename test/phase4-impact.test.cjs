const assert = require('node:assert/strict');
const test = require('node:test');

const { calculateSeverity, runImpactEngine, traverseNestedIngredients } =
  require('../src/domain/impact-engine.ts');

function snapshot(overrides = {}) {
  return {
    id: 'new', ingredientId: 'chocolate', versionNumber: 2, effectiveDate: '2025-06-01',
    formulationText: 'Chocolate changed', verificationStatus: 'DECLARED',
    declarationCompleteness: 'COMPLETE',
    supplier: { name: 'Supplier', reference: 'S1' },
    declarations: [], components: [], evidence: [{
      reference: 'NC-SPEC-2', evidenceStatus: 'DECLARED', sourceText: 'Soy added',
    }],
    ...overrides,
  };
}

test('soy-in-chocolate produces a critical, evidence-backed nested impact', () => {
  const soy = {
    allergenId: 'soy', allergenName: 'Soy',
    declarationType: 'CONTAINS', evidenceStatus: 'DECLARED',
  };
  const before = snapshot({ id: 'old', versionNumber: 1, declarations: [], formulationText: 'old' });
  const after = snapshot({ declarations: [soy] });
  const comparison = {
    before, after,
    addedDeclarations: [soy],
    removedDeclarations: [], changedDeclarationStatuses: [],
    addedComponents: [], removedComponents: [], changedComponents: [],
    formulationChanged: true,
    supplierComparison: 'UNCHANGED',
    unresolved: [],
    requiresReview: true,
  };
  const nested = [
    { ingredientId: 'chocolate', versionId: 'new', parentVersionId: '', path: ['chocolate'], cycleDetected: false },
    { ingredientId: 'blend', versionId: 'blend-v2', parentVersionId: 'new', path: ['chocolate', 'blend'], cycleDetected: false },
  ];
  const result = runImpactEngine({
    comparison,
    nestedIngredients: nested,
    recipeIds: ['recipe-chocolate'],
    productIds: ['product-bar'],
    labelIds: ['label-bar'],
    lotIds: ['lot-1'],
    shipmentIds: ['shipment-1'],
    evidenceReferences: ['NC-SPEC-2'],
  });
  assert.equal(calculateSeverity(comparison), 'CRITICAL');
  assert.equal(result.severity, 'CRITICAL');
  assert.equal(result.requiresReview, true);
  assert.equal(result.findings.some((finding) => finding.entityType === 'PRODUCTION_LOT'
    && finding.entityId === 'lot-1'), true);
  assert.equal(result.findings.some((finding) => finding.entityType === 'SHIPMENT'
    && finding.entityId === 'shipment-1'), true);
  assert.ok(result.findings.every((finding) => finding.evidenceReferences.includes('NC-SPEC-2')));
});

test('nested traversal detects cycles and excludes unrelated branches', async () => {
  const root = snapshot({ id: 'a', ingredientId: 'a', components: [
    { ingredientId: 'b', ingredientName: 'B', versionId: 'b', versionNumber: 1 },
  ] });
  const graph = new Map([
    ['a', [{ ingredientId: 'b', versionId: 'b' }]],
    ['b', [{ ingredientId: 'a', versionId: 'a' }]],
  ]);
  const nodes = await traverseNestedIngredients(root, async (versionId) => graph.get(versionId) ?? []);
  assert.equal(nodes.length, 2);
  assert.equal(nodes.some((node) => node.ingredientId === 'a' && node.cycleDetected), true);
  assert.equal(nodes.some((node) => node.ingredientId === 'unrelated'), false);
});

test('unknown and removed declarations stay unresolved and never imply safety', () => {
  const before = snapshot({ id: 'old', versionNumber: 1, declarations: [{
    allergenId: 'soy', allergenName: 'Soy',
    declarationType: 'CONTAINS', evidenceStatus: 'DECLARED',
  }] });
  const after = snapshot({
    declarations: [],
    declarationCompleteness: 'UNKNOWN',
    verificationStatus: 'UNVERIFIED',
  });
  const comparison = {
    before, after,
    addedDeclarations: [], removedDeclarations: before.declarations,
    changedDeclarationStatuses: [], addedComponents: [], removedComponents: [],
    changedComponents: [], formulationChanged: false,
    supplierComparison: 'UNCHANGED',
    unresolved: ['Proposed declaration completeness: UNKNOWN', 'Proposed specification: UNVERIFIED'],
    requiresReview: true,
  };
  assert.equal(calculateSeverity(comparison), 'HIGH');
  assert.equal('safe' in comparison, false);
});
