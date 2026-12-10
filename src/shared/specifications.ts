export type DeclarationType = 'CONTAINS' | 'CROSS_CONTACT' | 'MAY_CONTAIN';
export type EvidenceStatus = 'CONFIRMED' | 'DECLARED' | 'UNKNOWN' | 'UNVERIFIED';
export type DeclarationCompleteness = 'COMPLETE' | 'UNKNOWN' | 'UNVERIFIED';

export interface SpecificationDeclaration {
  allergenId: string;
  allergenName: string;
  declarationType: DeclarationType;
  evidenceStatus: EvidenceStatus;
}

export interface SpecificationComponent {
  ingredientId: string;
  ingredientName: string;
  versionId: string;
  versionNumber: number;
}

export interface SpecificationEvidence {
  reference: string;
  evidenceStatus: EvidenceStatus;
  sourceText: string;
}

export interface SpecificationSnapshot {
  id: string;
  ingredientId: string;
  versionNumber: number;
  effectiveDate: string;
  formulationText: string;
  verificationStatus: EvidenceStatus;
  declarationCompleteness: DeclarationCompleteness;
  supplier: { name: string; reference: string } | null;
  declarations: SpecificationDeclaration[];
  components: SpecificationComponent[];
  evidence: SpecificationEvidence[];
}

export interface SpecificationComparison {
  before: SpecificationSnapshot;
  after: SpecificationSnapshot;
  addedDeclarations: SpecificationDeclaration[];
  removedDeclarations: SpecificationDeclaration[];
  changedDeclarationStatuses: { before: SpecificationDeclaration; after: SpecificationDeclaration }[];
  addedComponents: SpecificationComponent[];
  removedComponents: SpecificationComponent[];
  changedComponents: { before: SpecificationComponent; after: SpecificationComponent }[];
  formulationChanged: boolean;
  supplierComparison: 'CHANGED' | 'UNCHANGED' | 'UNKNOWN';
  unresolved: string[];
  requiresReview: boolean;
}
