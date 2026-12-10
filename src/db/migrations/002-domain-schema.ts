export interface SchemaOperation {
  name: string;
  ddl: string;
}

// Each operation is one statement: Forge SQL does not accept multi-statement queries.
export const DOMAIN_SCHEMA: SchemaOperation[] = [
  {
    name: 'v002_create_suppliers',
    ddl: `CREATE TABLE IF NOT EXISTS suppliers (
      id CHAR(36) NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      reference VARCHAR(100) NOT NULL,
      status VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_suppliers_reference (reference)
    )`,
  },
  {
    name: 'v003_create_ingredients',
    ddl: `CREATE TABLE IF NOT EXISTS ingredients (
      id CHAR(36) NOT NULL PRIMARY KEY,
      supplier_id CHAR(36) NOT NULL,
      name VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL,
      supplier_reference VARCHAR(100) NOT NULL,
      UNIQUE KEY uq_ingredient_supplier_reference (supplier_id, supplier_reference),
      KEY idx_ingredients_supplier (supplier_id)
    )`,
  },
  {
    name: 'v004_create_ingredient_versions',
    ddl: `CREATE TABLE IF NOT EXISTS ingredient_versions (
      id CHAR(36) NOT NULL PRIMARY KEY,
      ingredient_id CHAR(36) NOT NULL,
      version_number INT NOT NULL,
      effective_date DATE NOT NULL,
      formulation_text TEXT NOT NULL,
      verification_status VARCHAR(32) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_ingredient_version (ingredient_id, version_number),
      KEY idx_versions_ingredient (ingredient_id)
    )`,
  },
  {
    name: 'v005_create_allergens',
    ddl: `CREATE TABLE IF NOT EXISTS allergens (
      id CHAR(36) NOT NULL PRIMARY KEY,
      code VARCHAR(100) NOT NULL,
      name VARCHAR(255) NOT NULL,
      UNIQUE KEY uq_allergens_code (code)
    )`,
  },
  {
    name: 'v006_create_version_allergens',
    ddl: `CREATE TABLE IF NOT EXISTS version_allergens (
      id CHAR(36) NOT NULL PRIMARY KEY,
      ingredient_version_id CHAR(36) NOT NULL,
      allergen_id CHAR(36) NOT NULL,
      declaration_type VARCHAR(32) NOT NULL,
      evidence_status VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_version_allergen (ingredient_version_id, allergen_id, declaration_type),
      KEY idx_version_allergens_allergen (allergen_id)
    )`,
  },
  {
    name: 'v007_create_ingredient_components',
    ddl: `CREATE TABLE IF NOT EXISTS ingredient_components (
      id CHAR(36) NOT NULL PRIMARY KEY,
      parent_version_id CHAR(36) NOT NULL,
      component_ingredient_id CHAR(36) NOT NULL,
      component_version_id CHAR(36) NOT NULL,
      UNIQUE KEY uq_ingredient_component (parent_version_id, component_ingredient_id),
      KEY idx_components_ingredient (component_ingredient_id),
      KEY idx_components_version (component_version_id)
    )`,
  },
  {
    name: 'v008_create_recipes',
    ddl: `CREATE TABLE IF NOT EXISTS recipes (
      id CHAR(36) NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      status VARCHAR(32) NOT NULL
    )`,
  },
  {
    name: 'v009_create_recipe_ingredients',
    ddl: `CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id CHAR(36) NOT NULL PRIMARY KEY,
      recipe_id CHAR(36) NOT NULL,
      ingredient_version_id CHAR(36) NOT NULL,
      UNIQUE KEY uq_recipe_ingredient (recipe_id, ingredient_version_id),
      KEY idx_recipe_ingredients_version (ingredient_version_id)
    )`,
  },
  {
    name: 'v010_create_products',
    ddl: `CREATE TABLE IF NOT EXISTS products (
      id CHAR(36) NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      sku VARCHAR(100) NOT NULL,
      status VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_products_sku (sku)
    )`,
  },
  {
    name: 'v011_create_product_recipes',
    ddl: `CREATE TABLE IF NOT EXISTS product_recipes (
      id CHAR(36) NOT NULL PRIMARY KEY,
      product_id CHAR(36) NOT NULL,
      recipe_id CHAR(36) NOT NULL,
      UNIQUE KEY uq_product_recipe (product_id, recipe_id),
      KEY idx_product_recipes_recipe (recipe_id)
    )`,
  },
  {
    name: 'v012_create_product_labels',
    ddl: `CREATE TABLE IF NOT EXISTS product_labels (
      id CHAR(36) NOT NULL PRIMARY KEY,
      product_id CHAR(36) NOT NULL,
      version_number INT NOT NULL,
      effective_date DATE NOT NULL,
      label_text TEXT NOT NULL,
      UNIQUE KEY uq_product_label_version (product_id, version_number)
    )`,
  },
  {
    name: 'v013_create_label_allergens',
    ddl: `CREATE TABLE IF NOT EXISTS label_allergens (
      id CHAR(36) NOT NULL PRIMARY KEY,
      product_label_id CHAR(36) NOT NULL,
      allergen_id CHAR(36) NOT NULL,
      declaration_type VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_label_allergen (product_label_id, allergen_id, declaration_type),
      KEY idx_label_allergens_allergen (allergen_id)
    )`,
  },
  {
    name: 'v014_create_facilities',
    ddl: `CREATE TABLE IF NOT EXISTS facilities (
      id CHAR(36) NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      reference VARCHAR(100) NOT NULL,
      UNIQUE KEY uq_facilities_reference (reference)
    )`,
  },
  {
    name: 'v015_create_production_lots',
    ddl: `CREATE TABLE IF NOT EXISTS production_lots (
      id CHAR(36) NOT NULL PRIMARY KEY,
      facility_id CHAR(36) NOT NULL,
      product_id CHAR(36) NOT NULL,
      lot_code VARCHAR(100) NOT NULL,
      produced_on DATE NOT NULL,
      status VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_production_lot_code (facility_id, lot_code),
      KEY idx_production_lots_product (product_id)
    )`,
  },
  {
    name: 'v016_create_lot_consumptions',
    ddl: `CREATE TABLE IF NOT EXISTS lot_consumptions (
      id CHAR(36) NOT NULL PRIMARY KEY,
      production_lot_id CHAR(36) NOT NULL,
      ingredient_version_id CHAR(36) NOT NULL,
      supplier_lot_code VARCHAR(100) NOT NULL,
      UNIQUE KEY uq_lot_consumption (production_lot_id, ingredient_version_id, supplier_lot_code),
      KEY idx_lot_consumptions_version (ingredient_version_id)
    )`,
  },
  {
    name: 'v017_create_shipments',
    ddl: `CREATE TABLE IF NOT EXISTS shipments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      reference VARCHAR(100) NOT NULL,
      shipped_on DATE NOT NULL,
      status VARCHAR(32) NOT NULL,
      UNIQUE KEY uq_shipments_reference (reference)
    )`,
  },
  {
    name: 'v018_create_shipment_lots',
    ddl: `CREATE TABLE IF NOT EXISTS shipment_lots (
      id CHAR(36) NOT NULL PRIMARY KEY,
      shipment_id CHAR(36) NOT NULL,
      production_lot_id CHAR(36) NOT NULL,
      UNIQUE KEY uq_shipment_lot (shipment_id, production_lot_id),
      KEY idx_shipment_lots_lot (production_lot_id)
    )`,
  },
  {
    name: 'v019_create_change_events',
    ddl: `CREATE TABLE IF NOT EXISTS change_events (
      id CHAR(36) NOT NULL PRIMARY KEY,
      ingredient_id CHAR(36) NOT NULL,
      previous_version_id CHAR(36) NOT NULL,
      proposed_version_id CHAR(36) NOT NULL,
      status VARCHAR(32) NOT NULL,
      idempotency_key VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_change_event_idempotency (idempotency_key),
      KEY idx_change_events_ingredient (ingredient_id)
    )`,
  },
  {
    name: 'v020_create_impact_assessments',
    ddl: `CREATE TABLE IF NOT EXISTS impact_assessments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      change_event_id CHAR(36) NOT NULL,
      status VARCHAR(32) NOT NULL,
      idempotency_key VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_assessment_idempotency (idempotency_key),
      KEY idx_assessments_change (change_event_id)
    )`,
  },
  {
    name: 'v021_create_impact_findings',
    ddl: `CREATE TABLE IF NOT EXISTS impact_findings (
      id CHAR(36) NOT NULL PRIMARY KEY,
      assessment_id CHAR(36) NOT NULL,
      entity_type VARCHAR(64) NOT NULL,
      entity_id CHAR(36) NOT NULL,
      severity VARCHAR(32) NOT NULL,
      evidence_status VARCHAR(32) NOT NULL,
      description TEXT NOT NULL,
      KEY idx_findings_assessment (assessment_id),
      KEY idx_findings_entity (entity_type, entity_id)
    )`,
  },
  {
    name: 'v022_create_evidence_documents',
    ddl: `CREATE TABLE IF NOT EXISTS evidence_documents (
      id CHAR(36) NOT NULL PRIMARY KEY,
      ingredient_version_id CHAR(36) NOT NULL,
      assessment_id CHAR(36),
      reference VARCHAR(255) NOT NULL,
      evidence_status VARCHAR(32) NOT NULL,
      source_text TEXT NOT NULL,
      KEY idx_evidence_version (ingredient_version_id),
      KEY idx_evidence_assessment (assessment_id)
    )`,
  },
  {
    name: 'v023_create_quality_tasks',
    ddl: `CREATE TABLE IF NOT EXISTS quality_tasks (
      id CHAR(36) NOT NULL PRIMARY KEY,
      finding_id CHAR(36) NOT NULL,
      status VARCHAR(32) NOT NULL,
      reviewer_account_id VARCHAR(128),
      idempotency_key VARCHAR(255) NOT NULL,
      UNIQUE KEY uq_quality_task_idempotency (idempotency_key),
      KEY idx_quality_tasks_finding (finding_id)
    )`,
  },
  {
    name: 'v024_create_approvals',
    ddl: `CREATE TABLE IF NOT EXISTS approvals (
      id CHAR(36) NOT NULL PRIMARY KEY,
      quality_task_id CHAR(36) NOT NULL,
      reviewer_account_id VARCHAR(128) NOT NULL,
      decision VARCHAR(32) NOT NULL,
      rationale TEXT NOT NULL,
      idempotency_key VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_approval_idempotency (idempotency_key),
      KEY idx_approvals_task (quality_task_id)
    )`,
  },
  {
    name: 'v025_create_jira_links',
    ddl: `CREATE TABLE IF NOT EXISTS jira_links (
      id CHAR(36) NOT NULL PRIMARY KEY,
      quality_task_id CHAR(36) NOT NULL,
      issue_key VARCHAR(100) NOT NULL,
      issue_status VARCHAR(100) NOT NULL,
      UNIQUE KEY uq_jira_link_task (quality_task_id),
      UNIQUE KEY uq_jira_link_issue (issue_key)
    )`,
  },
  {
    name: 'v026_create_audit_events',
    ddl: `CREATE TABLE IF NOT EXISTS audit_events (
      id CHAR(36) NOT NULL PRIMARY KEY,
      assessment_id CHAR(36),
      actor_account_id VARCHAR(128) NOT NULL,
      action VARCHAR(100) NOT NULL,
      entity_type VARCHAR(64) NOT NULL,
      entity_id CHAR(36) NOT NULL,
      details TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_audit_assessment (assessment_id),
      KEY idx_audit_entity (entity_type, entity_id)
    )`,
  },
];
