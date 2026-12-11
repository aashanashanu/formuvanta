import { sql } from '@forge/sql';

export interface EntityRef {
  type: string;
  id: string;
}

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const CHUNK_SIZE = 50;

// Fixed, parameterised queries; each returns id and a human-readable label.
const LABEL_QUERIES: Record<string, string> = {
  INGREDIENT: 'SELECT id, name AS label FROM ingredients WHERE id IN (%)',
  RECIPE: 'SELECT id, name AS label FROM recipes WHERE id IN (%)',
  PRODUCT: "SELECT id, CONCAT(name, ' (', sku, ')') AS label FROM products WHERE id IN (%)",
  LABEL: `SELECT pl.id, CONCAT(p.name, ' label v', pl.version_number) AS label
          FROM product_labels pl JOIN products p ON p.id = pl.product_id WHERE pl.id IN (%)`,
  PRODUCTION_LOT: `SELECT l.id, CONCAT(l.lot_code, ' (', p.name, ')') AS label
          FROM production_lots l JOIN products p ON p.id = l.product_id WHERE l.id IN (%)`,
  SHIPMENT: 'SELECT id, reference AS label FROM shipments WHERE id IN (%)',
  INGREDIENT_VERSION: `SELECT v.id, CONCAT(i.name, ' v', v.version_number) AS label
          FROM ingredient_versions v JOIN ingredients i ON i.id = v.ingredient_id WHERE v.id IN (%)`,
  IMPACT_ASSESSMENT: `SELECT a.id, CONCAT(i.name, ' v', pv.version_number, ' to v', nv.version_number) AS label
          FROM impact_assessments a
          JOIN change_events c ON c.id = a.change_event_id
          JOIN ingredients i ON i.id = c.ingredient_id
          JOIN ingredient_versions pv ON pv.id = c.previous_version_id
          JOIN ingredient_versions nv ON nv.id = c.proposed_version_id
          WHERE a.id IN (%)`,
};

export function nameKey(type: string, id: string): string {
  return `${type}:${id}`;
}

export async function resolveEntityLabels(refs: EntityRef[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const byType = new Map<string, Set<string>>();
  for (const ref of refs) {
    if (!LABEL_QUERIES[ref.type] || !/^[0-9a-f-]{36}$/i.test(ref.id)) continue;
    const ids = byType.get(ref.type) ?? new Set<string>();
    ids.add(ref.id);
    byType.set(ref.type, ids);
  }
  for (const [type, idSet] of byType) {
    const ids = [...idSet];
    for (let start = 0; start < ids.length; start += CHUNK_SIZE) {
      const chunk = ids.slice(start, start + CHUNK_SIZE);
      const query = LABEL_QUERIES[type].replace('%', chunk.map(() => '?').join(', '));
      const result = await sql.prepare<{ id: string; label: string }>(query).bindParams(...chunk).execute();
      for (const row of result.rows) labels.set(nameKey(type, row.id), row.label);
    }
  }
  return labels;
}

// Replaces any UUID that has a resolved label with that label; unknown IDs are left unchanged.
export function replaceIdsWithLabels(text: string, idToLabel: Map<string, string>): string {
  return text.replace(UUID_PATTERN, (match) => idToLabel.get(match.toLowerCase()) ?? match);
}

export function idLabelMap(labels: Map<string, string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [key, label] of labels) map.set(key.slice(key.indexOf(':') + 1).toLowerCase(), label);
  return map;
}
