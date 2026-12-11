import { createHash } from 'node:crypto';
import { sql } from '@forge/sql';

import type {
  AllergenInput, FacilityInput, IngredientInput, ProductInput, ProductLabelInput,
  ProductionLotInput, RecipeInput, ShipmentInput, SupplierInput, VersionInput,
} from '../../domain/registry-input';
import { assertAcyclicComponents } from '../../domain/component-validation';

type Value = string | number | null;
type Values = Record<string, Value>;
interface OperationRow { actor_account_id: string; operation_type: string; payload_hash: string; state: string }

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function childId(requestId: string, kind: string, index: number): string {
  const digest = createHash('sha256').update(`${requestId}:${kind}:${index}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

async function insertVerified(table: string, values: Values, primaryKey: string): Promise<void> {
  const entries = Object.entries(values);
  if (!/^[a-z_]+$/.test(table) || !/^[a-z_]+$/.test(primaryKey)
      || entries.some(([column]) => !/^[a-z_]+$/.test(column))) {
    throw new Error('Invalid registry SQL identifier.');
  }
  await sql.prepare(
    `INSERT INTO ${table} (${entries.map(([key]) => key).join(', ')})
     VALUES (${entries.map(() => '?').join(', ')}) ON DUPLICATE KEY UPDATE ${primaryKey} = ${primaryKey}`,
  ).bindParams(...entries.map(([, value]) => value)).execute();
  const predicates = entries.map(([key, value]) => value === null ? `${key} IS NULL` : `${key} = ?`);
  const parameters = entries.flatMap(([, value]) => value === null ? [] : [value]);
  const matches = await sql.prepare<{ id: string }>(
    `SELECT ${primaryKey} AS id FROM ${table} WHERE ${predicates.join(' AND ')}`,
  ).bindParams(...parameters).execute();
  if (matches.rows.length !== 1) throw new Error(`Conflicting ${table} record; no existing data was overwritten.`);
}

async function begin(requestId: string, actor: string, kind: string, payload: unknown): Promise<boolean> {
  const payloadHash = hash(payload);
  await sql.prepare(
    `INSERT INTO registry_operations (request_id, target_id, operation_type, actor_account_id, payload_hash, state)
     SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
       SELECT 1 FROM (
         SELECT id FROM suppliers UNION ALL SELECT id FROM ingredients
         UNION ALL SELECT id FROM ingredient_versions UNION ALL SELECT id FROM allergens
         UNION ALL SELECT id FROM recipes UNION ALL SELECT id FROM recipe_ingredients
         UNION ALL SELECT id FROM products UNION ALL SELECT id FROM product_recipes
         UNION ALL SELECT id FROM product_labels UNION ALL SELECT id FROM label_allergens
         UNION ALL SELECT id FROM facilities UNION ALL SELECT id FROM production_lots
         UNION ALL SELECT id FROM lot_consumptions UNION ALL SELECT id FROM shipments
         UNION ALL SELECT id FROM shipment_lots UNION ALL SELECT id FROM evidence_documents
       ) existing_ids WHERE existing_ids.id = ?
     ) ON DUPLICATE KEY UPDATE request_id = request_id`,
  ).bindParams(requestId, requestId, kind, actor, payloadHash, 'PENDING', requestId).execute();
  const result = await sql.prepare<OperationRow>(
    'SELECT actor_account_id, operation_type, payload_hash, state FROM registry_operations WHERE request_id = ?',
  ).bindParams(requestId).execute();
  const operation = result.rows[0];
  if (!operation || operation.actor_account_id !== actor || operation.operation_type !== kind || operation.payload_hash !== payloadHash) {
    throw new Error('Idempotency key already belongs to a different request.');
  }
  if (operation.state !== 'PENDING' && operation.state !== 'COMPLETE') throw new Error('Invalid registry operation state.');
  return operation.state === 'COMPLETE';
}

async function finish(requestId: string, actor: string, kind: string): Promise<void> {
  await insertVerified('audit_events', {
    id: requestId, assessment_id: null, actor_account_id: actor, action: kind,
    entity_type: kind, entity_id: requestId, details: `Registry operation ${requestId}`,
  }, 'id');
  await sql.prepare(
    `UPDATE registry_operations SET state = ? WHERE request_id = ? AND actor_account_id = ? AND state = ?`,
  ).bindParams('COMPLETE', requestId, actor, 'PENDING').execute();
  const operation = await sql.prepare<{ state: string }>(
    'SELECT state FROM registry_operations WHERE request_id = ?',
  ).bindParams(requestId).execute();
  if (operation.rows[0]?.state !== 'COMPLETE') throw new Error('Registry operation could not be completed.');
}

async function requireExisting(query: string, id: string, message: string): Promise<void> {
  const result = await sql.prepare<{ id: string }>(query).bindParams(id).execute();
  if (result.rows.length !== 1) throw new Error(message);
}

export async function createSupplier(input: SupplierInput, actor: string): Promise<{ id: string }> {
  if (await begin(input.requestId, actor, 'CREATE_SUPPLIER', input)) return { id: input.requestId };
  await insertVerified('suppliers', {
    id: input.requestId, name: input.name, reference: input.reference, status: 'ACTIVE',
  }, 'id');
  await finish(input.requestId, actor, 'CREATE_SUPPLIER');
  return { id: input.requestId };
}

export async function createAllergen(input: AllergenInput, actor: string): Promise<{ id: string }> {
  if (await begin(input.requestId, actor, 'CREATE_ALLERGEN', input)) return { id: input.requestId };
  await insertVerified('allergens', { id: input.requestId, code: input.code, name: input.name }, 'id');
  await finish(input.requestId, actor, 'CREATE_ALLERGEN');
  return { id: input.requestId };
}

export async function createIngredient(input: IngredientInput, actor: string): Promise<{ id: string }> {
  await requireExisting(
    `SELECT s.id FROM suppliers s WHERE s.id = ? AND NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = s.id AND o.state <> 'COMPLETE')`,
    input.supplierId, 'Supplier does not exist or is not published.',
  );
  if (await begin(input.requestId, actor, 'CREATE_INGREDIENT', input)) return { id: input.requestId };
  await insertVerified('ingredients', {
    id: input.requestId, supplier_id: input.supplierId, name: input.name, category: input.category,
    supplier_reference: input.supplierReference,
  }, 'id');
  await finish(input.requestId, actor, 'CREATE_INGREDIENT');
  return { id: input.requestId };
}

interface GraphRow { ingredient_id: string; component_ingredient_id: string | null; component_version_id: string | null }

async function validateComponents(input: VersionInput): Promise<void> {
  await assertAcyclicComponents(input.ingredientId, input.components, async (versionId) => {
    const result = await sql.prepare<GraphRow>(
      `SELECT v.ingredient_id, c.component_ingredient_id, c.component_version_id
       FROM ingredient_versions v LEFT JOIN ingredient_components c ON c.parent_version_id = v.id
       WHERE v.id = ? AND NOT EXISTS
         (SELECT 1 FROM registry_operations o WHERE o.target_id = v.id AND o.state <> 'COMPLETE') LIMIT 501`,
    ).bindParams(versionId).execute();
    if (result.rows.length === 0) {
      throw new Error('Component version does not belong to the specified ingredient or is not published.');
    }
    if (result.rows.length > 500) throw new Error('Component traversal exceeds the supported limit.');
    const components: { ingredientId: string; versionId: string }[] = [];
    for (const row of result.rows) {
      if (row.component_ingredient_id === null && row.component_version_id === null) continue;
      if (!row.component_ingredient_id || !row.component_version_id) throw new Error('Invalid nested component.');
      components.push({ ingredientId: row.component_ingredient_id, versionId: row.component_version_id });
    }
    return { ingredientId: result.rows[0].ingredient_id, components };
  });
}

export async function createVersion(input: VersionInput, actor: string): Promise<{ id: string }> {
  await requireExisting(
    `SELECT i.id FROM ingredients i WHERE i.id = ? AND NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = i.id AND o.state <> 'COMPLETE')`,
    input.ingredientId, 'Ingredient does not exist or is not published.',
  );
  for (const item of input.declarations) {
    await requireExisting(
      `SELECT a.id FROM allergens a WHERE a.id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = a.id AND o.state <> 'COMPLETE')`,
      item.allergenId, 'Allergen does not exist or is not published.',
    );
  }
  await validateComponents(input);
  if (await begin(input.requestId, actor, 'CREATE_VERSION', input)) return { id: input.requestId };
  await insertVerified('ingredient_versions', {
    id: input.requestId, ingredient_id: input.ingredientId, version_number: input.versionNumber,
    effective_date: input.effectiveDate, formulation_text: input.formulationText, verification_status: input.verificationStatus,
  }, 'id');
  await insertVerified('specification_context', {
    ingredient_version_id: input.requestId, supplier_name: input.supplierName,
    supplier_reference: input.supplierReference, declaration_completeness: input.declarationCompleteness,
  }, 'ingredient_version_id');
  for (const [index, item] of input.declarations.entries()) {
    await insertVerified('version_allergens', {
      id: childId(input.requestId, 'declaration', index), ingredient_version_id: input.requestId,
      allergen_id: item.allergenId, declaration_type: item.declarationType, evidence_status: item.evidenceStatus,
    }, 'id');
  }
  for (const [index, item] of input.components.entries()) {
    await insertVerified('ingredient_components', {
      id: childId(input.requestId, 'component', index), parent_version_id: input.requestId,
      component_ingredient_id: item.ingredientId, component_version_id: item.versionId,
    }, 'id');
  }
  for (const [index, item] of input.evidence.entries()) {
    await insertVerified('evidence_documents', {
      id: childId(input.requestId, 'evidence', index), ingredient_version_id: input.requestId,
      assessment_id: null, reference: item.reference, evidence_status: item.evidenceStatus, source_text: item.sourceText,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_VERSION');
  return { id: input.requestId };
}

export async function createRecipe(input: RecipeInput, actor: string): Promise<{ id: string }> {
  for (const versionId of input.ingredientVersionIds) {
    await requireExisting(
      `SELECT id FROM ingredient_versions WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = ingredient_versions.id AND o.state <> 'COMPLETE')`,
      versionId, 'Ingredient version does not exist or is not published.',
    );
  }
  if (await begin(input.requestId, actor, 'CREATE_RECIPE', input)) return { id: input.requestId };
  await insertVerified('recipes', { id: input.requestId, name: input.name, status: 'ACTIVE' }, 'id');
  for (const [index, versionId] of input.ingredientVersionIds.entries()) {
    await insertVerified('recipe_ingredients', {
      id: childId(input.requestId, 'recipe-ingredient', index),
      recipe_id: input.requestId, ingredient_version_id: versionId,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_RECIPE');
  return { id: input.requestId };
}

export async function createProduct(input: ProductInput, actor: string): Promise<{ id: string }> {
  for (const recipeId of input.recipeIds) {
    await requireExisting(
      `SELECT id FROM recipes WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = recipes.id AND o.state <> 'COMPLETE')`,
      recipeId, 'Recipe does not exist or is not published.',
    );
  }
  if (await begin(input.requestId, actor, 'CREATE_PRODUCT', input)) return { id: input.requestId };
  await insertVerified('products', {
    id: input.requestId, name: input.name, sku: input.sku, status: 'ACTIVE',
  }, 'id');
  for (const [index, recipeId] of input.recipeIds.entries()) {
    await insertVerified('product_recipes', {
      id: childId(input.requestId, 'product-recipe', index),
      product_id: input.requestId, recipe_id: recipeId,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_PRODUCT');
  return { id: input.requestId };
}

export async function createProductLabel(input: ProductLabelInput, actor: string): Promise<{ id: string }> {
  await requireExisting(
    `SELECT id FROM products WHERE id = ? AND NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = products.id AND o.state <> 'COMPLETE')`,
    input.productId, 'Product does not exist or is not published.',
  );
  for (const declaration of input.declarations) {
    await requireExisting(
      `SELECT id FROM allergens WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = allergens.id AND o.state <> 'COMPLETE')`,
      declaration.allergenId, 'Allergen does not exist or is not published.',
    );
  }
  if (await begin(input.requestId, actor, 'CREATE_PRODUCT_LABEL', input)) return { id: input.requestId };
  await insertVerified('product_labels', {
    id: input.requestId, product_id: input.productId, version_number: input.versionNumber,
    effective_date: input.effectiveDate, label_text: input.labelText,
  }, 'id');
  for (const [index, declaration] of input.declarations.entries()) {
    await insertVerified('label_allergens', {
      id: childId(input.requestId, 'label-declaration', index),
      product_label_id: input.requestId, allergen_id: declaration.allergenId,
      declaration_type: declaration.declarationType,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_PRODUCT_LABEL');
  return { id: input.requestId };
}

export async function createFacility(input: FacilityInput, actor: string): Promise<{ id: string }> {
  if (await begin(input.requestId, actor, 'CREATE_FACILITY', input)) return { id: input.requestId };
  await insertVerified('facilities', {
    id: input.requestId, name: input.name, reference: input.reference,
  }, 'id');
  await finish(input.requestId, actor, 'CREATE_FACILITY');
  return { id: input.requestId };
}

export async function createProductionLot(input: ProductionLotInput, actor: string): Promise<{ id: string }> {
  await requireExisting(
    `SELECT id FROM facilities WHERE id = ? AND NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = facilities.id AND o.state <> 'COMPLETE')`,
    input.facilityId, 'Facility does not exist or is not published.',
  );
  await requireExisting(
    `SELECT id FROM products WHERE id = ? AND NOT EXISTS
     (SELECT 1 FROM registry_operations o WHERE o.target_id = products.id AND o.state <> 'COMPLETE')`,
    input.productId, 'Product does not exist or is not published.',
  );
  for (const consumption of input.consumptions) {
    await requireExisting(
      `SELECT id FROM ingredient_versions WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = ingredient_versions.id AND o.state <> 'COMPLETE')`,
      consumption.ingredientVersionId, 'Consumed ingredient version does not exist or is not published.',
    );
  }
  if (await begin(input.requestId, actor, 'CREATE_PRODUCTION_LOT', input)) return { id: input.requestId };
  await insertVerified('production_lots', {
    id: input.requestId, facility_id: input.facilityId, product_id: input.productId,
    lot_code: input.lotCode, produced_on: input.producedOn, status: 'RECORDED',
  }, 'id');
  for (const [index, consumption] of input.consumptions.entries()) {
    await insertVerified('lot_consumptions', {
      id: childId(input.requestId, 'lot-consumption', index),
      production_lot_id: input.requestId,
      ingredient_version_id: consumption.ingredientVersionId,
      supplier_lot_code: consumption.supplierLotCode,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_PRODUCTION_LOT');
  return { id: input.requestId };
}

export async function createShipment(input: ShipmentInput, actor: string): Promise<{ id: string }> {
  for (const productionLotId of input.productionLotIds) {
    await requireExisting(
      `SELECT id FROM production_lots WHERE id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = production_lots.id AND o.state <> 'COMPLETE')`,
      productionLotId, 'Production lot does not exist or is not published.',
    );
  }
  if (await begin(input.requestId, actor, 'CREATE_SHIPMENT', input)) return { id: input.requestId };
  await insertVerified('shipments', {
    id: input.requestId, reference: input.reference, shipped_on: input.shippedOn, status: input.status,
  }, 'id');
  for (const [index, productionLotId] of input.productionLotIds.entries()) {
    await insertVerified('shipment_lots', {
      id: childId(input.requestId, 'shipment-lot', index),
      shipment_id: input.requestId, production_lot_id: productionLotId,
    }, 'id');
  }
  await finish(input.requestId, actor, 'CREATE_SHIPMENT');
  return { id: input.requestId };
}
