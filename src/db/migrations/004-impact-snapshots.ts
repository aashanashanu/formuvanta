import type { SchemaOperation } from './002-domain-schema';

export const IMPACT_SNAPSHOT_SCHEMA: SchemaOperation[] = [
  {
    name: 'v029_create_impact_assessment_unresolved',
    ddl: `CREATE TABLE IF NOT EXISTS impact_assessment_unresolved (
      id CHAR(36) NOT NULL PRIMARY KEY,
      assessment_id CHAR(36) NOT NULL,
      detail TEXT NOT NULL,
      detail_hash CHAR(64) NOT NULL,
      UNIQUE KEY uq_assessment_unresolved (assessment_id, detail_hash),
      KEY idx_unresolved_assessment (assessment_id)
    )`,
  },
  {
    name: 'v030_create_impact_paths',
    ddl: `CREATE TABLE IF NOT EXISTS impact_paths (
      id CHAR(36) NOT NULL PRIMARY KEY,
      assessment_id CHAR(36) NOT NULL,
      root_ingredient_id CHAR(36) NOT NULL,
      recipe_id CHAR(36),
      product_id CHAR(36),
      label_id CHAR(36),
      production_lot_id CHAR(36),
      shipment_id CHAR(36),
      indirect TINYINT NOT NULL,
      KEY idx_impact_paths_assessment (assessment_id),
      KEY idx_impact_paths_target (assessment_id, product_id, label_id, production_lot_id, shipment_id)
    )`,
  },
  {
    name: 'v031_create_impact_path_edges',
    ddl: `CREATE TABLE IF NOT EXISTS impact_path_edges (
      id CHAR(36) NOT NULL PRIMARY KEY,
      path_id CHAR(36) NOT NULL,
      sequence_number INT NOT NULL,
      source_type VARCHAR(32) NOT NULL,
      source_id CHAR(36) NOT NULL,
      relationship VARCHAR(64) NOT NULL,
      target_type VARCHAR(32) NOT NULL,
      target_id CHAR(36) NOT NULL,
      source_version_id CHAR(36),
      target_version_id CHAR(36),
      UNIQUE KEY uq_impact_path_edge_sequence (path_id, sequence_number),
      KEY idx_impact_path_edges_path (path_id)
    )`,
  },
  {
    name: 'v032_create_impact_finding_evidence',
    ddl: `CREATE TABLE IF NOT EXISTS impact_finding_evidence (
      id CHAR(36) NOT NULL PRIMARY KEY,
      assessment_id CHAR(36) NOT NULL,
      finding_id CHAR(36) NOT NULL,
      evidence_document_id CHAR(36),
      UNIQUE KEY uq_finding_evidence (finding_id, evidence_document_id),
      KEY idx_finding_evidence_assessment (assessment_id, finding_id)
    )`,
  },
];
