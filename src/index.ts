import Resolver from '@forge/resolver';

import { enqueueSeed } from './demo-seed';
import { listAllergens, listIngredients, listIngredientVersions, listSuppliers } from './db/repositories/registry';
import { getSpecification } from './db/repositories/specifications';
import { compareSpecifications } from './domain/compare-specifications';
import {
  parseAllergen, parseFacility, parseIngredient, parseProduct, parseProductLabel,
  parseProductionLot, parseRecipe, parseShipment, parseSupplier, parseVersion,
} from './domain/registry-input';
import {
  createAllergen, createFacility, createIngredient, createProduct, createProductLabel,
  createProductionLot, createRecipe, createShipment, createSupplier, createVersion,
} from './db/repositories/registry-write';
import { getManagementCatalog } from './db/repositories/management';
import { requireJiraAdmin } from './authorization';
import { enqueue as enqueueMigrations } from './schema-migration';
import type { FoundationStatus } from './shared/contracts';
import { createImpactAssessment, listImpactAssessment, listImpactAssessments } from './db/repositories/impact';
import { getDashboard, listAudit, listProductionAndShipments, listProductsAndLabels } from './db/repositories/ui';
import {
  createReviewTask, getProjectSetting, listQualityTasks, recordQualityDecision, removePendingQualityTask,
  refreshQualityTaskStatus, setProjectSetting, searchJiraProjects, listJiraIssueTypes, searchJiraReviewers,
} from './db/repositories/quality';

const resolver = new Resolver();

resolver.define('getFoundationStatus', (): FoundationStatus => ({
  state: 'ready',
  message: 'FormuVanta is connected to its Forge backend.',
  demoSeedAvailable: true,
}));

resolver.define('seedNutricraft', ({ payload, context }) => enqueueSeed(payload, context.accountId));

resolver.define('retrySchemaMigrations', async ({ context }) => {
  await requireJiraAdmin(context.accountId);
  await enqueueMigrations();
  return { queued: true };
});

resolver.define('listSuppliers', ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.limit !== 'number') {
    throw new Error('An authenticated user and a numeric limit are required.');
  }
  return listSuppliers(payload.limit);
});

resolver.define('listIngredients', ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.supplierId !== 'string' || typeof payload.limit !== 'number') {
    throw new Error('An authenticated user, supplier ID, and numeric limit are required.');
  }
  return listIngredients(payload.supplierId, payload.limit);
});

resolver.define('listIngredientVersions', ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.ingredientId !== 'string' || typeof payload.limit !== 'number') {
    throw new Error('An authenticated user, ingredient ID, and numeric limit are required.');
  }
  return listIngredientVersions(payload.ingredientId, payload.limit);
});

resolver.define('compareSpecifications', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.beforeId !== 'string' || typeof payload.afterId !== 'string') {
    throw new Error('An authenticated user and two version IDs are required.');
  }
  const [before, after] = await Promise.all([
    getSpecification(payload.beforeId), getSpecification(payload.afterId),
  ]);
  return compareSpecifications(before, after);
});

resolver.define('getSpecification', ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null || typeof payload.versionId !== 'string') {
    throw new Error('An authenticated user and version ID are required.');
  }
  return getSpecification(payload.versionId);
});

resolver.define('listAllergens', ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return listAllergens();
});

resolver.define('createSupplier', async ({ payload, context }) => {
  const input = parseSupplier(payload);
  return createSupplier(input, await requireJiraAdmin(context.accountId));
});

resolver.define('createAllergen', async ({ payload, context }) => {
  const input = parseAllergen(payload);
  return createAllergen(input, await requireJiraAdmin(context.accountId));
});

resolver.define('createIngredient', async ({ payload, context }) => {
  const input = parseIngredient(payload);
  return createIngredient(input, await requireJiraAdmin(context.accountId));
});

resolver.define('createIngredientVersion', async ({ payload, context }) => {
  const input = parseVersion(payload);
  return createVersion(input, await requireJiraAdmin(context.accountId));
});

resolver.define('getManagementCatalog', async ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return getManagementCatalog();
});

resolver.define('createRecipe', async ({ payload, context }) =>
  createRecipe(parseRecipe(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createProduct', async ({ payload, context }) =>
  createProduct(parseProduct(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createProductLabel', async ({ payload, context }) =>
  createProductLabel(parseProductLabel(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createFacility', async ({ payload, context }) =>
  createFacility(parseFacility(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createProductionLot', async ({ payload, context }) =>
  createProductionLot(parseProductionLot(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createShipment', async ({ payload, context }) =>
  createShipment(parseShipment(payload), await requireJiraAdmin(context.accountId)));

resolver.define('createImpactAssessment', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.ingredientId !== 'string'
      || typeof payload.previousVersionId !== 'string'
      || typeof payload.proposedVersionId !== 'string'
      || typeof payload.idempotencyKey !== 'string') {
    throw new Error('An authenticated user and all impact assessment inputs are required.');
  }
  return createImpactAssessment({
    ingredientId: payload.ingredientId,
    previousVersionId: payload.previousVersionId,
    proposedVersionId: payload.proposedVersionId,
    idempotencyKey: payload.idempotencyKey,
  }, context.accountId);
});

resolver.define('listImpactAssessments', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.limit !== 'number') {
    throw new Error('An authenticated user and numeric limit are required.');
  }
  return listImpactAssessments(payload.limit);
});

resolver.define('getImpactAssessment', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.assessmentId !== 'string') {
    throw new Error('An authenticated user and assessment ID are required.');
  }
  return listImpactAssessment(payload.assessmentId);
});

resolver.define('getDashboard', async ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return getDashboard();
});

resolver.define('listProductsAndLabels', async ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return listProductsAndLabels();
});

resolver.define('listProductionAndShipments', async ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return listProductionAndShipments();
});

resolver.define('listAudit', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.limit !== 'number') {
    throw new Error('An authenticated user and numeric limit are required.');
  }
  return listAudit(payload.limit);
});

resolver.define('getQualityProjectSetting', async ({ context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0) {
    throw new Error('An authenticated user is required.');
  }
  return getProjectSetting();
});

resolver.define('configureQualityProject', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null
      || typeof payload.projectKey !== 'string' || typeof payload.issueTypeId !== 'string' || payload.confirm !== true) {
    throw new Error('A project, issue type, and explicit confirmation are required.');
  }
  return setProjectSetting(payload.projectKey, payload.issueTypeId, true, await requireJiraAdmin(context.accountId));
});

resolver.define('searchQualityProjects', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null || typeof payload.query !== 'string') {
    throw new Error('A project search query is required.');
  }
  await requireJiraAdmin(context.accountId);
  return searchJiraProjects(payload.query);
});

resolver.define('listQualityIssueTypes', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null || typeof payload.projectKey !== 'string') {
    throw new Error('A project is required.');
  }
  await requireJiraAdmin(context.accountId);
  return listJiraIssueTypes(payload.projectKey);
});

resolver.define('searchQualityReviewers', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null || typeof payload.query !== 'string') {
    throw new Error('A reviewer search query is required.');
  }
  await requireJiraAdmin(context.accountId);
  return searchJiraReviewers(payload.query);
});

resolver.define('listQualityTasks', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null || typeof payload.assessmentId !== 'string') {
    throw new Error('An authenticated user and assessment ID are required.');
  }
  return listQualityTasks(payload.assessmentId);
});

resolver.define('refreshQualityTaskStatus', async ({ payload, context }) => {
  if (typeof context.accountId !== 'string' || context.accountId.length === 0
      || typeof payload !== 'object' || payload === null
      || typeof payload.qualityTaskId !== 'string') {
    throw new Error('An authenticated user and quality task ID are required.');
  }
  await requireJiraAdmin(context.accountId);
  return refreshQualityTaskStatus(payload.qualityTaskId);
});

resolver.define('removePendingQualityTask', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null
      || typeof payload.qualityTaskId !== 'string' || payload.confirm !== true) {
    throw new Error('A quality task ID and explicit confirmation are required.');
  }
  await removePendingQualityTask(payload.qualityTaskId, true, await requireJiraAdmin(context.accountId));
});

resolver.define('createQualityReviewTask', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null
      || typeof payload.findingId !== 'string'
      || typeof payload.idempotencyKey !== 'string'
      || typeof payload.reviewerAccountId !== 'string'
      || payload.confirm !== true) {
    throw new Error('Finding, reviewer, idempotency key, and explicit confirmation are required.');
  }
  return createReviewTask({
    findingId: payload.findingId,
    idempotencyKey: payload.idempotencyKey,
    reviewerAccountId: payload.reviewerAccountId,
    confirm: true,
  }, await requireJiraAdmin(context.accountId));
});

resolver.define('recordQualityDecision', async ({ payload, context }) => {
  if (typeof payload !== 'object' || payload === null
      || typeof payload.qualityTaskId !== 'string'
      || typeof payload.decision !== 'string'
      || typeof payload.rationale !== 'string'
      || typeof payload.idempotencyKey !== 'string'
      || payload.confirm !== true) {
    throw new Error('Task, decision, rationale, idempotency key, and explicit confirmation are required.');
  }
  return recordQualityDecision({
    qualityTaskId: payload.qualityTaskId,
    decision: payload.decision as 'NEEDS_REVIEW' | 'CONFIRMED_FINDING' | 'DISMISSED_FINDING',
    rationale: payload.rationale,
    idempotencyKey: payload.idempotencyKey,
    confirm: true,
  }, await requireJiraAdmin(context.accountId));
});

export const handler = resolver.getDefinitions();
