import { createHash } from 'node:crypto';
import { sql } from '@forge/sql';

import { compareSpecifications } from '../../domain/compare-specifications';
import { deriveExpectedAllergens, runImpactEngine, traverseNestedIngredients } from '../../domain/impact-engine';
import type { LabelAgreementInput } from '../../domain/impact-engine';
import type { ImpactAssessment, ImpactFinding, ImpactPath, ImpactPathEdge } from '../../shared/impact';
import type { SpecificationEvidence, SpecificationSnapshot } from '../../shared/specifications';
import { getSpecification } from './specifications';
import { idLabelMap, nameKey, replaceIdsWithLabels, resolveEntityLabels } from './names';
import { validateUuid } from './registry';

interface IdRow { id: string }

function deterministicId(kind: string, key: string): string {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

const UNRESOLVED_ENTITY = /^(Recipe )?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\s)/i;

async function withEntityNames(assessmentId: string, findings: ImpactFinding[], unresolved: string[]): Promise<{
  findings: ImpactFinding[]; unresolved: string[]; label?: string;
}> {
  const unresolvedRefs = unresolved.flatMap((item) => {
    const match = item.match(UNRESOLVED_ENTITY);
    return match ? [{ type: match[1] ? 'RECIPE' : 'INGREDIENT', id: match[2] }] : [];
  });
  const labels = await resolveEntityLabels([
    ...findings.map((item) => ({ type: item.entityType, id: item.entityId })),
    ...unresolvedRefs,
    { type: 'IMPACT_ASSESSMENT', id: assessmentId },
  ]);
  const findingKeys = new Set([
    ...findings.map((item) => nameKey(item.entityType, item.entityId)),
    nameKey('IMPACT_ASSESSMENT', assessmentId),
  ]);
  const byId = idLabelMap(new Map([...labels].filter(([key]) => findingKeys.has(key))));
  return {
    label: labels.get(nameKey('IMPACT_ASSESSMENT', assessmentId)),
    findings: findings.map((item) => ({
      ...item,
      entityName: labels.get(nameKey(item.entityType, item.entityId)),
      description: replaceIdsWithLabels(item.description, byId),
    })),
    unresolved: unresolved.map((item) => item.replace(UNRESOLVED_ENTITY, (prefix, recipe: string | undefined, id: string) => {
      const label = labels.get(nameKey(recipe ? 'RECIPE' : 'INGREDIENT', id));
      return label ? `${recipe ?? ''}${label}` : prefix;
    })),
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

async function groupedIds(query: string, params: string[]): Promise<Map<string, string[]>> {
  if (params.length === 0) return new Map();
  const result = await sql.prepare<{ group_id: string; id: string }>(
    `${query} LIMIT 10001`,
  ).bindParams(...params).execute();
  if (result.rows.length > 10000) throw new Error('Impact traversal exceeds the supported limit.');
  const grouped = new Map<string, string[]>();
  for (const row of result.rows) {
    if (!row.group_id || !row.id) throw new Error('Impact relationship contains an empty identifier.');
    const values = grouped.get(row.group_id) ?? [];
    values.push(row.id);
    grouped.set(row.group_id, values);
  }
  for (const [key, values] of grouped) grouped.set(key, unique(values));
  return grouped;
}

async function findImpacts(beforeId: string, after: SpecificationSnapshot): Promise<{
  nestedIngredients: Awaited<ReturnType<typeof traverseNestedIngredients>>;
  recipeIds: string[];
  productIds: string[];
  labelIds: string[];
  lotIds: string[];
  shipmentIds: string[];
  paths: ImpactPath[];
  evidenceSnapshots: { ingredientVersionId: string; evidence: SpecificationEvidence }[];
  labelAssessments: LabelAgreementInput[];
}> {
  const before = await getSpecification(beforeId);
  const specCache = new Map<string, Promise<SpecificationSnapshot>>();
  specCache.set(before.id, Promise.resolve(before));
  specCache.set(after.id, Promise.resolve(after));
  const specForVersion = (versionId: string): Promise<SpecificationSnapshot> => {
    let pending = specCache.get(versionId);
    if (!pending) {
      pending = getSpecification(versionId);
      specCache.set(versionId, pending);
    }
    return pending;
  };
  const loadComponents = async (versionId: string) => (await specForVersion(versionId)).components.map((component) => ({
    ingredientId: component.ingredientId,
    versionId: component.versionId,
  }));
  const versionOverrides = new Map([[after.ingredientId, after.id]]);
  const [beforeGraph, afterGraph] = await Promise.all([
    traverseNestedIngredients(before, loadComponents),
    traverseNestedIngredients(after, loadComponents, versionOverrides),
  ]);
  const nodeMap = new Map<string, (typeof beforeGraph)[number]>();
  for (const node of [...beforeGraph, ...afterGraph]) {
    nodeMap.set(`${node.path.join(':')}:${node.versionPath.join(':')}`, node);
  }
  const nestedIngredients = [...nodeMap.values()].sort((a, b) =>
    `${a.path.join(':')}:${a.versionPath.join(':')}`.localeCompare(`${b.path.join(':')}:${b.versionPath.join(':')}`));
  const impactedVersionIds = unique(nestedIngredients.map((node) => node.versionId));
  const placeholdersFor = (values: string[]) => values.map(() => '?').join(', ');
  const recipesByVersion = await groupedIds(
    `SELECT ri.ingredient_version_id AS group_id, r.id AS id
     FROM recipes r JOIN recipe_ingredients ri ON ri.recipe_id = r.id
     WHERE ri.ingredient_version_id IN (${placeholdersFor(impactedVersionIds)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = r.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = ri.id AND o.state <> 'COMPLETE')`,
    impactedVersionIds,
  );
  const distinctRecipes = unique([...recipesByVersion.values()].flat());
  const productsByRecipe = await groupedIds(
    `SELECT pr.recipe_id AS group_id, p.id AS id
     FROM products p JOIN product_recipes pr ON pr.product_id = p.id
     WHERE pr.recipe_id IN (${placeholdersFor(distinctRecipes)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = p.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = pr.id AND o.state <> 'COMPLETE')`,
    distinctRecipes,
  );
  const distinctProducts = unique([...productsByRecipe.values()].flat());
  const recipesByProduct = await groupedIds(
    `SELECT product_id AS group_id, recipe_id AS id FROM product_recipes
     WHERE product_id IN (${placeholdersFor(distinctProducts)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = product_recipes.id AND o.state <> 'COMPLETE')`,
    distinctProducts,
  );
  const labelsByProduct = new Map<string, string[]>();
  const labelRowsByProduct = new Map<string, Map<string, LabelAgreementInput['declaredDeclarations']>>();
  if (distinctProducts.length > 0) {
    const labelResult = await sql.prepare<{
      product_id: string; label_id: string; allergen_id: string | null;
      allergen_name: string | null; declaration_type: string | null;
    }>(
      `SELECT pl.product_id, pl.id AS label_id, la.allergen_id, a.name AS allergen_name, la.declaration_type
       FROM product_labels pl
       LEFT JOIN (
         SELECT la.* FROM label_allergens la
         LEFT JOIN registry_operations o ON o.target_id = la.id AND o.state <> 'COMPLETE'
         WHERE o.target_id IS NULL
       ) la ON la.product_label_id = pl.id
       LEFT JOIN allergens a ON a.id = la.allergen_id
       WHERE pl.product_id IN (${placeholdersFor(distinctProducts)})
         AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = pl.id AND o.state <> 'COMPLETE')
       ORDER BY pl.product_id, pl.version_number, pl.id, la.allergen_id LIMIT 10001`,
    ).bindParams(...distinctProducts).execute();
    if (labelResult.rows.length > 10000) throw new Error('Product label assessment exceeds the supported limit.');
    for (const row of labelResult.rows) {
      const productLabels = labelsByProduct.get(row.product_id) ?? [];
      productLabels.push(row.label_id);
      labelsByProduct.set(row.product_id, productLabels);
      const labels = labelRowsByProduct.get(row.product_id) ?? new Map();
      if (!labels.has(row.label_id)) labels.set(row.label_id, []);
      if (row.allergen_id !== null && row.allergen_name !== null && row.declaration_type !== null) {
        if (row.declaration_type !== 'CONTAINS' && row.declaration_type !== 'CROSS_CONTACT'
            && row.declaration_type !== 'MAY_CONTAIN') {
          throw new Error(`Unsupported label declaration type: ${row.declaration_type}`);
        }
        labels.get(row.label_id)?.push({
          allergenId: row.allergen_id,
          allergenName: row.allergen_name,
          declarationType: row.declaration_type,
        });
      } else if (row.allergen_id !== null || row.declaration_type !== null) {
        throw new Error('Product label references a missing allergen.');
      }
      labelRowsByProduct.set(row.product_id, labels);
    }
  }
  const distinctLabels = unique([...labelsByProduct.values()].flat());
  const lotsByVersion = await groupedIds(
    `SELECT lc.ingredient_version_id AS group_id, lc.production_lot_id AS id
     FROM lot_consumptions lc JOIN production_lots l ON l.id = lc.production_lot_id
     WHERE lc.ingredient_version_id IN (${placeholdersFor(impactedVersionIds)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = lc.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = l.id AND o.state <> 'COMPLETE')`,
    impactedVersionIds,
  );
  const distinctLots = unique([...lotsByVersion.values()].flat());
  const shipmentsByLot = await groupedIds(
    `SELECT sl.production_lot_id AS group_id, sl.shipment_id AS id
     FROM shipment_lots sl JOIN shipments s ON s.id = sl.shipment_id
     WHERE sl.production_lot_id IN (${placeholdersFor(distinctLots)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = sl.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = s.id AND o.state <> 'COMPLETE')`,
    distinctLots,
  );
  const distinctShipments = unique([...shipmentsByLot.values()].flat());

  const paths: ImpactPath[] = [];
  let pathEdgeCount = 0;
  const addPath = (node: (typeof nestedIngredients)[number], edges: ImpactPathEdge[], terminal: {
    recipeId?: string; productId?: string; labelId?: string; productionLotId?: string; shipmentId?: string;
  } = {}) => {
    if (paths.length >= 5000) throw new Error('Impact path limit exceeded.');
    pathEdgeCount += edges.length;
    if (pathEdgeCount > 10000) throw new Error('Impact path edge limit exceeded.');
    paths.push({
      rootIngredientId: after.ingredientId,
      ingredientIds: [...node.path],
      recipeId: terminal.recipeId ?? null,
      productId: terminal.productId ?? null,
      labelId: terminal.labelId ?? null,
      productionLotId: terminal.productionLotId ?? null,
      shipmentId: terminal.shipmentId ?? null,
      indirect: node.path.length > 1,
      edges,
    });
  };
  const componentEdges = (node: (typeof nestedIngredients)[number]): ImpactPathEdge[] =>
    node.path.slice(1).map((ingredientId, index) => ({
      sourceType: 'INGREDIENT',
      sourceId: node.path[index],
      relationship: 'CONTAINS_COMPONENT',
      targetType: 'INGREDIENT',
      targetId: ingredientId,
      sourceVersionId: node.versionPath[index],
      targetVersionId: node.versionPath[index + 1],
    }));

  for (const node of nestedIngredients) {
    const componentPath = componentEdges(node);
    const recipes = recipesByVersion.get(node.versionId) ?? [];
    const lots = lotsByVersion.get(node.versionId) ?? [];
    let routeCount = 0;
    for (const recipeId of recipes) {
      const recipeEdge: ImpactPathEdge = {
        sourceType: 'INGREDIENT', sourceId: node.ingredientId, relationship: 'USED_IN_RECIPE',
        targetType: 'RECIPE', targetId: recipeId, sourceVersionId: node.versionId, targetVersionId: null,
      };
      const recipePath = [...componentPath, recipeEdge];
      addPath(node, recipePath, { recipeId });
      routeCount += 1;
      for (const productId of productsByRecipe.get(recipeId) ?? []) {
        const productEdge: ImpactPathEdge = {
          sourceType: 'RECIPE', sourceId: recipeId, relationship: 'USED_IN_PRODUCT',
          targetType: 'PRODUCT', targetId: productId, sourceVersionId: null, targetVersionId: null,
        };
        const productPath = [...recipePath, productEdge];
        addPath(node, productPath, { recipeId, productId });
        routeCount += 1;
        for (const labelId of labelsByProduct.get(productId) ?? []) {
          addPath(node, [...productPath, {
            sourceType: 'PRODUCT', sourceId: productId, relationship: 'HAS_LABEL',
            targetType: 'LABEL', targetId: labelId, sourceVersionId: null, targetVersionId: null,
          }], { recipeId, productId, labelId });
          routeCount += 1;
        }
      }
    }
    for (const lotId of lots) {
      const lotEdge: ImpactPathEdge = {
        sourceType: 'INGREDIENT', sourceId: node.ingredientId, relationship: 'CONSUMED_BY_LOT',
        targetType: 'PRODUCTION_LOT', targetId: lotId, sourceVersionId: node.versionId, targetVersionId: null,
      };
      addPath(node, [...componentPath, lotEdge], { productionLotId: lotId });
      routeCount += 1;
      for (const shipmentId of shipmentsByLot.get(lotId) ?? []) {
        addPath(node, [...componentPath, lotEdge, {
          sourceType: 'PRODUCTION_LOT', sourceId: lotId, relationship: 'INCLUDED_IN_SHIPMENT',
          targetType: 'SHIPMENT', targetId: shipmentId, sourceVersionId: null, targetVersionId: null,
        }], { productionLotId: lotId, shipmentId });
        routeCount += 1;
      }
    }
    if (routeCount === 0) addPath(node, componentPath);
  }

  const versionOverridesForFormula = new Map([[after.ingredientId, after.id]]);
  const allProductRecipeIds = unique([...recipesByProduct.values()].flat());
  const ingredientVersionsByRecipe = await groupedIds(
    `SELECT ri.recipe_id AS group_id, ri.ingredient_version_id AS id FROM recipe_ingredients ri
     WHERE ri.recipe_id IN (${placeholdersFor(allProductRecipeIds)})
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = ri.id AND o.state <> 'COMPLETE')`,
    allProductRecipeIds,
  );
  const labelAssessments: LabelAgreementInput[] = [];
  for (const productId of distinctProducts) {
    const formulaSpecifications = new Map<string, SpecificationSnapshot>();
    const formulaUnresolved: string[] = [];
    const recipeIdsForProduct = recipesByProduct.get(productId) ?? [];
    if (recipeIdsForProduct.length === 0) formulaUnresolved.push('Product has no linked recipes.');
    for (const recipeId of recipeIdsForProduct) {
      const versionIds = ingredientVersionsByRecipe.get(recipeId) ?? [];
      if (versionIds.length === 0) formulaUnresolved.push(`Recipe ${recipeId} has no ingredient versions.`);
      for (const versionId of versionIds) {
        const storedRoot = await specForVersion(versionId);
        const formulaRoot = storedRoot.ingredientId === after.ingredientId ? after : storedRoot;
        const nodes = await traverseNestedIngredients(formulaRoot, loadComponents, versionOverridesForFormula);
        for (const node of nodes) {
          const specification = await specForVersion(node.versionId);
          if (node.cycleDetected) formulaUnresolved.push('Nested ingredient cycle detected.');
          formulaSpecifications.set(specification.id, specification);
        }
      }
    }
    const formulaSummary = deriveExpectedAllergens([...formulaSpecifications.values()], formulaUnresolved);
    const labels = labelRowsByProduct.get(productId) ?? new Map();
    if (labels.size === 0) {
      labelAssessments.push({
        productId,
        labelId: null,
        expectedDeclarations: formulaSummary.declarations,
        declaredDeclarations: [],
        unresolved: formulaSummary.unresolved,
        evidenceReferences: formulaSummary.evidenceReferences,
      });
    }
    for (const [labelId, declaredDeclarations] of labels) {
      labelAssessments.push({
        productId,
        labelId,
        expectedDeclarations: formulaSummary.declarations,
        declaredDeclarations,
        unresolved: formulaSummary.unresolved,
        evidenceReferences: formulaSummary.evidenceReferences,
      });
    }
  }

  const allEvidenceSnapshots = new Map<string, { ingredientVersionId: string; evidence: SpecificationEvidence }>();
  for (const [versionId, pending] of specCache) {
    const specification = await pending;
    for (const evidence of specification.evidence) {
      allEvidenceSnapshots.set(`${versionId}:${evidence.reference}:${evidence.evidenceStatus}:${evidence.sourceText}`, {
        ingredientVersionId: versionId,
        evidence,
      });
    }
  }
  return {
    nestedIngredients,
    recipeIds: distinctRecipes,
    productIds: distinctProducts,
    labelIds: distinctLabels,
    lotIds: distinctLots,
    shipmentIds: distinctShipments,
    paths,
    evidenceSnapshots: [...allEvidenceSnapshots.values()],
    labelAssessments,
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

interface ImpactPathRow {
  id: string;
  root_ingredient_id: string;
  recipe_id: string | null;
  product_id: string | null;
  label_id: string | null;
  production_lot_id: string | null;
  shipment_id: string | null;
  indirect: number;
}

interface ImpactPathEdgeRow {
  id: string;
  path_id: string;
  sequence_number: number;
  source_type: string;
  source_id: string;
  relationship: string;
  target_type: string;
  target_id: string;
  source_version_id: string | null;
  target_version_id: string | null;
}

function pathEntityType(value: string): ImpactPathEdge['sourceType'] {
  if (value === 'INGREDIENT' || value === 'RECIPE' || value === 'PRODUCT' || value === 'LABEL'
      || value === 'PRODUCTION_LOT' || value === 'SHIPMENT') return value;
  throw new Error(`Unsupported impact path entity type: ${value}`);
}

function pathRelationship(value: string): ImpactPathEdge['relationship'] {
  if (value === 'CONTAINS_COMPONENT' || value === 'USED_IN_RECIPE' || value === 'USED_IN_PRODUCT'
      || value === 'HAS_LABEL' || value === 'CONSUMED_BY_LOT' || value === 'INCLUDED_IN_SHIPMENT') return value;
  throw new Error(`Unsupported impact path relationship: ${value}`);
}

export async function persistImpactPaths(assessmentId: string, paths: ImpactPath[]): Promise<void> {
  if (paths.length > 5000) throw new Error('Impact path limit exceeded.');
  if (paths.reduce((total, path) => total + path.edges.length, 0) > 10000) {
    throw new Error('Impact path edge limit exceeded.');
  }
  for (const path of paths) {
    const pathId = deterministicId('impact-path', `${assessmentId}:${JSON.stringify(path)}`);
    await insertVerified('impact_paths', {
      id: pathId,
      assessment_id: assessmentId,
      root_ingredient_id: path.rootIngredientId,
      recipe_id: path.recipeId,
      product_id: path.productId,
      label_id: path.labelId,
      production_lot_id: path.productionLotId,
      shipment_id: path.shipmentId,
      indirect: path.indirect ? 1 : 0,
    }, 'id');
    for (const [sequence, edge] of path.edges.entries()) {
      await insertVerified('impact_path_edges', {
        id: deterministicId('impact-path-edge', `${pathId}:${sequence}`),
        path_id: pathId,
        sequence_number: sequence,
        source_type: edge.sourceType,
        source_id: edge.sourceId,
        relationship: edge.relationship,
        target_type: edge.targetType,
        target_id: edge.targetId,
        source_version_id: edge.sourceVersionId,
        target_version_id: edge.targetVersionId,
      }, 'id');
    }
  }
}

export async function loadImpactPaths(assessmentId: string): Promise<ImpactPath[]> {
  const result = await sql.prepare<ImpactPathRow>(
    `SELECT id, root_ingredient_id, recipe_id, product_id, label_id,
     production_lot_id, shipment_id, indirect FROM impact_paths
     WHERE assessment_id = ? ORDER BY id LIMIT 5001`,
  ).bindParams(assessmentId).execute();
  if (result.rows.length > 5000) throw new Error('Assessment path limit exceeded.');
  if (result.rows.length === 0) return [];
  const pathIds = result.rows.map((row) => row.id);
  const edgeResult = await sql.prepare<ImpactPathEdgeRow>(
    `SELECT id, path_id, sequence_number, source_type, source_id, relationship,
     target_type, target_id, source_version_id, target_version_id
     FROM impact_path_edges WHERE path_id IN (${pathIds.map(() => '?').join(', ')})
     ORDER BY path_id, sequence_number LIMIT 10001`,
  ).bindParams(...pathIds).execute();
  if (edgeResult.rows.length > 10000) throw new Error('Assessment path edge limit exceeded.');
  const edgesByPath = new Map<string, ImpactPathEdge[]>();
  for (const row of edgeResult.rows) {
    const edges = edgesByPath.get(row.path_id) ?? [];
    edges.push({
      sourceType: pathEntityType(row.source_type),
      sourceId: row.source_id,
      relationship: pathRelationship(row.relationship),
      targetType: pathEntityType(row.target_type),
      targetId: row.target_id,
      sourceVersionId: row.source_version_id,
      targetVersionId: row.target_version_id,
    });
    edgesByPath.set(row.path_id, edges);
  }
  return result.rows.map((row) => {
    const edges = edgesByPath.get(row.id) ?? [];
    return {
      rootIngredientId: row.root_ingredient_id,
      ingredientIds: [
        row.root_ingredient_id,
        ...edges.filter((edge) => edge.relationship === 'CONTAINS_COMPONENT').map((edge) => edge.targetId),
      ],
      recipeId: row.recipe_id,
      productId: row.product_id,
      labelId: row.label_id,
      productionLotId: row.production_lot_id,
      shipmentId: row.shipment_id,
      indirect: row.indirect === 1,
      edges,
    };
  });
}

export async function persistAssessmentEvidence(
  assessmentId: string,
  snapshots: { ingredientVersionId: string; evidence: SpecificationEvidence }[],
): Promise<void> {
  const uniqueSnapshots = new Map(snapshots.map((item) => [
    `${item.ingredientVersionId}:${item.evidence.reference}:${item.evidence.evidenceStatus}:${item.evidence.sourceText}`,
    item,
  ]));
  if (uniqueSnapshots.size > 5000 || new Set([...uniqueSnapshots.values()].map((item) => item.evidence.reference)).size > 500) {
    throw new Error('Assessment evidence limit exceeded.');
  }
  for (const item of uniqueSnapshots.values()) {
    const id = deterministicId('assessment-evidence', `${assessmentId}:${JSON.stringify(item)}`);
    await insertVerified('evidence_documents', {
      id,
      ingredient_version_id: item.ingredientVersionId,
      assessment_id: assessmentId,
      reference: item.evidence.reference,
      evidence_status: item.evidence.evidenceStatus,
      source_text: item.evidence.sourceText,
    }, 'id');
  }
}

export async function loadAssessmentEvidenceReferences(assessmentId: string): Promise<string[]> {
  const result = await sql.prepare<{ reference: string }>(
    `SELECT DISTINCT reference FROM evidence_documents WHERE assessment_id = ?
     AND reference <> ? ORDER BY reference LIMIT 501`,
  ).bindParams(assessmentId, 'ASSESSMENT-SNAPSHOT').execute();
  if (result.rows.length > 500) throw new Error('Assessment evidence reference limit exceeded.');
  return result.rows.map((item) => item.reference);
}

export async function persistFindingEvidence(
  assessmentId: string,
  findingId: string,
  references: string[],
): Promise<void> {
  const distinctReferences = unique(references);
  if (distinctReferences.length === 0) {
    await insertVerified('impact_finding_evidence', {
      id: deterministicId('finding-evidence-empty', findingId),
      assessment_id: assessmentId,
      finding_id: findingId,
      evidence_document_id: null,
    }, 'id');
    return;
  }
  const result = await sql.prepare<{ id: string; reference: string }>(
    `SELECT id, reference FROM evidence_documents
     WHERE assessment_id = ? AND reference IN (${distinctReferences.map(() => '?').join(', ')})
     ORDER BY reference, id LIMIT 5001`,
  ).bindParams(assessmentId, ...distinctReferences).execute();
  if (result.rows.length > 5000) throw new Error('Finding evidence limit exceeded.');
  const foundReferences = new Set(result.rows.map((item) => item.reference));
  if (distinctReferences.some((reference) => !foundReferences.has(reference))) {
    throw new Error('Finding references evidence that was not preserved in the assessment snapshot.');
  }
  for (const evidence of result.rows) {
    await insertVerified('impact_finding_evidence', {
      id: deterministicId('finding-evidence', `${findingId}:${evidence.id}`),
      assessment_id: assessmentId,
      finding_id: findingId,
      evidence_document_id: evidence.id,
    }, 'id');
  }
}

export async function loadFindingEvidence(findingIds: string[]): Promise<Map<string, string[]>> {
  if (findingIds.length === 0) return new Map();
  if (findingIds.length > 500) throw new Error('Assessment finding evidence limit exceeded.');
  const result = await sql.prepare<{ finding_id: string; reference: string | null }>(
    `SELECT fe.finding_id, ed.reference FROM impact_finding_evidence fe
     LEFT JOIN evidence_documents ed ON ed.id = fe.evidence_document_id
     WHERE fe.finding_id IN (${findingIds.map(() => '?').join(', ')})
     ORDER BY fe.finding_id, ed.reference LIMIT 10001`,
  ).bindParams(...findingIds).execute();
  if (result.rows.length > 10000) throw new Error('Assessment finding evidence limit exceeded.');
  const evidenceByFinding = new Map<string, string[]>();
  for (const row of result.rows) {
    const references = evidenceByFinding.get(row.finding_id) ?? [];
    if (row.reference !== null) references.push(row.reference);
    evidenceByFinding.set(row.finding_id, references);
  }
  for (const [findingId, references] of evidenceByFinding) {
    evidenceByFinding.set(findingId, unique(references));
  }
  return evidenceByFinding;
}

export async function persistAssessmentUnresolved(assessmentId: string, unresolved: string[]): Promise<void> {
  const details = unique(unresolved);
  if (details.length > 500) throw new Error('Assessment unresolved detail limit exceeded.');
  for (const detail of details) {
    const detailHash = createHash('sha256').update(detail).digest('hex');
    await insertVerified('impact_assessment_unresolved', {
      id: deterministicId('assessment-unresolved', `${assessmentId}:${detail}`),
      assessment_id: assessmentId,
      detail,
      detail_hash: detailHash,
    }, 'id');
  }
}

export async function loadAssessmentUnresolved(assessmentId: string): Promise<string[]> {
  const result = await sql.prepare<{ detail: string }>(
    'SELECT detail FROM impact_assessment_unresolved WHERE assessment_id = ? ORDER BY detail_hash LIMIT 501',
  ).bindParams(assessmentId).execute();
  if (result.rows.length > 500) throw new Error('Assessment unresolved detail limit exceeded.');
  return result.rows.map((row) => row.detail);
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
  await insertVerified('change_events', {
    id: changeId,
    ingredient_id: input.ingredientId,
    previous_version_id: input.previousVersionId,
    proposed_version_id: input.proposedVersionId,
    status: 'PROPOSED',
    idempotency_key: key,
  }, 'id');
  const assessmentId = deterministicId('assessment', key);
  const existing = await sql.prepare<{ id: string; status: string }>(
    'SELECT id, status FROM impact_assessments WHERE idempotency_key = ?',
  ).bindParams(key).execute();
  if (existing.rows.length === 1) {
    if (existing.rows[0].status === 'COMPLETE') {
      const result = await listImpactAssessment(existing.rows[0].id);
      if (result) return result;
    }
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
    evidenceReferences: unique(graph.evidenceSnapshots.map((item) => item.evidence.reference)),
    paths: graph.paths,
    labelAssessments: graph.labelAssessments,
  });

  await persistAssessmentEvidence(assessmentId, graph.evidenceSnapshots);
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
    await persistFindingEvidence(assessmentId, findingId, finding.evidenceReferences);
  }
  await persistImpactPaths(assessmentId, result.paths);
  await persistAssessmentUnresolved(assessmentId, result.unresolved);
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

  const named = await withEntityNames(assessmentId, result.findings, result.unresolved);
  const persistedPaths = await loadImpactPaths(assessmentId);
  return {
    id: assessmentId,
    label: named.label,
    changeEventId: changeId,
    status: 'COMPLETE',
    comparison,
    severity: result.severity,
    requiresReview: result.requiresReview,
    unresolved: named.unresolved,
    findings: named.findings,
    paths: persistedPaths,
    impactedIngredientIds: unique(graph.nestedIngredients.map((item) => item.ingredientId)),
    impactedRecipeIds: graph.recipeIds,
    impactedProductIds: graph.productIds,
    impactedLabelIds: graph.labelIds,
    impactedLotIds: graph.lotIds,
    impactedShipmentIds: graph.shipmentIds,
  };
}

export async function listImpactAssessments(limit = 100): Promise<{ id: string; change_event_id: string; status: string; label: string }[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be 1 to 100');
  const result = await sql.prepare<{ id: string; change_event_id: string; status: string }>(
    'SELECT id, change_event_id, status FROM impact_assessments ORDER BY created_at DESC, id LIMIT 100',
  ).execute();
  const rows = result.rows.slice(0, limit);
  const labels = await resolveEntityLabels(rows.map((row) => ({ type: 'IMPACT_ASSESSMENT', id: row.id })));
  return rows.map((row) => ({ ...row, label: labels.get(nameKey('IMPACT_ASSESSMENT', row.id)) ?? row.id }));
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
  const [evidenceReferences, paths, unresolvedRows, findingEvidence] = await Promise.all([
    loadAssessmentEvidenceReferences(assessmentId),
    loadImpactPaths(assessmentId),
    loadAssessmentUnresolved(assessmentId),
    loadFindingEvidence(findings.rows.map((item) => item.id)),
  ]);
  const allEvidenceReferences = evidenceReferences.length > 0 ? evidenceReferences
    : unique([...before.evidence, ...after.evidence].map((item) => item.reference));
  const unresolved = unresolvedRows.length > 0 ? unresolvedRows : comparison.unresolved;
  const named = await withEntityNames(row.id, findings.rows.map((item) => ({
    ...item,
    evidenceReferences: findingEvidence.get(item.id) ?? allEvidenceReferences,
  })), unresolved);
  const mapped = named.findings;
  return {
    id: row.id,
    label: named.label,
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
    requiresReview: comparison.requiresReview || unresolved.length > 0
      || mapped.some((item) => item.entityType === 'LABEL'),
    unresolved: named.unresolved,
    findings: mapped,
    paths,
    impactedIngredientIds: mapped.filter((item) => item.entityType === 'INGREDIENT').map((item) => item.entityId),
    impactedRecipeIds: mapped.filter((item) => item.entityType === 'RECIPE').map((item) => item.entityId),
    impactedProductIds: mapped.filter((item) => item.entityType === 'PRODUCT').map((item) => item.entityId),
    impactedLabelIds: unique([
      ...mapped.filter((item) => item.entityType === 'LABEL').map((item) => item.entityId),
      ...paths.map((path) => path.labelId).filter((labelId): labelId is string => labelId !== null),
    ]),
    impactedLotIds: mapped.filter((item) => item.entityType === 'PRODUCTION_LOT').map((item) => item.entityId),
    impactedShipmentIds: mapped.filter((item) => item.entityType === 'SHIPMENT').map((item) => item.entityId),
  };
}
