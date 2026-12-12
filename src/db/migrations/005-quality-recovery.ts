import type { SchemaOperation } from './002-domain-schema';

export const QUALITY_RECOVERY_SCHEMA: SchemaOperation[] = [
  {
    name: 'v033_create_quality_issue_creation_claims',
    ddl: `CREATE TABLE IF NOT EXISTS quality_issue_creation_claims (
      quality_task_id CHAR(36) NOT NULL PRIMARY KEY,
      jira_marker VARCHAR(100) NOT NULL,
      project_key VARCHAR(20) NOT NULL,
      actor_account_id VARCHAR(128) NOT NULL,
      jira_issue_id VARCHAR(32),
      jira_issue_key VARCHAR(100),
      state VARCHAR(16) NOT NULL,
      claim_token CHAR(36) NOT NULL,
      claim_expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_quality_issue_marker (jira_marker)
    )`,
  },
  {
    name: 'v034_add_quality_claim_issue_type',
    ddl: 'ALTER TABLE quality_issue_creation_claims ADD COLUMN issue_type_id VARCHAR(32)',
  },
  {
    name: 'v035_add_quality_claim_removal_safety',
    ddl: 'ALTER TABLE quality_issue_creation_claims ADD COLUMN safe_to_remove TINYINT NOT NULL DEFAULT 0',
  },
];
