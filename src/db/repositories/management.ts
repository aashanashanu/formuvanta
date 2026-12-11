import { sql } from '@forge/sql';

interface Row { id: string }

function isRowArray<T extends Row>(value: unknown): value is T[] {
  return Array.isArray(value) && value.every((item: unknown) =>
    typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string');
}

export interface ManagementCatalog {
  recipes: { id: string; name: string }[];
  products: { id: string; name: string; sku: string }[];
  facilities: { id: string; name: string; reference: string }[];
  lots: { id: string; lotCode: string; productName: string }[];
  versions: { id: string; ingredientName: string; versionNumber: number }[];
  allergens: { id: string; name: string }[];
}

async function bounded<T extends Row>(query: string): Promise<T[]> {
  const result = await sql.prepare<T>(query).execute();
  if (!isRowArray<T>(result.rows)) throw new Error('Management registry query returned an invalid row set.');
  if (result.rows.length > 500) throw new Error('Management registry exceeds the supported limit.');
  return result.rows;
}

export async function getManagementCatalog(): Promise<ManagementCatalog> {
  const [
    recipes, products, facilities, lots, versions, allergens,
  ] = await Promise.all([
    bounded<{ id: string; name: string }>(
      `SELECT r.id, r.name FROM recipes r
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = r.id AND o.state <> 'COMPLETE')
       ORDER BY r.name, r.id LIMIT 501`,
    ),
    bounded<{ id: string; name: string; sku: string }>(
      `SELECT p.id, p.name, p.sku FROM products p
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = p.id AND o.state <> 'COMPLETE')
       ORDER BY p.name, p.id LIMIT 501`,
    ),
    bounded<{ id: string; name: string; reference: string }>(
      `SELECT f.id, f.name, f.reference FROM facilities f
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = f.id AND o.state <> 'COMPLETE')
       ORDER BY f.name, f.id LIMIT 501`,
    ),
    bounded<{ id: string; lotCode: string; productName: string }>(
      `SELECT l.id, l.lot_code AS lotCode, p.name AS productName
       FROM production_lots l JOIN products p ON p.id = l.product_id
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = l.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = p.id AND o.state <> 'COMPLETE')
       ORDER BY l.produced_on DESC, l.lot_code LIMIT 501`,
    ),
    bounded<{ id: string; ingredientName: string; versionNumber: number }>(
      `SELECT v.id, i.name AS ingredientName, v.version_number AS versionNumber
       FROM ingredient_versions v JOIN ingredients i ON i.id = v.ingredient_id
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = v.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = i.id AND o.state <> 'COMPLETE')
       ORDER BY i.name, v.version_number DESC, v.id LIMIT 501`,
    ),
    bounded<{ id: string; name: string }>(
      `SELECT a.id, a.name FROM allergens a
       WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = a.id AND o.state <> 'COMPLETE')
       ORDER BY a.name, a.id LIMIT 501`,
    ),
  ]);
  return { recipes, products, facilities, lots, versions, allergens };
}
