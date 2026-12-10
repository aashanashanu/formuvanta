const assert = require('node:assert/strict');
const test = require('node:test');
const { compareSpecifications } = require('../src/domain/compare-specifications.ts');

function snapshot(overrides = {}) {
  return {
    id: 'old', ingredientId: 'ingredient', versionNumber: 1, effectiveDate: '2025-01-01',
    formulationText: 'same', verificationStatus: 'DECLARED', declarationCompleteness: 'COMPLETE',
    supplier: { name: 'Supplier', reference: 'S1' },
    declarations: [], components: [], evidence: [{ reference: 'doc', evidenceStatus: 'DECLARED', sourceText: 'source' }],
    ...overrides,
  };
}
const soy = { allergenId: 'soy', allergenName: 'Soy', declarationType: 'CONTAINS', evidenceStatus: 'DECLARED' };

test('comparison reports added soy and preserves its source evidence', () => {
  const before = snapshot();
  const after = snapshot({ id: 'new', versionNumber: 2, declarations: [soy] });
  const result = compareSpecifications(before, after);
  assert.deepEqual(result.addedDeclarations, [soy]);
  assert.equal(result.removedDeclarations.length, 0);
  assert.equal(result.requiresReview, true);
  assert.deepEqual(result.after.evidence, after.evidence);
});

test('removed declarations and changed declaration types require review, never a safety conclusion', () => {
  const before = snapshot({ declarations: [soy] });
  const after = snapshot({ id: 'new', declarations: [{ ...soy, declarationType: 'CROSS_CONTACT' }] });
  const result = compareSpecifications(before, after);
  assert.deepEqual(result.removedDeclarations, [soy]);
  assert.equal(result.addedDeclarations[0].declarationType, 'CROSS_CONTACT');
  assert.equal(result.requiresReview, true);
  assert.equal('safe' in result, false);
});

test('missing and unverified evidence remain unresolved even without a declaration change', () => {
  const before = snapshot({ declarationCompleteness: 'UNKNOWN', supplier: null });
  const after = snapshot({ id: 'new', verificationStatus: 'UNVERIFIED', evidence: [] });
  const result = compareSpecifications(before, after);
  assert.equal(result.supplierComparison, 'UNKNOWN');
  assert.ok(result.unresolved.some((item) => item.includes('UNKNOWN')));
  assert.ok(result.unresolved.some((item) => item.includes('UNVERIFIED')));
  assert.ok(result.unresolved.some((item) => item.includes('no source evidence')));
  assert.equal(result.requiresReview, true);
});

test('component version and supplier changes are distinct and different ingredients are rejected', () => {
  const component = { ingredientId: 'nested', ingredientName: 'Nested', versionId: 'v1', versionNumber: 1 };
  const before = snapshot({ components: [component] });
  const after = snapshot({ id: 'new', components: [{ ...component, versionId: 'v2', versionNumber: 2 }], supplier: { name: 'Other', reference: 'S1' } });
  const result = compareSpecifications(before, after);
  assert.equal(result.changedComponents.length, 1);
  assert.equal(result.supplierComparison, 'CHANGED');
  assert.throws(() => compareSpecifications(before, snapshot({ id: 'x', ingredientId: 'other' })), /same ingredient/);
});
