import type { ImpactFinding, ImpactPath, ImpactSeverity } from '../shared/impact';
import type { SpecificationComparison, SpecificationSnapshot } from '../shared/specifications';

export interface IngredientGraphNode {
  ingredientId: string;
  versionId: string;
  parentVersionId: string;
  path: string[];
  cycleDetected: boolean;
}

export interface ImpactGraphInput {
  comparison: SpecificationComparison;
  nestedIngredients: IngredientGraphNode[];
  recipeIds: string[];
  productIds: string[];
  labelIds: string[];
  lotIds: string[];
  shipmentIds: string[];
  evidenceReferences: string[];
  paths?: ImpactPath[];
  versionNames?: Record<string, string>;
  productNames?: Record<string, string>;
  lotCodes?: Record<string, string>;
  shipmentReferences?: Record<string, string>;
}

function evidenceStatus(comparison: SpecificationComparison):
  'CONFIRMED' | 'DECLARED' | 'UNKNOWN' | 'UNVERIFIED' {
  const statuses = [
    comparison.before.verificationStatus,
    comparison.after.verificationStatus,
    ...comparison.after.evidence.map((item) => item.evidenceStatus),
    ...comparison.after.declarations.map((item) => item.evidenceStatus),
  ];
  if (statuses.includes('UNVERIFIED')) return 'UNVERIFIED';
  if (statuses.includes('UNKNOWN')) return 'UNKNOWN';
  if (statuses.includes('CONFIRMED')) return 'CONFIRMED';
  return 'DECLARED';
}

export function calculateSeverity(comparison: SpecificationComparison): ImpactSeverity {
  if (comparison.unresolved.length > 0) return 'HIGH';
  if (comparison.addedDeclarations.some((item) => item.declarationType === 'CONTAINS')) return 'CRITICAL';
  if (comparison.removedDeclarations.length > 0
      || comparison.changedDeclarationStatuses.length > 0
      || comparison.changedComponents.length > 0
      || comparison.addedComponents.length > 0
      || comparison.removedComponents.length > 0) return 'HIGH';
  if (comparison.addedDeclarations.length > 0 || comparison.formulationChanged
      || comparison.supplierComparison === 'CHANGED') return 'MEDIUM';
  return 'LOW';
}

export function traverseNestedIngredients(
  root: SpecificationSnapshot,
  loadComponents: (versionId: string) => Promise<{
    ingredientId: string;
    versionId: string;
  }[]>,
): Promise<IngredientGraphNode[]> {
  return (async () => {
    const nodes = new Map<string, IngredientGraphNode>();
    const visitedVersions = new Set<string>();
    const activeVersions = new Set<string>();
    async function visit(parentVersionId: string, ingredientId: string, path: string[]): Promise<void> {
      if (activeVersions.has(parentVersionId)) {
        const node = nodes.get(ingredientId);
        if (node) node.cycleDetected = true;
        return;
      }
      if (visitedVersions.has(parentVersionId)) return;
      activeVersions.add(parentVersionId);
      const components = await loadComponents(parentVersionId);
      for (const component of components) {
        const nextPath = [...path, component.ingredientId];
        nodes.set(component.ingredientId, {
          ingredientId: component.ingredientId,
          versionId: component.versionId,
          parentVersionId,
          path: nextPath,
          cycleDetected: false,
        });
        await visit(component.versionId, component.ingredientId, nextPath);
      }
      activeVersions.delete(parentVersionId);
      visitedVersions.add(parentVersionId);
    }
    nodes.set(root.ingredientId, {
      ingredientId: root.ingredientId,
      versionId: root.id,
      parentVersionId: '',
      path: [root.ingredientId],
      cycleDetected: false,
    });
    await visit(root.id, root.ingredientId, [root.ingredientId]);
    return [...nodes.values()].sort((a, b) => a.ingredientId.localeCompare(b.ingredientId));
  })();
}

export function runImpactEngine(input: ImpactGraphInput): {
  severity: ImpactSeverity;
  requiresReview: boolean;
  unresolved: string[];
  findings: ImpactFinding[];
  paths: ImpactPath[];
} {
  const severity = calculateSeverity(input.comparison);
  const status = evidenceStatus(input.comparison);
  const unresolved = [...input.comparison.unresolved];
  if (input.nestedIngredients.some((item) => item.cycleDetected)) {
    unresolved.push('Nested ingredient cycle detected');
  }
  const requiresReview = input.comparison.requiresReview || unresolved.length > 0
    || input.nestedIngredients.some((item) => item.cycleDetected);
  const findings: ImpactFinding[] = [];
  const root = input.comparison.after.ingredientId;
  const evidenceReferences = input.evidenceReferences.length > 0
    ? [...input.evidenceReferences].sort() : input.comparison.after.evidence.map((item) => item.reference).sort();

  const paths: ImpactPath[] = input.paths ?? input.nestedIngredients.map((node) => ({
    rootIngredientId: root,
    ingredientIds: node.path,
    recipeId: null,
    productId: null,
    labelId: null,
    productionLotId: null,
    shipmentId: null,
    indirect: node.path.length > 1,
  }));

  const addFinding = (entityType: ImpactFinding['entityType'], entityId: string, description: string) => {
    findings.push({
      id: `${entityType}:${entityId}`,
      entityType,
      entityId,
      severity,
      evidenceStatus: status,
      description,
      evidenceReferences,
    });
  };

  addFinding('INGREDIENT', root, `Specification change assessed for ingredient ${root}.`);
  input.nestedIngredients.filter((node) => node.ingredientId !== root).forEach((node) => {
    addFinding('INGREDIENT', node.ingredientId, `Nested ingredient impacted through ${node.path.join(' -> ')}.`);
  });
  input.recipeIds.forEach((id) => addFinding('RECIPE', id, `Recipe ${id} contains an impacted ingredient version.`));
  input.productIds.forEach((id) => addFinding('PRODUCT', id, `Product ${id} is linked to an impacted recipe.`));
  input.labelIds.forEach((id) => addFinding('LABEL', id, `Product label ${id} requires declaration review.`));
  input.lotIds.forEach((id) => addFinding('PRODUCTION_LOT', id, `Production lot ${id} consumed an impacted historical ingredient version.`));
  input.shipmentIds.forEach((id) => addFinding('SHIPMENT', id, `Shipment ${id} contains an impacted production lot.`));

  findings.sort((a, b) => `${a.entityType}:${a.entityId}`.localeCompare(`${b.entityType}:${b.entityId}`));
  return { severity, requiresReview, unresolved: [...new Set(unresolved)].sort(), findings, paths };
}
