import { sql } from '@forge/sql';

import { nameKey, resolveEntityLabels } from './names';

interface CountRow { count: number }

export interface DashboardData {
  totalIngredients: number;
  activeSuppliers: number;
  openChanges: number;
  affectedProducts: number;
  affectedLots: number;
  pendingReviews: number;
  highSeverityFindings: number;
}

export interface ProductLabelRow {
  productId: string;
  productName: string;
  sku: string;
  labelId: string;
  labelVersion: number | null;
  effectiveDate: string | null;
  labelText: string;
  declarations: string[];
}

export interface ProductionRow {
  lotId: string;
  lotCode: string;
  producedOn: string;
  status: string;
  productName: string;
  consumedVersions: number;
  shipmentIds: string[];
  shipmentReferences: string[];
}

export interface AuditRow {
  id: string;
  assessmentId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  details: string;
  createdAt: string;
}

async function count(query: string): Promise<number> {
  const result = await sql.prepare<CountRow>(query).execute();
  return Number(result.rows[0]?.count ?? 0);
}

export async function getDashboard(): Promise<DashboardData> {
  const [
    totalIngredients,
    activeSuppliers,
    openChanges,
    pendingReviews,
    highSeverityFindings,
  ] = await Promise.all([
    count('SELECT COUNT(*) AS count FROM ingredients'),
    count("SELECT COUNT(*) AS count FROM suppliers WHERE status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = suppliers.id AND o.state <> 'COMPLETE')"),
    count("SELECT COUNT(*) AS count FROM change_events WHERE status <> 'COMPLETE'"),
    count("SELECT COUNT(*) AS count FROM quality_tasks WHERE status <> 'COMPLETE' AND (NOT EXISTS (SELECT 1 FROM quality_issue_creation_claims c WHERE c.quality_task_id = quality_tasks.id AND c.state = 'REMOVED') OR EXISTS (SELECT 1 FROM approvals a WHERE a.quality_task_id = quality_tasks.id))"),
    count("SELECT COUNT(*) AS count FROM impact_findings WHERE severity IN ('HIGH','CRITICAL')"),
  ]);
  const productCount = await count(
    "SELECT COUNT(DISTINCT entity_id) AS count FROM impact_findings WHERE entity_type = 'PRODUCT'",
  );
  const lotCount = await count(
    "SELECT COUNT(DISTINCT entity_id) AS count FROM impact_findings WHERE entity_type = 'PRODUCTION_LOT'",
  );
  return {
    totalIngredients, activeSuppliers, openChanges,
    affectedProducts: productCount,
    affectedLots: lotCount,
    pendingReviews, highSeverityFindings,
  };
}

interface ProductRow {
  product_id: string;
  product_name: string;
  sku: string;
  label_id: string | null;
  label_version: number | null;
  effective_date: string | null;
  label_text: string | null;
  declaration_type: string | null;
  allergen_name: string | null;
}

export async function listProductsAndLabels(): Promise<ProductLabelRow[]> {
  const result = await sql.prepare<ProductRow>(
    `SELECT p.id AS product_id, p.name AS product_name, p.sku,
     pl.id AS label_id, pl.version_number AS label_version, pl.effective_date, pl.label_text,
     la.declaration_type, a.name AS allergen_name
     FROM products p
    LEFT JOIN (
      SELECT pl.* FROM product_labels pl
      LEFT JOIN registry_operations o ON o.target_id = pl.id AND o.state <> 'COMPLETE'
      WHERE o.target_id IS NULL
    ) pl ON pl.product_id = p.id
    LEFT JOIN (
      SELECT la.* FROM label_allergens la
      LEFT JOIN registry_operations o ON o.target_id = la.id AND o.state <> 'COMPLETE'
      WHERE o.target_id IS NULL
    ) la ON la.product_label_id = pl.id
     LEFT JOIN allergens a ON a.id = la.allergen_id
     WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = p.id AND o.state <> 'COMPLETE')
     ORDER BY p.name, p.id, pl.version_number, pl.id, la.allergen_id LIMIT 501`,
  ).execute();
  if (result.rows.length > 500) throw new Error('Product and label registry exceeds the supported limit.');
  const map = new Map<string, ProductLabelRow>();
  for (const row of result.rows) {
    const key = `${row.product_id}:${row.label_id ?? ''}`;
    if (!map.has(key)) {
      map.set(key, {
        productId: row.product_id,
        productName: row.product_name,
        sku: row.sku,
        labelId: row.label_id ?? '',
        labelVersion: row.label_version,
        effectiveDate: row.effective_date,
        labelText: row.label_text ?? '',
        declarations: [],
      });
    }
    const record = map.get(key);
    if (record && row.declaration_type && row.allergen_name) {
      record.declarations.push(`${row.allergen_name}: ${row.declaration_type}`);
    }
  }
  return [...map.values()].sort((a, b) => a.productName.localeCompare(b.productName));
}

interface ProductionRowSql {
  lot_id: string;
  lot_code: string;
  produced_on: string;
  status: string;
  product_name: string;
  consumed_versions: number;
  shipment_id: string | null;
  shipment_reference: string | null;
}

export async function listProductionAndShipments(): Promise<ProductionRow[]> {
  const result = await sql.prepare<ProductionRowSql>(
    `SELECT pl.id AS lot_id, pl.lot_code, pl.produced_on, pl.status, p.name AS product_name,
     COUNT(DISTINCT lc.ingredient_version_id) AS consumed_versions,
     s.id AS shipment_id,
     s.reference AS shipment_reference
     FROM production_lots pl
     JOIN products p ON p.id = pl.product_id
     LEFT JOIN (
       SELECT lc.* FROM lot_consumptions lc
       LEFT JOIN registry_operations o ON o.target_id = lc.id AND o.state <> 'COMPLETE'
       WHERE o.target_id IS NULL
     ) lc ON lc.production_lot_id = pl.id
     LEFT JOIN (
       SELECT sl.* FROM shipment_lots sl
       LEFT JOIN registry_operations o ON o.target_id = sl.id AND o.state <> 'COMPLETE'
       WHERE o.target_id IS NULL
     ) sl ON sl.production_lot_id = pl.id
     LEFT JOIN (
       SELECT s.* FROM shipments s
       LEFT JOIN registry_operations o ON o.target_id = s.id AND o.state <> 'COMPLETE'
       WHERE o.target_id IS NULL
     ) s ON s.id = sl.shipment_id
     WHERE NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = pl.id AND o.state <> 'COMPLETE')
       AND NOT EXISTS (SELECT 1 FROM registry_operations o WHERE o.target_id = p.id AND o.state <> 'COMPLETE')
     GROUP BY pl.id, pl.lot_code, pl.produced_on, pl.status, p.name, s.id, s.reference
     ORDER BY pl.produced_on DESC, pl.lot_code LIMIT 501`,
  ).execute();
  if (result.rows.length > 500) throw new Error('Production and shipment registry exceeds the supported limit.');
  const map = new Map<string, ProductionRow>();
  for (const row of result.rows) {
    if (!map.has(row.lot_id)) {
      map.set(row.lot_id, {
        lotId: row.lot_id,
        lotCode: row.lot_code,
        producedOn: row.produced_on,
        status: row.status,
        productName: row.product_name,
        consumedVersions: Number(row.consumed_versions),
        shipmentIds: [],
        shipmentReferences: [],
      });
    }
    const record = map.get(row.lot_id);
    if (record && row.shipment_id && row.shipment_reference && !record.shipmentIds.includes(row.shipment_id)) {
      record.shipmentIds.push(row.shipment_id);
      record.shipmentReferences.push(row.shipment_reference);
    }
  }
  return [...map.values()].sort((a, b) => a.lotCode.localeCompare(b.lotCode));
}

interface AuditRowSql {
  id: string;
  assessment_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export async function listAudit(limit: number): Promise<AuditRow[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be 1 to 100');
  const result = await sql.prepare<AuditRowSql>(
    `SELECT id, assessment_id, action, entity_type, entity_id, details, created_at
     FROM audit_events ORDER BY created_at DESC, id LIMIT 100`,
  ).execute();
  const rows = result.rows.slice(0, limit);
  const labels = await resolveEntityLabels(rows.map((row) => ({ type: row.entity_type, id: row.entity_id })));
  return rows.map((row) => ({
    id: row.id,
    assessmentId: row.assessment_id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityLabel: labels.get(nameKey(row.entity_type, row.entity_id)) ?? row.entity_id,
    details: row.details,
    createdAt: row.created_at,
  }));
}
