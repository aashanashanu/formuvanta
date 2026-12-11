import { compareSpecifications } from './domain/compare-specifications';
import { requireJiraAdmin } from './authorization';
import { createImpactAssessment, listImpactAssessment } from './db/repositories/impact';
import { getSpecification } from './db/repositories/specifications';
import { listProductionAndShipments } from './db/repositories/ui';
import { createReviewTask } from './db/repositories/quality';
import { validateUuid } from './db/repositories/registry';

type ActionPayload = Record<string, unknown>;

function inputs(payload: ActionPayload): ActionPayload {
  if (payload.payload && typeof payload.payload === 'object' && !Array.isArray(payload.payload)) {
    return payload.payload as ActionPayload;
  }
  return payload;
}

function accountId(invocationContext: unknown): string {
  if (invocationContext && typeof invocationContext === 'object' && 'principal' in invocationContext) {
    const principal = invocationContext.principal;
    if (principal && typeof principal === 'object' && 'accountId' in principal) {
      const value = principal.accountId;
      if (typeof value === 'string' && value.length > 0) return value;
    }
  }
  throw new Error('An authenticated account is required for this action.');
}

export async function getIngredientProfile(payload: ActionPayload): Promise<unknown> {
  const input = inputs(payload);
  if (typeof input.ingredientId !== 'string') throw new Error('ingredientId is required.');
  validateUuid(input.ingredientId, 'ingredientId');
  const { sql } = await import('@forge/sql');
  const result = await sql.prepare<{ id: string; name: string; category: string; supplier_reference: string }>(
    `SELECT id, name, category, supplier_reference FROM ingredients WHERE id = ?
     LIMIT 2`,
  ).bindParams(input.ingredientId).execute();
  if (result.rows.length !== 1) throw new Error('Ingredient not found.');
  const versions = await sql.prepare<{ id: string }>(
    `SELECT id FROM ingredient_versions WHERE ingredient_id = ?
     ORDER BY version_number, id LIMIT 101`,
  ).bindParams(input.ingredientId).execute();
  if (versions.rows.length > 100) throw new Error('Ingredient version history exceeds the supported limit.');
  const profiles = await Promise.all(versions.rows.map((row) => getSpecification(row.id)));
  return {
    ingredient: result.rows[0],
    versions: profiles,
    safetyNotice: 'Unknown or unverified data is unresolved, never safe.',
  };
}

export async function actionCompareSpecifications(payload: ActionPayload): Promise<unknown> {
  const input = inputs(payload);
  if (typeof input.beforeId !== 'string' || typeof input.afterId !== 'string') {
    throw new Error('beforeId and afterId are required.');
  }
  const before = await getSpecification(input.beforeId);
  const after = await getSpecification(input.afterId);
  return compareSpecifications(before, after);
}

export async function actionSimulateChange(payload: ActionPayload, context?: unknown): Promise<unknown> {
  const input = inputs(payload);
  if (typeof input.ingredientId !== 'string'
      || typeof input.previousVersionId !== 'string'
      || typeof input.proposedVersionId !== 'string'
      || typeof input.idempotencyKey !== 'string') {
    throw new Error('Ingredient, previous version, proposed version, and idempotencyKey are required.');
  }
  if (input.confirm !== true) throw new Error('Explicit confirmation is required to create an impact assessment.');
  const actor = accountId(context);
  return createImpactAssessment({
    ingredientId: input.ingredientId,
    previousVersionId: input.previousVersionId,
    proposedVersionId: input.proposedVersionId,
    idempotencyKey: input.idempotencyKey,
  }, actor);
}

export async function actionGetImpactReport(payload: ActionPayload): Promise<unknown> {
  const input = inputs(payload);
  if (typeof input.assessmentId !== 'string') throw new Error('assessmentId is required.');
  const result = await listImpactAssessment(input.assessmentId);
  if (!result) throw new Error('Impact assessment not found.');
  return {
    ...result,
    safetyNotice: 'This report explains evidence and uncertainty; it does not certify food safety or authorize release.',
  };
}

export async function actionGetLotImpact(payload: ActionPayload): Promise<unknown> {
  const input = inputs(payload);
  if (input.assessmentId !== undefined) {
    if (typeof input.assessmentId !== 'string') throw new Error('assessmentId must be a UUID when provided.');
    validateUuid(input.assessmentId, 'assessmentId');
    const report = await listImpactAssessment(input.assessmentId);
    if (!report) throw new Error('Impact assessment not found.');
    const rows = await listProductionAndShipments();
    const lotIds = new Set(report.impactedLotIds);
    const shipmentIds = new Set(report.impactedShipmentIds);
    const shipments = rows
      .filter((row) => lotIds.has(row.lotId))
      .flatMap((row) => row.shipmentIds
        .map((shipmentId, index) => ({ id: shipmentId, reference: row.shipmentReferences[index] }))
        .filter((shipment) => shipmentIds.has(shipment.id) && shipment.reference !== undefined))
      .filter((shipment, index, matches) => matches.findIndex((item) => item.id === shipment.id) === index);
    return {
      assessmentId: input.assessmentId,
      lots: rows.filter((row) => lotIds.has(row.lotId)),
      shipments: shipments.map((shipment) => shipment.reference),
      shipmentIds: [...shipmentIds].sort(),
      safetyNotice: 'Lot and shipment impact is based on actual consumed ingredient versions, not the latest specification.',
    };
  }
  const rows = await listProductionAndShipments();
  return {
    lots: rows,
    safetyNotice: 'Lot and shipment impact is available for a selected assessment.',
  };
}

export async function actionCreateReviewTask(payload: ActionPayload, context?: unknown): Promise<unknown> {
  const input = inputs(payload);
  if (typeof input.findingId !== 'string'
      || typeof input.idempotencyKey !== 'string'
      || typeof input.reviewerAccountId !== 'string'
      || input.confirm !== true) {
    throw new Error('findingId, reviewerAccountId, idempotencyKey, and explicit confirm=true are required.');
  }
  const actor = await requireJiraAdmin(accountId(context));
  return createReviewTask({
    findingId: input.findingId,
    idempotencyKey: input.idempotencyKey,
    reviewerAccountId: input.reviewerAccountId,
    confirm: true,
  }, actor);
}
