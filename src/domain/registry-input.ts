import type { DeclarationCompleteness, DeclarationType, EvidenceStatus } from '../shared/specifications';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SupplierInput {
  requestId: string;
  name: string;
  reference: string;
}
export interface IngredientInput {
  requestId: string;
  supplierId: string;
  name: string;
  category: string;
  supplierReference: string;
}
export interface AllergenInput {
  requestId: string;
  code: string;
  name: string;
}
export interface VersionInput {
  requestId: string;
  ingredientId: string;
  versionNumber: number;
  effectiveDate: string;
  formulationText: string;
  verificationStatus: EvidenceStatus;
  declarationCompleteness: DeclarationCompleteness;
  supplierName: string;
  supplierReference: string;
  declarations: { allergenId: string; declarationType: DeclarationType; evidenceStatus: EvidenceStatus }[];
  components: { ingredientId: string; versionId: string }[];
  evidence: { reference: string; evidenceStatus: EvidenceStatus; sourceText: string }[];
}
export interface RecipeInput { requestId: string; name: string; ingredientVersionIds: string[] }
export interface ProductInput { requestId: string; name: string; sku: string; recipeIds: string[] }
export interface ProductLabelInput {
  requestId: string; productId: string; versionNumber: number; effectiveDate: string; labelText: string;
  declarations: { allergenId: string; declarationType: DeclarationType }[];
}
export interface FacilityInput { requestId: string; name: string; reference: string }
export interface ProductionLotInput {
  requestId: string; facilityId: string; productId: string; lotCode: string; producedOn: string;
  consumptions: { ingredientVersionId: string; supplierLotCode: string }[];
}
export interface ShipmentInput {
  requestId: string; reference: string; shippedOn: string; status: 'PLANNED' | 'SHIPPED' | 'DELIVERED';
  productionLotIds: string[];
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${field} must be an object.`);
  return value as Record<string, unknown>;
}
function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new Error(`${field} must be nonempty and at most ${max} characters.`);
  }
  return value.trim();
}
function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw new Error(`${field} must be a UUID.`);
  return value.toLowerCase();
}
function status(value: unknown): EvidenceStatus {
  if (value === 'CONFIRMED' || value === 'DECLARED' || value === 'UNKNOWN' || value === 'UNVERIFIED') return value;
  throw new Error('Invalid evidence status.');
}
function declarationType(value: unknown): DeclarationType {
  if (value === 'CONTAINS' || value === 'CROSS_CONTACT' || value === 'MAY_CONTAIN') return value;
  throw new Error('Invalid allergen declaration type.');
}
function completeness(value: unknown): DeclarationCompleteness {
  if (value === 'COMPLETE' || value === 'UNKNOWN' || value === 'UNVERIFIED') return value;
  throw new Error('Invalid declaration completeness.');
}
function array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value) || value.length > 50) throw new Error(`${field} must be an array with at most 50 entries.`);
  return value;
}
function nonemptyArray(value: unknown, field: string): unknown[] {
  const entries = array(value, field);
  if (entries.length === 0) throw new Error(`${field} must contain at least one entry.`);
  return entries;
}
function unique(values: string[], field: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${field} contains duplicates.`);
}
function date(value: unknown, field: string): string {
  const parsed = text(value, field, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)
      || Number.isNaN(Date.parse(`${parsed}T00:00:00Z`))
      || new Date(`${parsed}T00:00:00Z`).toISOString().slice(0, 10) !== parsed) {
    throw new Error(`${field} must be a valid YYYY-MM-DD date.`);
  }
  return parsed;
}
function positiveInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return value;
}

export function parseSupplier(value: unknown): SupplierInput {
  const input = object(value, 'supplier');
  return { requestId: uuid(input.requestId, 'requestId'), name: text(input.name, 'name', 255),
    reference: text(input.reference, 'reference', 100) };
}
export function parseIngredient(value: unknown): IngredientInput {
  const input = object(value, 'ingredient');
  return { requestId: uuid(input.requestId, 'requestId'), supplierId: uuid(input.supplierId, 'supplierId'),
    name: text(input.name, 'name', 255), category: text(input.category, 'category', 100),
    supplierReference: text(input.supplierReference, 'supplierReference', 100) };
}
export function parseAllergen(value: unknown): AllergenInput {
  const input = object(value, 'allergen');
  const code = text(input.code, 'code', 100);
  if (!/^[A-Z][A-Z0-9_]*$/.test(code)) throw new Error('Allergen code must use uppercase letters, digits, or underscores.');
  return { requestId: uuid(input.requestId, 'requestId'), code, name: text(input.name, 'name', 255) };
}
export function parseVersion(value: unknown): VersionInput {
  const input = object(value, 'version');
  const versionNumber = positiveInteger(input.versionNumber, 'versionNumber');
  const effectiveDate = date(input.effectiveDate, 'effectiveDate');
  const declarations = array(input.declarations, 'declarations').map((entry) => {
    const item = object(entry, 'declaration');
    return { allergenId: uuid(item.allergenId, 'allergenId'), declarationType: declarationType(item.declarationType),
      evidenceStatus: status(item.evidenceStatus) };
  });
  const components = array(input.components, 'components').map((entry) => {
    const item = object(entry, 'component');
    return { ingredientId: uuid(item.ingredientId, 'component ingredientId'), versionId: uuid(item.versionId, 'component versionId') };
  });
  const evidence = array(input.evidence, 'evidence').map((entry) => {
    const item = object(entry, 'evidence');
    return { reference: text(item.reference, 'evidence reference', 255), evidenceStatus: status(item.evidenceStatus),
      sourceText: text(item.sourceText, 'sourceText', 60000) };
  });
  if (evidence.reduce((sum, item) => sum + item.sourceText.length, 0) > 200000) {
    throw new Error('Total evidence text exceeds 200000 characters.');
  }
  unique(declarations.map((item) => `${item.allergenId}:${item.declarationType}`), 'declarations');
  unique(components.map((item) => item.ingredientId), 'components');
  unique(evidence.map((item) => item.reference), 'evidence');
  return {
    requestId: uuid(input.requestId, 'requestId'), ingredientId: uuid(input.ingredientId, 'ingredientId'),
    versionNumber, effectiveDate,
    formulationText: text(input.formulationText, 'formulationText', 60000),
    verificationStatus: status(input.verificationStatus), declarationCompleteness: completeness(input.declarationCompleteness),
    supplierName: text(input.supplierName, 'supplierName', 255),
    supplierReference: text(input.supplierReference, 'supplierReference', 100),
    declarations, components, evidence,
  };
}

export function parseRecipe(value: unknown): RecipeInput {
  const input = object(value, 'recipe');
  const ingredientVersionIds = nonemptyArray(input.ingredientVersionIds, 'ingredientVersionIds')
    .map((item) => uuid(item, 'ingredientVersionId'));
  unique(ingredientVersionIds, 'ingredientVersionIds');
  return { requestId: uuid(input.requestId, 'requestId'), name: text(input.name, 'name', 255), ingredientVersionIds };
}
export function parseProduct(value: unknown): ProductInput {
  const input = object(value, 'product');
  const recipeIds = nonemptyArray(input.recipeIds, 'recipeIds').map((item) => uuid(item, 'recipeId'));
  unique(recipeIds, 'recipeIds');
  return {
    requestId: uuid(input.requestId, 'requestId'), name: text(input.name, 'name', 255),
    sku: text(input.sku, 'sku', 100), recipeIds,
  };
}
export function parseProductLabel(value: unknown): ProductLabelInput {
  const input = object(value, 'product label');
  const declarations = array(input.declarations, 'declarations').map((entry) => {
    const item = object(entry, 'declaration');
    return { allergenId: uuid(item.allergenId, 'allergenId'), declarationType: declarationType(item.declarationType) };
  });
  unique(declarations.map((item) => `${item.allergenId}:${item.declarationType}`), 'declarations');
  return {
    requestId: uuid(input.requestId, 'requestId'), productId: uuid(input.productId, 'productId'),
    versionNumber: positiveInteger(input.versionNumber, 'versionNumber'),
    effectiveDate: date(input.effectiveDate, 'effectiveDate'),
    labelText: text(input.labelText, 'labelText', 60000),
    declarations,
  };
}
export function parseFacility(value: unknown): FacilityInput {
  const input = object(value, 'facility');
  return {
    requestId: uuid(input.requestId, 'requestId'), name: text(input.name, 'name', 255),
    reference: text(input.reference, 'reference', 100),
  };
}
export function parseProductionLot(value: unknown): ProductionLotInput {
  const input = object(value, 'production lot');
  const consumptions = nonemptyArray(input.consumptions, 'consumptions').map((entry) => {
    const item = object(entry, 'consumption');
    return {
      ingredientVersionId: uuid(item.ingredientVersionId, 'ingredientVersionId'),
      supplierLotCode: text(item.supplierLotCode, 'supplierLotCode', 100),
    };
  });
  unique(consumptions.map((item) => `${item.ingredientVersionId}:${item.supplierLotCode}`), 'consumptions');
  return {
    requestId: uuid(input.requestId, 'requestId'), facilityId: uuid(input.facilityId, 'facilityId'),
    productId: uuid(input.productId, 'productId'), lotCode: text(input.lotCode, 'lotCode', 100),
    producedOn: date(input.producedOn, 'producedOn'), consumptions,
  };
}
export function parseShipment(value: unknown): ShipmentInput {
  const input = object(value, 'shipment');
  if (input.status !== 'PLANNED' && input.status !== 'SHIPPED' && input.status !== 'DELIVERED') {
    throw new Error('Shipment status must be PLANNED, SHIPPED, or DELIVERED.');
  }
  const productionLotIds = nonemptyArray(input.productionLotIds, 'productionLotIds')
    .map((item) => uuid(item, 'productionLotId'));
  unique(productionLotIds, 'productionLotIds');
  return {
    requestId: uuid(input.requestId, 'requestId'), reference: text(input.reference, 'reference', 100),
    shippedOn: date(input.shippedOn, 'shippedOn'), status: input.status, productionLotIds,
  };
}
