import { sql } from '@forge/sql';

import type {
  DeclarationCompleteness, DeclarationType, EvidenceStatus, SpecificationSnapshot,
} from '../../shared/specifications';
import { validateUuid } from './registry';

interface VersionRow {
  id: string;
  ingredient_id: string;
  version_number: number;
  effective_date: string;
  formulation_text: string;
  verification_status: string;
  supplier_name: string | null;
  supplier_reference: string | null;
  declaration_completeness: string | null;
}
interface DeclarationRow {
  allergen_id: string;
  allergen_name: string | null;
  declaration_type: string;
  evidence_status: string;
}
interface ComponentRow {
  component_ingredient_id: string;
  ingredient_name: string | null;
  component_version_id: string;
  version_number: number | null;
  version_ingredient_id: string | null;
}
interface EvidenceRow {
  reference: string;
  evidence_status: string;
  source_text: string;
}

function evidenceStatus(value: string): EvidenceStatus {
  if (value === 'CONFIRMED' || value === 'DECLARED' || value === 'UNKNOWN' || value === 'UNVERIFIED') return value;
  throw new Error(`Unsupported evidence status: ${value}`);
}

function declarationType(value: string): DeclarationType {
  if (value === 'CONTAINS' || value === 'CROSS_CONTACT' || value === 'MAY_CONTAIN') return value;
  throw new Error(`Unsupported declaration type: ${value}`);
}

function declarationCompleteness(value: string | null): DeclarationCompleteness {
  if (value === null) return 'UNKNOWN';
  if (value === 'COMPLETE' || value === 'UNKNOWN' || value === 'UNVERIFIED') return value;
  throw new Error(`Unsupported declaration completeness: ${value}`);
}

export async function getSpecification(versionId: string): Promise<SpecificationSnapshot> {
  validateUuid(versionId, 'versionId');
  const result = await sql.prepare<VersionRow>(
    `SELECT v.id, v.ingredient_id, v.version_number, v.effective_date, v.formulation_text,
     v.verification_status, c.supplier_name, c.supplier_reference, c.declaration_completeness
     FROM ingredient_versions v LEFT JOIN specification_context c ON c.ingredient_version_id = v.id
     WHERE v.id = ? AND NOT EXISTS
       (SELECT 1 FROM registry_operations o WHERE o.target_id = v.id AND o.state <> 'COMPLETE')`,
  ).bindParams(versionId).execute();
  const version = result.rows[0];
  if (!version) throw new Error('Specification version not found or not yet published.');

  const [declarations, components, evidence] = await Promise.all([
    sql.prepare<DeclarationRow>(
      `SELECT d.allergen_id, a.name AS allergen_name, d.declaration_type, d.evidence_status
       FROM version_allergens d LEFT JOIN allergens a ON a.id = d.allergen_id
       WHERE d.ingredient_version_id = ? ORDER BY d.allergen_id, d.declaration_type LIMIT 501`,
    ).bindParams(versionId).execute(),
    sql.prepare<ComponentRow>(
      `SELECT c.component_ingredient_id, i.name AS ingredient_name, c.component_version_id,
       v.version_number, v.ingredient_id AS version_ingredient_id FROM ingredient_components c
       LEFT JOIN ingredients i ON i.id = c.component_ingredient_id
       LEFT JOIN ingredient_versions v ON v.id = c.component_version_id
       WHERE c.parent_version_id = ? ORDER BY c.component_ingredient_id LIMIT 501`,
    ).bindParams(versionId).execute(),
    sql.prepare<EvidenceRow>(
      `SELECT reference, evidence_status, source_text FROM evidence_documents
       WHERE ingredient_version_id = ? AND assessment_id IS NULL ORDER BY reference, id LIMIT 501`,
    ).bindParams(versionId).execute(),
  ]);
  if ([declarations.rows, components.rows, evidence.rows].some((rows) => rows.length > 500)) {
    throw new Error('Specification exceeds the supported detail limit.');
  }
  return {
    id: version.id,
    ingredientId: version.ingredient_id,
    versionNumber: version.version_number,
    effectiveDate: version.effective_date,
    formulationText: version.formulation_text,
    verificationStatus: evidenceStatus(version.verification_status),
    declarationCompleteness: declarationCompleteness(version.declaration_completeness),
    supplier: version.supplier_name !== null && version.supplier_reference !== null
      ? { name: version.supplier_name, reference: version.supplier_reference } : null,
    declarations: declarations.rows.map((row) => {
      if (row.allergen_name === null) throw new Error('Specification references a missing allergen.');
      return {
        allergenId: row.allergen_id,
        allergenName: row.allergen_name,
        declarationType: declarationType(row.declaration_type),
        evidenceStatus: evidenceStatus(row.evidence_status),
      };
    }),
    components: components.rows.map((row) => {
      if (row.ingredient_name === null || row.version_number === null
          || row.version_ingredient_id !== row.component_ingredient_id) {
        throw new Error('Specification references an invalid component.');
      }
      return {
        ingredientId: row.component_ingredient_id,
        ingredientName: row.ingredient_name,
        versionId: row.component_version_id,
        versionNumber: row.version_number,
      };
    }),
    evidence: evidence.rows.map((row) => ({
      reference: row.reference,
      evidenceStatus: evidenceStatus(row.evidence_status),
      sourceText: row.source_text,
    })),
  };
}
