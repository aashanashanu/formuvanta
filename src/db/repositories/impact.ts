import { createHash } from 'node:crypto';
import { sql } from '@forge/sql';

import { compareSpecifications } from '../../domain/compare-specifications';
import { runImpactEngine, traverseNestedIngredients } from '../../domain/impact-engine';
import type { ImpactAssessment, ImpactFinding, ImpactPath } from '../../shared/impact';
import type { SpecificationSnapshot } from '../../shared/specifications';
import { getSpecification } from './specifications';
import { validateUuid } from './registry';

interface IdRow { id: string }
interface IdempotencyRow { actor_account_id: string; idempotency_key: string; state: string }

function deterministicId(kind: string, key: string): string {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

async function ids(query: string, params: string[]): Promise<string[]> {
  if (params.length === 0) return [];
  const result = await sql.prepare<IdRow>(
    `${query} LIMIT 501`,
  ).bindParams(...params).execute();
  if (result.rows.length > 500) throw new Error('Impact traversal exceeds the supported limit.');
  return unique(result.rows.map((row) => row.id));
}

async function findImpacts(beforeId: string, after: SpecificationSnapshot): Promise<{
  nestedIngredients: Awaited<ReturnType<typeof traverseNestedIngredients>>;
  recipeIds: string[];
  productIds: string[];
  labelIds: string[];
  lotIds: string[];
  shipmentIds: string[];
  paths: ImpactPath[];
  evidenceReferences: string[];
}> {
  void beforeId;
  const nestedIngredients = await traverseNestedIngredients(after, async (versionId) => {
    const snapshot = await getSpecification(versionId);
    return snapshot.components.map((component) => ({
      ingredientId: component.ingredientId,
      versionId: component.versionId,
    }));
  });
  const impactedVersionIds = unique(nestedIngredients.flatMap((node) => [node.versionId]));
  const recipeIds: string[] = [];
  for (const versionId of impactedVersionIds) {
    recipeIds.push(...await ids(
      `SELECT r.id FROM recipes r JOIN recipe_ingredients ri ON ri.recipe_id = r.id
       WHERE ri.ingredient_version_id = ?`, [versionId],
    ));
  }
  const distinctRecipes = unique(recipeIds);
  const productIds: string[] = [];
  for (const recipeId of distinctRecipes) {
    productIds.push(...await ids(
      `SELECT p.id FROM products p JOIN product_recipes pr ON pr.product_id = p.id
       WHERE pr.recipe_id = ?`, [recipeId],
    ));
  }
  const distinctProducts = unique(productIds);
  const labelIds: string[] = [];
  for (const productId of distinctProducts) {
    labelIds.push(...await ids(
      `SELECT id FROM product_labels WHERE product_id = ?`, [productId],
    ));
  }
  const lotIds: string[] = [];
  for (const versionId of impactedVersionIds) {
    lotIds.push(...await ids(
      `SELECT lc.production_lot_id AS id FROM lot_consumptions lc
       WHERE lc.ingredient_version_id = ?`, [versionId],
    ));
  }
  const distinctLots = unique(lotIds);
  const shipmentIds: string[] = [];
  for (const lotId of distinctLots) {
    shipmentIds.push(...await ids(
      `SELECT sl.shipment_id AS id FROM shipment_lots sl WHERE sl.production_lot_id = ?`, [lotId],
    ));
  }
  const paths: ImpactPath[] = nestedIngredients.map((node) => ({
    rootIngredientId: after.ingredientId,
    ingredientIds: node.path,
    recipeId: distinctRecipes.find(() => node.ingredientId === after.ingredientId) ?? null,
    productId: null,
    labelId: null,
    productionLotId: null,
    shipmentId: null,
    indirect: node.path.length > 1,
  }));
  return {
    nestedIngredients,
    recipeIds: distinctRecipes,
    productIds: distinctProducts,
    labelIds: unique(labelIds),
    lotIds: distinctLots,
    shipmentIds: unique(shipmentIds),
    paths,
    evidenceReferences: unique(after.evidence.map((item) => item.reference)),
  };
}

async function insertVerified(table: string, values: Record<string, string | number | null>, primaryKey: string): Promise<void> {
  const entries = Object.entries(values);
  if (!/^[a-z_]+$/.test(table) || !/^[a-z_]+$/.test(primaryKey)
      || entries.some(([column]) => !/^[a-z_]+$/.test(column))) {
    throw new Error('Invalid impact SQL identifier.');
  }
  await sql.prepare(
    `INSERT INTO ${table} (${entries.map(([key]) => key).join(', ')})
     VALUES (${entries.map(() => '?').join(', ')}) ON DUPLICATE KEY UPDATE ${primaryKey} = ${primaryKey}`,
  ).bindParams(...entries.map(([, value]) => value)).execute();
  const predicates = entries.map(([key, value]) => value === null ? `${key} IS NULL` : `${key} = ?`);
  const parameters = entries.flatMap(([, value]) => value === null ? [] : [value]);
  const matches = await sql.prepare<IdRow>(
    `SELECT ${primaryKey} AS id FROM ${table} WHERE ${predicates.join(' AND ')}`,
  ).bindParams(...parameters).execute();
  if (matches.rows.length !== 1) throw new Error(`Conflicting ${table} record; no existing data was overwritten.`);
}

export async function createImpactAssessment(input: {
  ingredientId: string;
  previousVersionId: string;
  proposedVersionId: string;
  idempotencyKey: string;
}, actor: string): Promise<ImpactAssessment> {
  validateUuid(input.ingredientId, 'ingredientId');
  validateUuid(input.previousVersionId, 'previousVersionId');
  validateUuid(input.proposedVersionId, 'proposedVersionId');
  if (typeof actor !== 'string' || actor.length === 0 || typeof input.idempotencyKey !== 'string'
      || input.idempotencyKey.length < 1 || input.idempotencyKey.length > 255) {
    throw new Error('An authenticated user and valid idempotency key are required.');
  }
  const previous = await getSpecification(input.previousVersionId);
  const proposed = await getSpecification(input.proposedVersionId);
  if (previous.ingredientId !== input.ingredientId || proposed.ingredientId !== input.ingredientId) {
    throw new Error('Both specification versions must belong to the selected ingredient.');
  }
  const comparison = compareSpecifications(previous, proposed);
  const key = input.idempotencyKey;

  const changeId = deterministicId('change', key);
  await sql.prepare(
    `INSERT INTO change_events (id, ingredient_id, previous_version_id, proposed_version_id, status, idempotency_key)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(changeId, input.ingredientId, input.previousVersionId, input.proposedVersionId, 'PROPOSED', key).execute();
  const assessmentId = deterministicId('assessment', key);
  const existing = await sql.prepare<{ id: string; status: string }>(
    'SELECT id, status FROM impact_assessments WHERE idempotency_key = ?',
  ).bindParams(key).execute();
  if (existing.rows.length === 1) {
    const result = await listImpactAssessment(existing.rows[0].id);
    if (result) return result;
  }

  await insertVerified('impact_assessments', {
    id: assessmentId, change_event_id: changeId, status: 'PROPOSED', idempotency_key: key,
  }, 'id');
  const graph = await findImpacts(input.previousVersionId, proposed);
  const result = runImpactEngine({
    comparison,
    nestedIngredients: graph.nestedIngredients,
    recipeIds: graph.recipeIds,
    productIds: graph.productIds,
    labelIds: graph.labelIds,
    lotIds: graph.lotIds,
    shipmentIds: graph.shipmentIds,
    evidenceReferences: graph.evidenceReferences,
    paths: graph.paths,
  });

  for (const [findingIndex, finding] of result.findings.entries()) {
    const findingId = deterministicId('finding', `${assessmentId}:${finding.entityType}:${finding.entityId}`);
    await insertVerified('impact_findings', {
      id: findingId,
      assessment_id: assessmentId,
      entity_type: finding.entityType,
      entity_id: finding.entityId,
      severity: finding.severity,
      evidence_status: finding.evidenceStatus,
      description: finding.description,
    }, 'id');
    result.findings[findingIndex].id = findingId;
  }
  await sql.prepare(
    `INSERT INTO evidence_documents (id, ingredient_version_id, assessment_id, reference, evidence_status, source_text)
     SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
       SELECT 1 FROM evidence_documents WHERE assessment_id = ? AND reference = ?
     )`,
  ).bindParams(
    deterministicId('assessment-evidence', `${assessmentId}:result`),
    proposed.id, assessmentId, 'ASSESSMENT-SNAPSHOT',
    evidenceStatus(comparison), 'Immutable deterministic impact assessment snapshot.',
    assessmentId, 'ASSESSMENT-SNAPSHOT',
  ).execute();
  await insertVerified('audit_events', {
    id: deterministicId('audit', `${assessmentId}:created`),
    assessment_id: assessmentId,
    actor_account_id: actor,
    action: 'CREATE_IMPACT_ASSESSMENT',
    entity_type: 'IMPACT_ASSESSMENT',
    entity_id: assessmentId,
    details: JSON.stringify({ changeEventId: changeId, idempotencyKey: key, severity: result.severity }),
  }, 'id');
  await sql.prepare(
    'UPDATE impact_assessments SET status = ? WHERE id = ?',
  ).bindParams('COMPLETE', assessmentId).execute();

  return {
    id: assessmentId,
    changeEventId: changeId,
    status: 'COMPLETE',
    comparison,
    severity: result.severity,
    requiresReview: result.requiresReview,
    unresolved: result.unresolved,
    findings: result.findings,
    paths: graph.paths,
    impactedIngredientIds: unique(graph.nestedIngredients.map((item) => item.ingredientId)),
    impactedRecipeIds: graph.recipeIds,
    impactedProductIds: graph.productIds,
    impactedLabelIds: graph.labelIds,
    impactedLotIds: graph.lotIds,
    impactedShipmentIds: graph.shipmentIds,
  };
}

function evidenceStatus(comparison: Parameters<typeof runImpactEngine>[0]['comparison']):
  'CONFIRMED' | 'DECLARED' | 'UNKNOWN' | 'UNVERIFIED' {
  if (comparison.after.verificationStatus === 'UNVERIFIED') return 'UNVERIFIED';
  if (comparison.after.verificationStatus === 'UNKNOWN') return 'UNKNOWN';
  if (comparison.after.verificationStatus === 'CONFIRMED') return 'CONFIRMED';
  return 'DECLARED';
}

export async function listImpactAssessments(limit = 100): Promise<{ id: string; change_event_id: string; status: string }[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be 1 to 100');
  const result = await sql.prepare<{ id: string; change_event_id: string; status: string }>(
    'SELECT id, change_event_id, status FROM impact_assessments ORDER BY created_at DESC, id LIMIT 100',
  ).execute();
  return result.rows.slice(0, limit);
}

export async function listImpactAssessment(assessmentId: string): Promise<ImpactAssessment | null> {
  validateUuid(assessmentId, 'assessmentId');
  const assessment = await sql.prepare<{ id: string; change_event_id: string; status: string }>(
    'SELECT id, change_event_id, status FROM impact_assessments WHERE id = ?',
  ).bindParams(assessmentId).execute();
  if (assessment.rows.length !== 1) return null;
  const row = assessment.rows[0];
  const findings = await sql.prepare<ImpactFinding>(
    `SELECT id, entity_type AS entityType, entity_id AS entityId, severity,
     evidence_status AS evidenceStatus, description FROM impact_findings WHERE assessment_id = ?
     ORDER BY entity_type, entity_id LIMIT 501`,
  ).bindParams(assessmentId).execute();
  if (findings.rows.length > 500) throw new Error('Assessment finding limit exceeded.');
  const change = await sql.prepare<{
    previous_version_id: string; proposed_version_id: string;
  }>(`SELECT previous_version_id, proposed_version_id FROM change_events
      WHERE id = (SELECT change_event_id FROM impact_assessments WHERE id = ?)`)
    .bindParams(assessmentId).execute();
  if (change.rows.length !== 1) throw new Error('Assessment change event not found.');
  const before = await getSpecification(change.rows[0].previous_version_id);
  const after = await getSpecification(change.rows[0].proposed_version_id);
  const comparison = compareSpecifications(before, after);
  const evidenceStatusValue = evidenceStatus(comparison);
  const mapped = findings.rows.map((item) => ({
    ...item,
    evidenceReferences: [] as string[],
    evidenceStatus: evidenceStatusValue,
  }));
  return {
    id: row.id,
    changeEventId: row.change_event_id,
    status: row.status === 'COMPLETE' ? 'COMPLETE' : 'PROPOSED',
    comparison,
    severity: mapped.reduce<ImpactAssessment['severity']>((severity, item) =>
      item.severity === 'CRITICAL' ? 'CRITICAL'
        : severity === 'CRITICAL' ? 'CRITICAL'
          : item.severity === 'HIGH' ? 'HIGH'
            : severity === 'HIGH' ? 'HIGH'
              : item.severity === 'MEDIUM' ? 'MEDIUM'
                : severity === 'MEDIUM' ? 'MEDIUM' : 'LOW', 'LOW'),
    requiresReview: comparison.requiresReview,
    unresolved: comparison.unresolved,
    findings: mapped,
    paths: [],
    impactedIngredientIds: mapped.filter((item) => item.entityType === 'INGREDIENT').map((item) => item.entityId),
    impactedRecipeIds: mapped.filter((item) => item.entityType === 'RECIPE').map((item) => item.entityId),
    impactedProductIds: mapped.filter((item) => item.entityType === 'PRODUCT').map((item) => item.entityId),
    impactedLabelIds: mapped.filter((item) => item.entityType === 'LABEL').map((item) => item.entityId),
    impactedLotIds: mapped.filter((item) => item.entityType === 'PRODUCTION_LOT').map((item) => item.entityId),
    impactedShipmentIds: mapped.filter((item) => item.entityType === 'SHIPMENT').map((item) => item.entityId),
  };
}
