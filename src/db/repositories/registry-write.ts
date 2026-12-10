import { createHash } from 'node:crypto';
import { sql } from '@forge/sql';

import type { AllergenInput, IngredientInput, SupplierInput, VersionInput } from '../../domain/registry-input';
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
       SELECT id FROM suppliers WHERE id = ? UNION ALL
       SELECT id FROM ingredients WHERE id = ? UNION ALL
       SELECT id FROM ingredient_versions WHERE id = ? UNION ALL
       SELECT id FROM allergens WHERE id = ?
     ) ON DUPLICATE KEY UPDATE request_id = request_id`,
  ).bindParams(requestId, requestId, kind, actor, payloadHash, 'PENDING',
    requestId, requestId, requestId, requestId).execute();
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
