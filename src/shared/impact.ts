import type { SpecificationComparison } from './specifications';

export type ImpactSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type FindingEntityType =
  | 'INGREDIENT' | 'RECIPE' | 'PRODUCT' | 'LABEL' | 'PRODUCTION_LOT' | 'SHIPMENT';

export interface ImpactFinding {
  id: string;
  entityType: FindingEntityType;
  entityId: string;
  severity: ImpactSeverity;
  evidenceStatus: 'CONFIRMED' | 'DECLARED' | 'UNKNOWN' | 'UNVERIFIED';
  description: string;
  evidenceReferences: string[];
}

export interface ImpactPath {
  rootIngredientId: string;
  ingredientIds: string[];
  recipeId: string | null;
  productId: string | null;
  labelId: string | null;
  productionLotId: string | null;
  shipmentId: string | null;
  indirect: boolean;
}

export interface ImpactAssessment {
  id: string;
  changeEventId: string;
  status: 'PROPOSED' | 'COMPLETE';
  comparison: SpecificationComparison;
  severity: ImpactSeverity;
  requiresReview: boolean;
  unresolved: string[];
  findings: ImpactFinding[];
  paths: ImpactPath[];
  impactedIngredientIds: string[];
  impactedRecipeIds: string[];
  impactedProductIds: string[];
  impactedLabelIds: string[];
  impactedLotIds: string[];
  impactedShipmentIds: string[];
}
