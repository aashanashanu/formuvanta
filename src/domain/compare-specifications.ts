import type {
  SpecificationComparison, SpecificationDeclaration, SpecificationSnapshot,
} from '../shared/specifications';

function declarationKey(declaration: SpecificationDeclaration): string {
  return `${declaration.allergenId}:${declaration.declarationType}`;
}

export function compareSpecifications(before: SpecificationSnapshot, after: SpecificationSnapshot): SpecificationComparison {
  if (before.ingredientId !== after.ingredientId || before.id === after.id) {
    throw new Error('Choose two different versions of the same ingredient.');
  }
  const oldDeclarations = new Map(before.declarations.map((item) => [declarationKey(item), item]));
  const newDeclarations = new Map(after.declarations.map((item) => [declarationKey(item), item]));
  const oldComponents = new Map(before.components.map((item) => [item.ingredientId, item]));
  const newComponents = new Map(after.components.map((item) => [item.ingredientId, item]));

  const addedDeclarations = after.declarations.filter((item) => !oldDeclarations.has(declarationKey(item)));
  const removedDeclarations = before.declarations.filter((item) => !newDeclarations.has(declarationKey(item)));
  const changedDeclarationStatuses = after.declarations.flatMap((item) => {
    const previous = oldDeclarations.get(declarationKey(item));
    return previous && previous.evidenceStatus !== item.evidenceStatus ? [{ before: previous, after: item }] : [];
  });
  const addedComponents = after.components.filter((item) => !oldComponents.has(item.ingredientId));
  const removedComponents = before.components.filter((item) => !newComponents.has(item.ingredientId));
  const changedComponents = after.components.flatMap((item) => {
    const previous = oldComponents.get(item.ingredientId);
    return previous && previous.versionId !== item.versionId ? [{ before: previous, after: item }] : [];
  });
  const formulationChanged = before.formulationText !== after.formulationText;
  const supplierComparison = !before.supplier || !after.supplier ? 'UNKNOWN'
    : before.supplier.name !== after.supplier.name || before.supplier.reference !== after.supplier.reference
      ? 'CHANGED' : 'UNCHANGED';
  const unresolved: string[] = [];
  for (const [label, snapshot] of [['Previous', before], ['Proposed', after]] as const) {
    if (snapshot.declarationCompleteness !== 'COMPLETE') {
      unresolved.push(`${label} declaration completeness: ${snapshot.declarationCompleteness}`);
    }
    if (snapshot.verificationStatus === 'UNKNOWN' || snapshot.verificationStatus === 'UNVERIFIED') {
      unresolved.push(`${label} specification: ${snapshot.verificationStatus}`);
    }
    for (const declaration of snapshot.declarations) {
      if (declaration.evidenceStatus === 'UNKNOWN' || declaration.evidenceStatus === 'UNVERIFIED') {
        unresolved.push(`${label} ${declaration.allergenName} ${declaration.declarationType}: ${declaration.evidenceStatus}`);
      }
    }
    if (snapshot.evidence.length === 0) {
      unresolved.push(`${label} specification has no source evidence`);
    }
    for (const evidence of snapshot.evidence) {
      if (evidence.evidenceStatus === 'UNKNOWN' || evidence.evidenceStatus === 'UNVERIFIED') {
        unresolved.push(`${label} evidence ${evidence.reference}: ${evidence.evidenceStatus}`);
      }
    }
  }
  if (supplierComparison === 'UNKNOWN') unresolved.push('Supplier information is incomplete');
  const requiresReview = unresolved.length > 0 || addedDeclarations.length > 0 || removedDeclarations.length > 0
    || changedDeclarationStatuses.length > 0 || addedComponents.length > 0 || removedComponents.length > 0
    || changedComponents.length > 0 || formulationChanged || supplierComparison === 'CHANGED';
  return {
    before, after, addedDeclarations, removedDeclarations, changedDeclarationStatuses,
    addedComponents, removedComponents, changedComponents, formulationChanged,
    supplierComparison, unresolved, requiresReview,
  };
}
