const assert = require('node:assert/strict');
const test = require('node:test');
const { parseVersion } = require('../src/domain/registry-input.ts');
const { assertAcyclicComponents } = require('../src/domain/component-validation.ts');

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const version = () => ({
  requestId: uuid(1), ingredientId: uuid(2), versionNumber: 2, effectiveDate: '2025-02-28',
  formulationText: 'Synthetic blend', verificationStatus: 'UNVERIFIED', declarationCompleteness: 'UNKNOWN',
  supplierName: 'Supplier', supplierReference: 'ref', declarations: [], components: [], evidence: [],
});

test('version validation preserves unresolved statuses and rejects invalid dates and duplicate declarations', () => {
  const valid = version();
  assert.equal(parseVersion(valid).verificationStatus, 'UNVERIFIED');
  assert.equal(parseVersion(valid).declarationCompleteness, 'UNKNOWN');
  assert.throws(() => parseVersion({ ...valid, effectiveDate: '2025-02-30' }), /valid YYYY-MM-DD/);
  const declaration = { allergenId: uuid(3), declarationType: 'CONTAINS', evidenceStatus: 'DECLARED' };
  assert.throws(() => parseVersion({ ...valid, declarations: [declaration, declaration] }), /duplicates/);
  assert.throws(() => parseVersion({ ...valid, declarations: [{ ...declaration, declarationType: 'SAFE' }] }), /declaration type/);
});

test('component validation rejects cycles and mismatched versions without rejecting a shared dependency', async () => {
  const nodes = {
    b1: { ingredientId: 'b', components: [{ ingredientId: 'd', versionId: 'd1' }] },
    c1: { ingredientId: 'c', components: [{ ingredientId: 'd', versionId: 'd1' }] },
    d1: { ingredientId: 'd', components: [] },
    a1: { ingredientId: 'a', components: [] },
    e1: { ingredientId: 'e', components: [{ ingredientId: 'a', versionId: 'a1' }] },
  };
  const load = async (id) => nodes[id];
  await assertAcyclicComponents('a', [{ ingredientId: 'b', versionId: 'b1' }, { ingredientId: 'c', versionId: 'c1' }], load);
  await assert.rejects(assertAcyclicComponents('a', [{ ingredientId: 'e', versionId: 'e1' }], load), /cycle/);
  await assert.rejects(assertAcyclicComponents('a', [{ ingredientId: 'c', versionId: 'b1' }], load), /does not belong/);
});
