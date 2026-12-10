import { sql } from '@forge/sql';

export interface Supplier {
  id: string;
  name: string;
  reference: string;
  status: string;
}

export interface Ingredient {
  id: string;
  supplier_id: string;
  name: string;
  category: string;
  supplier_reference: string;
}

export interface IngredientVersion {
  id: string;
  ingredient_id: string;
  version_number: number;
  effective_date: string;
  formulation_text: string;
  verification_status: string;
}
export interface Allergen {
  id: string;
  code: string;
  name: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listAllergens(): Promise<Allergen[]> {
  const result = await sql.prepare<Allergen>(
    `SELECT a.id, a.code, a.name FROM allergens a WHERE NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = a.id AND o.state <> 'COMPLETE')
     ORDER BY a.name, a.id LIMIT 501`,
  ).execute();
  if (result.rows.length > 500) throw new Error('Allergen registry exceeds the supported limit.');
  return result.rows;
}

export async function listSuppliers(limit: number): Promise<Supplier[]> {
  validateLimit(limit);
  const result = await sql.prepare<Supplier>(
    `SELECT s.id, s.name, s.reference, s.status FROM suppliers s
     WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = s.id AND o.state <> 'COMPLETE')
     ORDER BY s.name, s.id LIMIT 100`,
  ).execute();
  return result.rows.slice(0, limit);
}

export async function listIngredients(supplierId: string, limit: number): Promise<Ingredient[]> {
  validateUuid(supplierId, 'supplierId');
  validateLimit(limit);
  const result = await sql.prepare<Ingredient>(
    `SELECT i.id, i.supplier_id, i.name, i.category, i.supplier_reference
     FROM ingredients i WHERE i.supplier_id = ?
     AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = i.id AND o.state <> 'COMPLETE')
     ORDER BY i.name, i.id LIMIT 100`,
  ).bindParams(supplierId).execute();
  return result.rows.slice(0, limit);
}

export async function listIngredientVersions(ingredientId: string, limit: number): Promise<IngredientVersion[]> {
  validateUuid(ingredientId, 'ingredientId');
  validateLimit(limit);
  const result = await sql.prepare<IngredientVersion>(
    `SELECT v.id, v.ingredient_id, v.version_number, v.effective_date, v.formulation_text, v.verification_status
     FROM ingredient_versions v WHERE v.ingredient_id = ?
     AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = v.id AND o.state <> 'COMPLETE')
     ORDER BY v.version_number, v.id LIMIT 100`,
  ).bindParams(ingredientId).execute();
  return result.rows.slice(0, limit);
}

export function validateUuid(value: string, field: string): void {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new Error(`${field} must be a UUID`);
  }
}

function validateLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('limit must be an integer between 1 and 100');
  }
}
