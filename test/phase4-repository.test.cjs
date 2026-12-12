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

const { createImpactAssessment, listImpactAssessment } = require('../src/db/repositories/impact.ts');

const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

test('assessment persists projected label findings, source evidence, and typed paths for reload', async () => {
  const original = sql.prepare;
  const ingredientId = id(1);
  const previousVersionId = id(2);
  const proposedVersionId = id(3);
  const soyId = id(4);
  const recipeId = id(5);
  const productId = id(6);
  const labelId = id(7);
  const declaredLabelId = id(17);
  const lotId = id(8);
  const shipmentId = id(9);
  const otherIngredientId = id(20);
  const otherVersionId = id(21);
  const evidenceReference = id(22);
  const versions = [
    { id: previousVersionId, ingredient_id: ingredientId, version_number: 1, effective_date: '2026-01-01', formulation_text: 'Old', verification_status: 'DECLARED' },
    { id: proposedVersionId, ingredient_id: ingredientId, version_number: 2, effective_date: '2026-02-01', formulation_text: 'New', verification_status: 'DECLARED' },
    { id: otherVersionId, ingredient_id: otherIngredientId, version_number: 1, effective_date: '2026-01-01', formulation_text: 'Other', verification_status: 'UNVERIFIED' },
  ];
  const sourceEvidence = [
    { id: id(10), ingredient_version_id: previousVersionId, assessment_id: null, reference: 'SPEC-V1', evidence_status: 'DECLARED', source_text: 'Previous specification' },
    { id: id(11), ingredient_version_id: proposedVersionId, assessment_id: null, reference: 'SPEC-V2', evidence_status: 'DECLARED', source_text: 'Proposed specification' },
    { id: id(23), ingredient_version_id: otherVersionId, assessment_id: null, reference: evidenceReference, evidence_status: 'UNKNOWN', source_text: 'Other evidence' },
  ];
  const initial = {
    ingredient_versions: versions,
    specification_context: versions.map((version) => ({
      ingredient_version_id: version.id, supplier_name: 'Supplier', supplier_reference: 'S1', declaration_completeness: 'COMPLETE',
    })),
    allergens: [{ id: soyId, name: 'Soy' }],
    version_allergens: [{
      id: id(12), ingredient_version_id: proposedVersionId, allergen_id: soyId,
      declaration_type: 'CONTAINS', evidence_status: 'DECLARED',
    }],
    evidence_documents: sourceEvidence,
    ingredients: [{ id: ingredientId, name: 'Chocolate' }, { id: otherIngredientId, name: 'Oats' }],
    recipes: [{ id: recipeId, name: 'Bar recipe' }],
    recipe_ingredients: [
      { id: id(13), recipe_id: recipeId, ingredient_version_id: previousVersionId },
      { id: id(24), recipe_id: recipeId, ingredient_version_id: otherVersionId },
    ],
    products: [{ id: productId, name: 'Product', sku: 'P1' }],
    product_recipes: [{ id: id(14), product_id: productId, recipe_id: recipeId }],
    product_labels: [
      { id: labelId, product_id: productId, version_number: 1, label_text: 'Ingredients' },
      { id: declaredLabelId, product_id: productId, version_number: 2, label_text: 'Soy declared' },
    ],
    label_allergens: [{
      id: id(18), product_label_id: declaredLabelId, allergen_id: soyId, declaration_type: 'CONTAINS',
    }],
    lot_consumptions: [{ id: id(15), production_lot_id: lotId, ingredient_version_id: previousVersionId }],
    shipment_lots: [{ id: id(16), shipment_id: shipmentId, production_lot_id: lotId }],
  };
  const tables = new Map(Object.entries(initial).map(([table, rows]) => [table, [...rows]]));
  const tableRows = (table) => tables.get(table) ?? [];
  const group = (rows, key, value) => rows.map((row) => ({ group_id: row[key], id: row[value] }));
  sql.prepare = (query) => {
    let parameters = [];
    return {
      bindParams(...values) { parameters = values; return this; },
      async execute() {
        const insert = query.match(/^INSERT INTO (\w+) \(([^)]+)\)/);
        if (insert) {
          const row = Object.fromEntries(insert[2].split(', ').map((column, index) => [column, parameters[index]]));
          const records = tableRows(insert[1]);
          const primaryKey = row.id === undefined ? 'request_id' : 'id';
          if (!records.some((item) => item[primaryKey] === row[primaryKey])) records.push(row);
          tables.set(insert[1], records);
          return { rows: [] };
        }
        const verification = query.match(/^SELECT (\w+) AS id FROM (\w+) WHERE (.+)$/);
        if (verification) {
          const [, key, table, conditions] = verification;
          let parameterIndex = 0;
          const predicates = conditions.split(' AND ').map((condition) => {
            const equality = condition.match(/^(\w+) = \?$/);
            if (equality) return [equality[1], parameters[parameterIndex++]];
            return [condition.match(/^(\w+) IS NULL$/)[1], null];
          });
          return { rows: tableRows(table)
            .filter((row) => predicates.every(([column, value]) => row[column] === value))
            .map((row) => ({ id: row[key] })) };
        }
        if (query.startsWith('SELECT v.id, v.ingredient_id')) {
          const version = versions.find((item) => item.id === parameters[0]);
          return { rows: version ? [{
            ...version, supplier_name: 'Supplier', supplier_reference: 'S1', declaration_completeness: 'COMPLETE',
          }] : [] };
        }
        if (query.startsWith('SELECT d.allergen_id')) {
          return { rows: tableRows('version_allergens').filter((item) => item.ingredient_version_id === parameters[0])
            .map((item) => ({ allergen_id: item.allergen_id, allergen_name: 'Soy', declaration_type: item.declaration_type, evidence_status: item.evidence_status })) };
        }
        if (query.startsWith('SELECT c.component_ingredient_id')) return { rows: [] };
        if (query.startsWith('SELECT reference, evidence_status, source_text')) {
          return { rows: tableRows('evidence_documents')
            .filter((item) => item.ingredient_version_id === parameters[0] && item.assessment_id === null)
            .map(({ reference, evidence_status, source_text }) => ({ reference, evidence_status, source_text })) };
        }
        if (query.startsWith('SELECT id, reference FROM evidence_documents')) {
          return { rows: tableRows('evidence_documents')
            .filter((row) => row.assessment_id === parameters[0] && parameters.slice(1).includes(row.reference))
            .map(({ id: documentId, reference }) => ({ id: documentId, reference })) };
        }
        if (query.includes('ri.ingredient_version_id AS group_id, r.id AS id')) {
          return { rows: group(tableRows('recipe_ingredients').filter((row) =>
            parameters.includes(row.ingredient_version_id)), 'ingredient_version_id', 'recipe_id') };
        }
        if (query.includes('pr.recipe_id AS group_id, p.id AS id')) {
          return { rows: group(tableRows('product_recipes').filter((row) => parameters.includes(row.recipe_id)), 'recipe_id', 'product_id') };
        }
        if (query.includes('SELECT product_id AS group_id, recipe_id AS id')) {
          return { rows: group(tableRows('product_recipes').filter((row) => parameters.includes(row.product_id)), 'product_id', 'recipe_id') };
        }
        if (query.includes('SELECT pl.product_id, pl.id AS label_id')) {
          assert.match(query, /LEFT JOIN \(\s*SELECT la\.\* FROM label_allergens la\s*LEFT JOIN registry_operations o ON o\.target_id = la\.id AND o\.state <> 'COMPLETE'\s*WHERE o\.target_id IS NULL\s*\) la ON la\.product_label_id = pl\.id/);
          assert.doesNotMatch(query, /ON[^\n]*\n\s+AND NOT EXISTS/);
          return { rows: tableRows('product_labels').filter((label) => parameters.includes(label.product_id))
            .flatMap((label) => {
              const declarations = tableRows('label_allergens').filter((row) => row.product_label_id === label.id);
              return declarations.length === 0
                ? [{ product_id: label.product_id, label_id: label.id, allergen_id: null, allergen_name: null, declaration_type: null }]
                : declarations.map((declaration) => ({
                  product_id: label.product_id, label_id: label.id,
                  allergen_id: declaration.allergen_id, allergen_name: 'Soy',
                  declaration_type: declaration.declaration_type,
                }));
            }) };
        }
        if (query.includes('lc.ingredient_version_id AS group_id')) {
          return { rows: group(tableRows('lot_consumptions').filter((row) => parameters.includes(row.ingredient_version_id)), 'ingredient_version_id', 'production_lot_id') };
        }
        if (query.includes('sl.production_lot_id AS group_id')) {
          return { rows: group(tableRows('shipment_lots').filter((row) => parameters.includes(row.production_lot_id)), 'production_lot_id', 'shipment_id') };
        }
        if (query.includes('SELECT ri.recipe_id AS group_id, ri.ingredient_version_id AS id')) {
          return { rows: group(tableRows('recipe_ingredients').filter((row) => parameters.includes(row.recipe_id)), 'recipe_id', 'ingredient_version_id') };
        }
        if (query.startsWith('SELECT id, status FROM impact_assessments WHERE idempotency_key')) {
          return { rows: tableRows('impact_assessments').filter((row) => row.idempotency_key === parameters[0]) };
        }
        if (query.startsWith('SELECT id, change_event_id, status FROM impact_assessments WHERE id =')) {
          return { rows: tableRows('impact_assessments').filter((row) => row.id === parameters[0]) };
        }
        if (query.startsWith('SELECT id, entity_type AS entityType')) {
          return { rows: tableRows('impact_findings').filter((row) => row.assessment_id === parameters[0])
            .map((row) => ({
              id: row.id, entityType: row.entity_type, entityId: row.entity_id, severity: row.severity,
              evidenceStatus: row.evidence_status, description: row.description,
            })) };
        }
        if (query.includes('SELECT previous_version_id, proposed_version_id FROM change_events')) {
          const assessment = tableRows('impact_assessments').find((row) => row.id === parameters[0]);
          return { rows: tableRows('change_events').filter((row) => row.id === assessment?.change_event_id)
            .map((row) => ({ previous_version_id: row.previous_version_id, proposed_version_id: row.proposed_version_id })) };
        }
        if (query.includes('SELECT DISTINCT reference FROM evidence_documents')) {
          return { rows: [...new Set(tableRows('evidence_documents')
            .filter((row) => row.assessment_id === parameters[0] && row.reference !== parameters[1])
            .map((row) => row.reference))].sort().map((reference) => ({ reference })) };
        }
        if (query.includes('FROM impact_finding_evidence fe')) {
          return { rows: tableRows('impact_finding_evidence')
            .filter((link) => parameters.includes(link.finding_id))
            .map((link) => ({
              finding_id: link.finding_id,
              reference: link.evidence_document_id === null ? null
                : tableRows('evidence_documents').find((item) => item.id === link.evidence_document_id)?.reference ?? null,
            })) };
        }
        if (query.includes('FROM impact_paths')) {
          return { rows: tableRows('impact_paths').filter((row) => row.assessment_id === parameters[0]) };
        }
        if (query.includes('FROM impact_path_edges')) {
          return { rows: tableRows('impact_path_edges').filter((row) => parameters.includes(row.path_id)) };
        }
        if (query.startsWith('SELECT detail FROM impact_assessment_unresolved')) {
          return { rows: tableRows('impact_assessment_unresolved').filter((row) => row.assessment_id === parameters[0]) };
        }
        if (query.startsWith('UPDATE impact_assessments SET status')) {
          const assessment = tableRows('impact_assessments').find((row) => row.id === parameters[1]);
          if (assessment) assessment.status = parameters[0];
          return { rows: [] };
        }
        if (query.startsWith('SELECT id, name AS label FROM ingredients')
            || query.startsWith('SELECT id, name AS label FROM recipes')) {
          const table = query.includes('FROM ingredients') ? 'ingredients' : 'recipes';
          return { rows: tableRows(table).filter((row) => parameters.includes(row.id))
            .map((row) => ({ id: row.id, label: row.name })) };
        }
        if (query.startsWith('SELECT id,') || query.startsWith('SELECT a.id,')
            || query.startsWith('SELECT pl.id,') || query.startsWith('SELECT l.id,')) return { rows: [] };
        throw new Error(`Unexpected SQL in assessment test: ${query}`);
      },
    };
  };
  try {
    const assessment = await createImpactAssessment({
      ingredientId,
      previousVersionId,
      proposedVersionId,
      idempotencyKey: 'label-mismatch-assessment',
    }, 'test-user');
    const labelFindings = assessment.findings.filter((finding) => finding.entityType === 'LABEL');
    const labelFinding = labelFindings.find((finding) => finding.entityId === labelId);
    assert.ok(labelFinding);
    assert.deepEqual(labelFindings.map((finding) => finding.entityId), [labelId, declaredLabelId]);
    assert.match(labelFinding.description, /Missing Soy \(CONTAINS\)/);
    assert.deepEqual(assessment.impactedLotIds, [lotId]);
    assert.deepEqual(assessment.impactedShipmentIds, [shipmentId]);
    assert.ok(labelFinding.evidenceReferences.includes('SPEC-V2'));
    assert.ok(assessment.paths.some((path) => path.edges.some((edge) => edge.relationship === 'INCLUDED_IN_SHIPMENT')));
    assert.equal(tableRows('label_allergens').length, 1);
    assert.ok(assessment.unresolved.includes('Oats specification is UNVERIFIED.'));
    assert.ok(assessment.unresolved.includes(`Oats evidence ${evidenceReference} is UNKNOWN.`));
    assert.ok(!assessment.impactedIngredientIds.includes(otherIngredientId));
    assert.ok(tableRows('impact_assessment_unresolved').some((row) =>
      row.detail === `${otherIngredientId} specification is UNVERIFIED.`));

    const reloaded = await listImpactAssessment(assessment.id);
    assert.ok(reloaded);
    assert.deepEqual(reloaded.unresolved, assessment.unresolved);
    assert.deepEqual(reloaded.paths, assessment.paths);
    assert.deepEqual(reloaded.findings.map((finding) => finding.evidenceReferences), assessment.findings.map((finding) => finding.evidenceReferences));
    assert.deepEqual(reloaded.impactedLabelIds, [labelId, declaredLabelId].sort());
    assert.equal(reloaded.severity, assessment.severity);
    assert.equal(reloaded.requiresReview, assessment.requiresReview);

    tableRows('impact_assessment_unresolved').push(
      { assessment_id: assessment.id, detail: `Recipe ${recipeId} has no ingredient versions.` },
      { assessment_id: assessment.id, detail: `${id(99)} has no source evidence.` },
    );
    const historical = await listImpactAssessment(assessment.id);
    assert.ok(historical.unresolved.includes('Recipe Bar recipe has no ingredient versions.'));
    assert.ok(historical.unresolved.includes(`${id(99)} has no source evidence.`));

    const rowCountsBeforeRetry = [...tables.values()].map((records) => records.length);
    const duplicate = await createImpactAssessment({
      ingredientId, previousVersionId, proposedVersionId, idempotencyKey: 'label-mismatch-assessment',
    }, 'another-user');
    assert.equal(duplicate.id, assessment.id);
    assert.deepEqual([...tables.values()].map((records) => records.length), rowCountsBeforeRetry);
    await assert.rejects(createImpactAssessment({
      ingredientId, previousVersionId: proposedVersionId, proposedVersionId: previousVersionId,
      idempotencyKey: 'label-mismatch-assessment',
    }, 'test-user'), /Conflicting change_events record/);
  } finally {
    sql.prepare = original;
  }
});
