import type { SchemaOperation } from './002-domain-schema';

export const REGISTRY_SCHEMA: SchemaOperation[] = [
  {
    name: 'v027_create_registry_operations',
    ddl: `CREATE TABLE IF NOT EXISTS registry_operations (
      request_id CHAR(36) NOT NULL PRIMARY KEY,
      target_id CHAR(36) NOT NULL,
      operation_type VARCHAR(32) NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      payload_hash CHAR(64) NOT NULL,
      state VARCHAR(16) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_registry_operation_target (target_id)
    )`,
  },
  {
    name: 'v028_create_specification_context',
    ddl: `CREATE TABLE IF NOT EXISTS specification_context (
      ingredient_version_id CHAR(36) NOT NULL PRIMARY KEY,
      supplier_name VARCHAR(255) NOT NULL,
      supplier_reference VARCHAR(100) NOT NULL,
      declaration_completeness VARCHAR(16) NOT NULL
    )`,
  },
];
