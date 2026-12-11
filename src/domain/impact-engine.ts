import type { ImpactFinding, ImpactPath, ImpactPathEdge, ImpactSeverity } from '../shared/impact';
import type {
  EvidenceStatus, SpecificationComparison, SpecificationDeclaration, SpecificationSnapshot,
} from '../shared/specifications';

export interface IngredientGraphNode {
  ingredientId: string;
  versionId: string;
  parentVersionId: string;
  path: string[];
  versionPath: string[];
  cycleDetected: boolean;
}

export interface LabelAgreementInput {
  productId: string;
  labelId: string | null;
  expectedDeclarations: SpecificationDeclaration[];
  declaredDeclarations: Pick<SpecificationDeclaration, 'allergenId' | 'allergenName' | 'declarationType'>[];
  unresolved: string[];
  evidenceReferences: string[];
}

export interface ExpectedAllergenSummary {
  declarations: SpecificationDeclaration[];
  unresolved: string[];
  evidenceReferences: string[];
}

export function deriveExpectedAllergens(
  specifications: SpecificationSnapshot[],
  additionalUnresolved: string[] = [],
): ExpectedAllergenSummary {
  const declarations = new Map<string, SpecificationDeclaration>();
  const unresolved = [...additionalUnresolved];
  const evidenceReferences: string[] = [];
  for (const specification of specifications) {
    if (specification.declarationCompleteness !== 'COMPLETE') {
      unresolved.push(`${specification.ingredientId} declaration completeness is ${specification.declarationCompleteness}.`);
    }
    if (specification.verificationStatus === 'UNKNOWN' || specification.verificationStatus === 'UNVERIFIED') {
      unresolved.push(`${specification.ingredientId} specification is ${specification.verificationStatus}.`);
    }
    if (specification.evidence.length === 0) {
      unresolved.push(`${specification.ingredientId} has no source evidence.`);
    }
    for (const evidence of specification.evidence) {
      evidenceReferences.push(evidence.reference);
      if (evidence.evidenceStatus === 'UNKNOWN' || evidence.evidenceStatus === 'UNVERIFIED') {
        unresolved.push(`${specification.ingredientId} evidence ${evidence.reference} is ${evidence.evidenceStatus}.`);
      }
    }
    for (const declaration of specification.declarations) {
      const key = declarationKey(declaration);
      const current = declarations.get(key);
      if (!current || (current.evidenceStatus !== 'CONFIRMED' && current.evidenceStatus !== 'DECLARED')) {
        declarations.set(key, declaration);
      }
      if (declaration.evidenceStatus === 'UNKNOWN' || declaration.evidenceStatus === 'UNVERIFIED') {
        unresolved.push(`${specification.ingredientId} ${declaration.allergenName} ${declaration.declarationType} is ${declaration.evidenceStatus}.`);
      }
    }
  }
  return {
    declarations: [...declarations.values()].sort((a, b) => declarationKey(a).localeCompare(declarationKey(b))),
    unresolved: [...new Set(unresolved)].sort(),
    evidenceReferences: [...new Set(evidenceReferences)].sort(),
  };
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
  labelAssessments?: LabelAgreementInput[];
}

function evidenceStatus(comparison: SpecificationComparison):
  'CONFIRMED' | 'DECLARED' | 'UNKNOWN' | 'UNVERIFIED' {
  const statuses = [
    comparison.before.verificationStatus,
    comparison.after.verificationStatus,
    ...comparison.before.evidence.map((item) => item.evidenceStatus),
    ...comparison.before.declarations.map((item) => item.evidenceStatus),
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
  versionOverrides: ReadonlyMap<string, string> = new Map(),
): Promise<IngredientGraphNode[]> {
  return (async () => {
    const nodes: IngredientGraphNode[] = [{
      ingredientId: root.ingredientId,
      versionId: root.id,
      parentVersionId: '',
      path: [root.ingredientId],
      versionPath: [root.id],
      cycleDetected: false,
    }];
    const cache = new Map<string, Promise<{ ingredientId: string; versionId: string }[]>>();
    let visits = 0;
    async function visit(
      parentVersionId: string,
      path: string[],
      versionPath: string[],
      ancestors: Set<string>,
    ): Promise<void> {
      let pending = cache.get(parentVersionId);
      if (!pending) {
        pending = loadComponents(parentVersionId);
        cache.set(parentVersionId, pending);
      }
      const components = await pending;
      for (const component of components) {
        if (++visits > 1000) throw new Error('Impact traversal exceeds the supported limit.');
        const nextPath = [...path, component.ingredientId];
        const nextVersion = versionOverrides.get(component.ingredientId) ?? component.versionId;
        const cycleDetected = ancestors.has(component.ingredientId);
        const node: IngredientGraphNode = {
          ingredientId: component.ingredientId,
          versionId: nextVersion,
          parentVersionId,
          path: nextPath,
          versionPath: [...versionPath, nextVersion],
          cycleDetected,
        };
        nodes.push(node);
        if (!cycleDetected) {
          await visit(nextVersion, nextPath, node.versionPath, new Set([...ancestors, component.ingredientId]));
        }
      }
    }
    await visit(root.id, [root.ingredientId], [root.id], new Set([root.ingredientId]));
    return nodes.sort((a, b) => `${a.path.join(':')}:${a.versionPath.join(':')}`.localeCompare(`${b.path.join(':')}:${b.versionPath.join(':')}`));
  })();
}

function severityRank(severity: ImpactSeverity): number {
  return severity === 'CRITICAL' ? 4 : severity === 'HIGH' ? 3 : severity === 'MEDIUM' ? 2 : 1;
}

function maxSeverity(left: ImpactSeverity, right: ImpactSeverity): ImpactSeverity {
  return severityRank(left) >= severityRank(right) ? left : right;
}

function declarationKey(declaration: Pick<SpecificationDeclaration, 'allergenId' | 'declarationType'>): string {
  return `${declaration.allergenId}:${declaration.declarationType}`;
}

function labelEvidenceStatus(declarations: SpecificationDeclaration[], unresolved: string[]): EvidenceStatus {
  const statuses = declarations.map((item) => item.evidenceStatus);
  if (statuses.includes('UNVERIFIED') || unresolved.some((item) => item.includes('UNVERIFIED'))) return 'UNVERIFIED';
  if (statuses.includes('UNKNOWN') || unresolved.some((item) => item.includes('UNKNOWN'))) return 'UNKNOWN';
  if (statuses.includes('CONFIRMED')) return 'CONFIRMED';
  return 'DECLARED';
}

export function runImpactEngine(input: ImpactGraphInput): {
  severity: ImpactSeverity;
  requiresReview: boolean;
  unresolved: string[];
  findings: ImpactFinding[];
  paths: ImpactPath[];
} {
  let severity = calculateSeverity(input.comparison);
  const status = evidenceStatus(input.comparison);
  const unresolved = [...input.comparison.unresolved];
  if (input.nestedIngredients.some((item) => item.cycleDetected)) {
    unresolved.push('Nested ingredient cycle detected');
    severity = maxSeverity(severity, 'HIGH');
  }
  const requiresReview = input.comparison.requiresReview || unresolved.length > 0
    || input.nestedIngredients.some((item) => item.cycleDetected);
  const findingsByKey = new Map<string, ImpactFinding>();
  let labelReviewRequired = false;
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
    edges: node.path.slice(1).map((ingredientId, index): ImpactPathEdge => ({
      sourceType: 'INGREDIENT',
      sourceId: node.path[index],
      relationship: 'CONTAINS_COMPONENT',
      targetType: 'INGREDIENT',
      targetId: ingredientId,
      sourceVersionId: node.versionPath?.[index] ?? null,
      targetVersionId: node.versionPath?.[index + 1] ?? null,
    })),
  }));

  const addFinding = (
    entityType: ImpactFinding['entityType'],
    entityId: string,
    description: string,
    options: { severity?: ImpactSeverity; evidenceStatus?: EvidenceStatus; evidenceReferences?: string[] } = {},
  ) => {
    const key = `${entityType}:${entityId}`;
    const current = findingsByKey.get(key);
    if (current) {
      if (!current.description.includes(description)) current.description = `${current.description} ${description}`;
      current.evidenceReferences = [...new Set([...current.evidenceReferences, ...(options.evidenceReferences ?? evidenceReferences)])].sort();
      current.severity = maxSeverity(current.severity, options.severity ?? severity);
      if (current.evidenceStatus === 'DECLARED' && options.evidenceStatus) current.evidenceStatus = options.evidenceStatus;
      return;
    }
    findingsByKey.set(key, {
      id: key,
      entityType,
      entityId,
      severity: options.severity ?? severity,
      evidenceStatus: options.evidenceStatus ?? status,
      description,
      evidenceReferences: [...new Set(options.evidenceReferences ?? evidenceReferences)].sort(),
    });
  };

  addFinding('INGREDIENT', root, `Specification change assessed for ingredient ${root}.`);
  input.nestedIngredients.filter((node) => node.ingredientId !== root).forEach((node) => {
    addFinding('INGREDIENT', node.ingredientId, `Nested ingredient impacted through ${node.path.join(' -> ')}.`);
  });
  input.recipeIds.forEach((id) => addFinding('RECIPE', id, `Recipe ${id} contains an impacted ingredient version.`));
  input.productIds.forEach((id) => addFinding('PRODUCT', id, `Product ${id} is linked to an impacted recipe.`));
  if (!input.labelAssessments) {
    input.labelIds.forEach((id) => addFinding('LABEL', id, `Product label ${id} requires declaration review.`));
  }
  for (const label of input.labelAssessments ?? []) {
    const declared = new Map(label.declaredDeclarations.map((item) => [declarationKey(item), item]));
    const definitelyExpected = new Set(label.expectedDeclarations
      .filter((item) => item.evidenceStatus === 'CONFIRMED' || item.evidenceStatus === 'DECLARED')
      .map(declarationKey));
    const missing = label.expectedDeclarations.filter((item) =>
      (item.evidenceStatus === 'CONFIRMED' || item.evidenceStatus === 'DECLARED')
      && !declared.has(declarationKey(item)));
    const extra = label.unresolved.length === 0
      ? label.declaredDeclarations.filter((item) => !definitelyExpected.has(declarationKey(item))) : [];
    const issues = [
      ...missing.map((item) => `Missing ${item.allergenName} (${item.declarationType})`),
      ...extra.map((item) => `Label-only ${item.allergenName} (${item.declarationType})`),
      ...label.unresolved.map((item) => `Unresolved formulation evidence: ${item}`),
    ];
    if (label.labelId === null) issues.unshift('No product-label version exists');
    if (issues.length > 0) {
      labelReviewRequired = true;
      const findingSeverity: ImpactSeverity = missing.some((item) => item.declarationType === 'CONTAINS') ? 'CRITICAL' : 'HIGH';
      severity = maxSeverity(severity, findingSeverity);
      unresolved.push(...label.unresolved);
      const findingType = label.labelId === null ? 'PRODUCT' : 'LABEL';
      const findingId = label.labelId ?? label.productId;
      addFinding(findingType,
        findingId,
        `${label.labelId === null ? `Product ${label.productId}` : `Product label ${label.labelId}`} requires review: ${issues.join('; ')}. Declarations were not changed.`,
        {
          severity: findingSeverity,
          evidenceStatus: labelEvidenceStatus(label.expectedDeclarations, label.unresolved),
          evidenceReferences: label.evidenceReferences,
        });
    }
  }
  input.lotIds.forEach((id) => addFinding('PRODUCTION_LOT', id, `Production lot ${id} consumed an impacted historical ingredient version.`));
  input.shipmentIds.forEach((id) => addFinding('SHIPMENT', id, `Shipment ${id} contains an impacted production lot.`));

  const findings = [...findingsByKey.values()].sort((a, b) => `${a.entityType}:${a.entityId}`.localeCompare(`${b.entityType}:${b.entityId}`));
  return {
    severity,
    requiresReview: requiresReview || labelReviewRequired,
    unresolved: [...new Set(unresolved)].sort(),
    findings,
    paths,
  };
}
