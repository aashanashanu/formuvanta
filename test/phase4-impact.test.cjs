const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const test = require('node:test');
const { sql } = require('@forge/sql');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.includes('/formuvanta/src/')
        && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { calculateSeverity, deriveExpectedAllergens, runImpactEngine, traverseNestedIngredients } =
  require('../src/domain/impact-engine.ts');
const {
  loadAssessmentEvidenceReferences, loadImpactPaths, persistAssessmentEvidence, persistImpactPaths,
} = require('../src/db/repositories/impact.ts');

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
    { ingredientId: 'chocolate', versionId: 'new', parentVersionId: '', path: ['chocolate'], versionPath: ['new'], cycleDetected: false },
    { ingredientId: 'blend', versionId: 'blend-v2', parentVersionId: 'new', path: ['chocolate', 'blend'], versionPath: ['new', 'blend-v2'], cycleDetected: false },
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
  assert.equal(nodes.length, 3);
  assert.equal(nodes.some((node) => node.ingredientId === 'a' && node.cycleDetected), true);
  assert.equal(nodes.some((node) => node.ingredientId === 'unrelated'), false);
});

test('shared nested ingredients retain each real path', async () => {
  const root = snapshot({ id: 'a', ingredientId: 'a' });
  const graph = new Map([
    ['a', [{ ingredientId: 'b', versionId: 'b1' }, { ingredientId: 'c', versionId: 'c1' }]],
    ['b1', [{ ingredientId: 'shared', versionId: 'shared1' }]],
    ['c1', [{ ingredientId: 'shared', versionId: 'shared1' }]],
    ['shared1', []],
  ]);
  const nodes = await traverseNestedIngredients(root, async (versionId) => graph.get(versionId) ?? []);
  assert.deepEqual(nodes.filter((node) => node.ingredientId === 'shared').map((node) => node.path), [
    ['a', 'b', 'shared'],
    ['a', 'c', 'shared'],
  ]);
});

test('proposed ingredient version overrides the historical child version in the projected formulation', async () => {
  const root = snapshot({
    id: 'blend-v1',
    ingredientId: 'blend',
    components: [{ ingredientId: 'chocolate', ingredientName: 'Chocolate', versionId: 'chocolate-v1', versionNumber: 1 }],
  });
  const graph = new Map([
    ['blend-v1', [{ ingredientId: 'chocolate', versionId: 'chocolate-v1' }]],
    ['chocolate-v1', []],
    ['chocolate-v2', []],
  ]);
  const nodes = await traverseNestedIngredients(
    root,
    async (versionId) => graph.get(versionId) ?? [],
    new Map([['chocolate', 'chocolate-v2']]),
  );
  assert.deepEqual(nodes.find((node) => node.ingredientId === 'chocolate').versionPath, ['blend-v1', 'chocolate-v2']);
});

test('expected allergen derivation retains declaration types, evidence, and unknowns', () => {
  const summary = deriveExpectedAllergens([
    snapshot({
      declarations: [
        { allergenId: 'soy', allergenName: 'Soy', declarationType: 'CONTAINS', evidenceStatus: 'DECLARED' },
        { allergenId: 'soy', allergenName: 'Soy', declarationType: 'CROSS_CONTACT', evidenceStatus: 'CONFIRMED' },
      ],
    }),
    snapshot({
      id: 'nested',
      ingredientId: 'nested',
      verificationStatus: 'UNVERIFIED',
      declarationCompleteness: 'UNKNOWN',
      declarations: [{
        allergenId: 'milk', allergenName: 'Milk', declarationType: 'MAY_CONTAIN', evidenceStatus: 'UNKNOWN',
      }],
      evidence: [],
    }),
  ], ['Nested ingredient cycle detected.']);
  assert.deepEqual(summary.declarations.map((item) => `${item.allergenId}:${item.declarationType}`), [
    'milk:MAY_CONTAIN', 'soy:CONTAINS', 'soy:CROSS_CONTACT',
  ]);
  assert.ok(summary.unresolved.some((item) => item.includes('UNVERIFIED')));
  assert.ok(summary.unresolved.some((item) => item.includes('UNKNOWN')));
  assert.ok(summary.unresolved.includes('Nested ingredient cycle detected.'));
  assert.deepEqual(summary.evidenceReferences, ['NC-SPEC-2']);
});

test('label mismatch findings are deterministic and never edit declarations', () => {
  const soy = {
    allergenId: 'soy',
    allergenName: 'Soy',
    declarationType: 'CONTAINS',
    evidenceStatus: 'DECLARED',
  };
  const input = {
    comparison: {
      before: snapshot({ id: 'old', versionNumber: 1 }),
      after: snapshot(),
      addedDeclarations: [],
      removedDeclarations: [],
      changedDeclarationStatuses: [],
      addedComponents: [],
      removedComponents: [],
      changedComponents: [],
      formulationChanged: false,
      supplierComparison: 'UNCHANGED',
      unresolved: [],
      requiresReview: false,
    },
    nestedIngredients: [{
      ingredientId: 'chocolate',
      versionId: 'new',
      parentVersionId: '',
      path: ['chocolate'],
      versionPath: ['new'],
      cycleDetected: false,
    }],
    recipeIds: ['recipe'],
    productIds: ['product'],
    labelIds: ['label'],
    lotIds: [],
    shipmentIds: [],
    evidenceReferences: ['SPEC-SOY'],
    labelAssessments: [{
      productId: 'product',
      labelId: 'label',
      expectedDeclarations: [soy],
      declaredDeclarations: [],
      unresolved: [],
      evidenceReferences: ['SPEC-SOY'],
    }],
  };
  const result = runImpactEngine(input);
  const labelFinding = result.findings.find((finding) => finding.entityType === 'LABEL');
  assert.equal(result.severity, 'CRITICAL');
  assert.equal(result.requiresReview, true);
  assert.match(labelFinding.description, /Missing Soy \(CONTAINS\)/);
  assert.deepEqual(input.labelAssessments[0].declaredDeclarations, []);
  assert.deepEqual(labelFinding.evidenceReferences, ['SPEC-SOY']);
});

test('unknown formulation evidence stays unresolved instead of declaring extra label content wrong', () => {
  const result = runImpactEngine({
    comparison: {
      before: snapshot({ id: 'old', versionNumber: 1 }),
      after: snapshot(),
      addedDeclarations: [],
      removedDeclarations: [],
      changedDeclarationStatuses: [],
      addedComponents: [],
      removedComponents: [],
      changedComponents: [],
      formulationChanged: false,
      supplierComparison: 'UNCHANGED',
      unresolved: [],
      requiresReview: false,
    },
    nestedIngredients: [{
      ingredientId: 'chocolate',
      versionId: 'new',
      parentVersionId: '',
      path: ['chocolate'],
      versionPath: ['new'],
      cycleDetected: false,
    }],
    recipeIds: ['recipe'],
    productIds: ['product'],
    labelIds: ['label'],
    lotIds: [],
    shipmentIds: [],
    evidenceReferences: [],
    labelAssessments: [{
      productId: 'product',
      labelId: 'label',
      expectedDeclarations: [],
      declaredDeclarations: [{
        allergenId: 'milk',
        allergenName: 'Milk',
        declarationType: 'CONTAINS',
      }],
      unresolved: ['cocoa declaration completeness is UNKNOWN.'],
      evidenceReferences: [],
    }],
  });
  const labelFinding = result.findings.find((finding) => finding.entityType === 'LABEL');
  assert.match(labelFinding.description, /Unresolved formulation evidence/);
  assert.doesNotMatch(labelFinding.description, /Label-only Milk/);
  assert.ok(result.unresolved.some((item) => item.includes('UNKNOWN')));
});

test('persisted assessment paths and source evidence survive a repository reload', async () => {
  const original = sql.prepare;
  const tables = new Map();
  sql.prepare = (query) => {
    let parameters = [];
    return {
      bindParams(...values) { parameters = values; return this; },
      async execute() {
        if (query.startsWith('INSERT INTO ')) {
          const [, table, columns] = query.match(/^INSERT INTO (\w+) \(([^)]+)\)/);
          const row = Object.fromEntries(columns.split(', ').map((column, index) => [column, parameters[index]]));
          const records = tables.get(table) ?? [];
          if (!records.some((item) => item.id === row.id)) records.push(row);
          tables.set(table, records);
          return { rows: [] };
        }
        const verification = query.match(/^SELECT (\w+) AS id FROM (\w+) WHERE (.+)$/);
        if (verification) {
          const [, key, table, conditions] = verification;
          let parameterIndex = 0;
          const predicates = conditions.split(' AND ').map((condition) => {
            const equality = condition.match(/^(\w+) = \?$/);
            if (equality) return [equality[1], parameters[parameterIndex++]];
            const isNull = condition.match(/^(\w+) IS NULL$/);
            return [isNull[1], null];
          });
          const rows = tables.get(table) ?? [];
          return { rows: rows.filter((row) => predicates.every(([column, value]) => row[column] === value))
            .map((row) => ({ id: row[key] })) };
        }
        if (query.includes('FROM impact_paths')) {
          return { rows: (tables.get('impact_paths') ?? [])
            .filter((row) => row.assessment_id === parameters[0]).sort((a, b) => a.id.localeCompare(b.id)) };
        }
        if (query.includes('FROM impact_path_edges')) {
          return { rows: (tables.get('impact_path_edges') ?? [])
            .filter((row) => parameters.includes(row.path_id))
            .sort((a, b) => a.path_id.localeCompare(b.path_id) || a.sequence_number - b.sequence_number) };
        }
        if (query.includes('SELECT DISTINCT reference FROM evidence_documents')) {
          return { rows: [...new Set((tables.get('evidence_documents') ?? [])
            .filter((row) => row.assessment_id === parameters[0] && row.reference !== parameters[1])
            .map((row) => row.reference))].sort().map((reference) => ({ reference })) };
        }
        throw new Error(`Unexpected SQL in snapshot test: ${query}`);
      },
    };
  };
  const paths = [{
    rootIngredientId: 'ingredient-1',
    ingredientIds: ['ingredient-1', 'ingredient-2'],
    recipeId: 'recipe-1',
    productId: 'product-1',
    labelId: 'label-1',
    productionLotId: null,
    shipmentId: null,
    indirect: true,
    edges: [
      {
        sourceType: 'INGREDIENT', sourceId: 'ingredient-1', relationship: 'CONTAINS_COMPONENT',
        targetType: 'INGREDIENT', targetId: 'ingredient-2', sourceVersionId: 'version-1', targetVersionId: 'version-2',
      },
      {
        sourceType: 'INGREDIENT', sourceId: 'ingredient-2', relationship: 'USED_IN_RECIPE',
        targetType: 'RECIPE', targetId: 'recipe-1', sourceVersionId: 'version-2', targetVersionId: null,
      },
      {
        sourceType: 'RECIPE', sourceId: 'recipe-1', relationship: 'USED_IN_PRODUCT',
        targetType: 'PRODUCT', targetId: 'product-1', sourceVersionId: null, targetVersionId: null,
      },
      {
        sourceType: 'PRODUCT', sourceId: 'product-1', relationship: 'HAS_LABEL',
        targetType: 'LABEL', targetId: 'label-1', sourceVersionId: null, targetVersionId: null,
      },
    ],
  }];
  const evidence = [
    { ingredientVersionId: 'version-1', evidence: { reference: 'SPEC-1', evidenceStatus: 'DECLARED', sourceText: 'Supplier statement' } },
    { ingredientVersionId: 'version-2', evidence: { reference: 'SPEC-2', evidenceStatus: 'CONFIRMED', sourceText: 'Lab report' } },
  ];
  try {
    await persistImpactPaths('assessment-1', paths);
    await persistAssessmentEvidence('assessment-1', evidence);
    assert.deepEqual(await loadImpactPaths('assessment-1'), paths);
    assert.deepEqual(await loadAssessmentEvidenceReferences('assessment-1'), ['SPEC-1', 'SPEC-2']);
  } finally {
    sql.prepare = original;
  }
});

test('impact snapshot migration adds normalized paths, typed edges, and unresolved findings', () => {
  const fs = require('node:fs');
  const migration = fs.readFileSync('src/db/migrations/004-impact-snapshots.ts', 'utf8');
  const runner = fs.readFileSync('src/schema-migration.ts', 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS impact_paths/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS impact_path_edges/);
  assert.match(migration, /relationship VARCHAR\(64\) NOT NULL/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS impact_assessment_unresolved/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS impact_finding_evidence/);
  assert.match(runner, /IMPACT_SNAPSHOT_SCHEMA/);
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
