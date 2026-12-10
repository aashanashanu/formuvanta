import { sql } from '@forge/sql';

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
  shipmentReferences: string[];
}

export interface AuditRow {
  id: string;
  assessmentId: string | null;
  action: string;
  entityType: string;
  entityId: string;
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
    count("SELECT COUNT(*) AS count FROM suppliers WHERE status = 'ACTIVE'"),
    count("SELECT COUNT(*) AS count FROM change_events WHERE status <> 'COMPLETE'"),
    count("SELECT COUNT(*) AS count FROM quality_tasks WHERE status <> 'COMPLETE'"),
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
  label_text: string | null;
  declaration_type: string | null;
  allergen_name: string | null;
}

export async function listProductsAndLabels(): Promise<ProductLabelRow[]> {
  const result = await sql.prepare<ProductRow>(
    `SELECT p.id AS product_id, p.name AS product_name, p.sku,
     pl.id AS label_id, pl.label_text,
     la.declaration_type, a.name AS allergen_name
     FROM products p
     LEFT JOIN product_labels pl ON pl.product_id = p.id
     LEFT JOIN label_allergens la ON la.product_label_id = pl.id
     LEFT JOIN allergens a ON a.id = la.allergen_id
     ORDER BY p.name, p.id, pl.version_number LIMIT 501`,
  ).execute();
  if (result.rows.length > 500) throw new Error('Product and label registry exceeds the supported limit.');
  const map = new Map<string, ProductLabelRow>();
  for (const row of result.rows) {
    if (!map.has(row.product_id)) {
      map.set(row.product_id, {
        productId: row.product_id,
        productName: row.product_name,
        sku: row.sku,
        labelId: row.label_id ?? '',
        labelText: row.label_text ?? '',
        declarations: [],
      });
    }
    const record = map.get(row.product_id);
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
  shipment_reference: string | null;
}

export async function listProductionAndShipments(): Promise<ProductionRow[]> {
  const result = await sql.prepare<ProductionRowSql>(
    `SELECT pl.id AS lot_id, pl.lot_code, pl.produced_on, pl.status, p.name AS product_name,
     COUNT(DISTINCT lc.ingredient_version_id) AS consumed_versions,
     s.reference AS shipment_reference
     FROM production_lots pl
     JOIN products p ON p.id = pl.product_id
     LEFT JOIN lot_consumptions lc ON lc.production_lot_id = pl.id
     LEFT JOIN shipment_lots sl ON sl.production_lot_id = pl.id
     LEFT JOIN shipments s ON s.id = sl.shipment_id
     GROUP BY pl.id, pl.lot_code, pl.produced_on, pl.status, p.name, s.reference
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
        shipmentReferences: [],
      });
    }
    const record = map.get(row.lot_id);
    if (record && row.shipment_reference && !record.shipmentReferences.includes(row.shipment_reference)) {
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
  return result.rows.slice(0, limit).map((row) => ({
    id: row.id,
    assessmentId: row.assessment_id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details: row.details,
    createdAt: row.created_at,
  }));
}
