import { createHash } from 'node:crypto';
import api, { route } from '@forge/api';
import { sql } from '@forge/sql';

interface TaskRow {
  id: string;
  finding_id: string;
  status: string;
  reviewer_account_id: string | null;
  idempotency_key: string;
}
interface LinkRow {
  issue_key: string;
  issue_status: string;
}
interface SettingRow { setting_value: string }
interface FindingRow {
  id: string;
  assessment_id: string;
  entity_type: string;
  entity_id: string;
  severity: string;
  evidence_status: string;
  description: string;
}
interface AssessmentRow {
  id: string;
  change_event_id: string;
  status: string;
}
interface ChangeRow {
  previous_version_id: string;
  proposed_version_id: string;
  ingredient_id: string;
}

export interface QualityTaskView {
  id: string;
  findingId: string;
  status: string;
  reviewerAccountId: string | null;
  idempotencyKey: string;
  issueKey: string | null;
  issueStatus: string | null;
}

export interface ProjectSetting {
  projectKey: string | null;
}

function deterministicId(kind: string, key: string): string {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function validateConfirmation(confirm: unknown): void {
  if (confirm !== true) throw new Error('Explicit confirmation is required for this write.');
}

function validateKey(value: unknown, field: string, min = 1, max = 255): void {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new Error(`${field} must be between ${min} and ${max} characters.`);
  }
}

export async function getProjectSetting(): Promise<ProjectSetting> {
  const result = await sql.prepare<SettingRow>(
    'SELECT setting_value FROM app_settings WHERE setting_key = ?',
  ).bindParams('jira.projectKey').execute();
  return { projectKey: result.rows[0]?.setting_value ?? null };
}

export async function setProjectSetting(projectKey: string, confirm: boolean, actor: string): Promise<ProjectSetting> {
  validateConfirmation(confirm);
  validateKey(projectKey, 'projectKey', 1, 20);
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) {
    throw new Error('Jira project key must be uppercase letters and digits.');
  }
  await sql.prepare(
    `INSERT INTO app_settings (setting_key, setting_value)
     VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?`,
  ).bindParams('jira.projectKey', projectKey, projectKey).execute();
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, NULL, ?, ?, ?, ?, ?)`,
  ).bindParams(
    deterministicId('audit', `${actor}:jira-project:${projectKey}`),
    actor, 'CONFIGURE_JIRA_PROJECT', 'APP_SETTING', 'jira.projectKey',
    JSON.stringify({ projectKey }),
  ).execute();
  return { projectKey };
}

export async function listQualityTasks(): Promise<QualityTaskView[]> {
  const tasks = await sql.prepare<TaskRow>(
    `SELECT id, finding_id, status, reviewer_account_id, idempotency_key
     FROM quality_tasks ORDER BY idempotency_key, id LIMIT 501`,
  ).execute();
  if (tasks.rows.length > 500) throw new Error('Quality task registry exceeds the supported limit.');
  const views: QualityTaskView[] = [];
  for (const task of tasks.rows) {
    const links = await sql.prepare<LinkRow>(
      'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
    ).bindParams(task.id).execute();
    views.push({
      id: task.id,
      findingId: task.finding_id,
      status: task.status,
      reviewerAccountId: task.reviewer_account_id,
      idempotencyKey: task.idempotency_key,
      issueKey: links.rows[0]?.issue_key ?? null,
      issueStatus: links.rows[0]?.issue_status ?? null,
    });
  }
  return views;
}

function adfText(text: string): { type: 'doc'; version: 1; content: object[] } {
  return {
    type: 'doc',
    version: 1,
    content: [{
      type: 'paragraph',
      content: [{ type: 'text', text }],
    }],
  };
}

export async function createReviewTask(input: {
  findingId: string;
  idempotencyKey: string;
  reviewerAccountId: string;
  confirm: boolean;
}, actor: string): Promise<QualityTaskView> {
  validateConfirmation(input.confirm);
  validateKey(input.findingId, 'findingId', 36, 36);
  validateKey(input.idempotencyKey, 'idempotencyKey');
  validateKey(input.reviewerAccountId, 'reviewerAccountId', 1, 128);

  const finding = await sql.prepare<FindingRow>(
    'SELECT id, assessment_id, entity_type, entity_id, severity, evidence_status, description FROM impact_findings WHERE id = ?',
  ).bindParams(input.findingId).execute();
  if (finding.rows.length !== 1) throw new Error('Impact finding not found.');
  const findingRow = finding.rows[0];

  const setting = await getProjectSetting();
  if (!setting.projectKey) throw new Error('Configure a Jira project key before creating review issues.');

  const existingTask = await sql.prepare<TaskRow>(
    'SELECT id, finding_id, status, reviewer_account_id, idempotency_key FROM quality_tasks WHERE idempotency_key = ?',
  ).bindParams(input.idempotencyKey).execute();
  if (existingTask.rows.length === 1) {
    const task = existingTask.rows[0];
    if (task.finding_id !== input.findingId || task.reviewer_account_id !== input.reviewerAccountId) {
      throw new Error('Idempotency key already belongs to a different review request.');
    }
    const link = await sql.prepare<LinkRow>(
      'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
    ).bindParams(task.id).execute();
    if (link.rows.length === 1) {
      return {
        id: task.id, findingId: task.finding_id, status: task.status,
        reviewerAccountId: task.reviewer_account_id, idempotencyKey: task.idempotency_key,
        issueKey: link.rows[0].issue_key, issueStatus: link.rows[0].issue_status,
      };
    }
  }

  const taskId = deterministicId('quality-task', input.idempotencyKey);
  await sql.prepare(
    `INSERT INTO quality_tasks (id, finding_id, status, reviewer_account_id, idempotency_key)
     VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(taskId, input.findingId, 'OPEN', input.reviewerAccountId, input.idempotencyKey).execute();

  const taskCheck = await sql.prepare<TaskRow>(
    'SELECT id, finding_id, status, reviewer_account_id, idempotency_key FROM quality_tasks WHERE idempotency_key = ?',
  ).bindParams(input.idempotencyKey).execute();
  const task = taskCheck.rows[0];
  if (!task || task.finding_id !== input.findingId || task.reviewer_account_id !== input.reviewerAccountId) {
    throw new Error('Idempotency key conflict.');
  }

  const assessment = await sql.prepare<AssessmentRow>(
    'SELECT id, change_event_id, status FROM impact_assessments WHERE id = ?',
  ).bindParams(findingRow.assessment_id).execute();
  if (assessment.rows.length !== 1) throw new Error('Assessment not found for finding.');
  const change = await sql.prepare<ChangeRow>(
    'SELECT ingredient_id, previous_version_id, proposed_version_id FROM change_events WHERE id = ?',
  ).bindParams(assessment.rows[0].change_event_id).execute();
  if (change.rows.length !== 1) throw new Error('Change event not found for finding.');

  const evidence = await sql.prepare<{ reference: string }>(
    `SELECT reference FROM evidence_documents
     WHERE (assessment_id = ? OR ingredient_version_id = ?)
     ORDER BY reference LIMIT 501`,
  ).bindParams(findingRow.assessment_id, change.rows[0].proposed_version_id).execute();
  if (evidence.rows.length > 500) throw new Error('Evidence detail limit exceeded.');
  const references = [...new Set(evidence.rows.map((row) => row.reference))].sort().join(', ') || 'None recorded';
  const description = [
    `FormuVanta finding: ${findingRow.description}`,
    `Ingredient ID: ${change.rows[0].ingredient_id}`,
    `Change event ID: ${assessment.rows[0].change_event_id}`,
    `Assessment ID: ${findingRow.assessment_id}`,
    `Affected entity: ${findingRow.entity_type} / ${findingRow.entity_id}`,
    `Severity: ${findingRow.severity}; evidence: ${findingRow.evidence_status}`,
    `Evidence references: ${references}`,
    'Decision in this issue coordinates review only. FormuVanta does not certify food safety or release product.',
  ].join('\n');

  const existingLink = await sql.prepare<LinkRow>(
    'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
  ).bindParams(task.id).execute();
  if (existingLink.rows.length === 1) {
    return {
      id: task.id, findingId: task.finding_id, status: task.status,
      reviewerAccountId: task.reviewer_account_id, idempotencyKey: task.idempotency_key,
      issueKey: existingLink.rows[0].issue_key, issueStatus: existingLink.rows[0].issue_status,
    };
  }

  const response = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: setting.projectKey },
        summary: `FormuVanta quality review: ${findingRow.entity_type} ${findingRow.entity_id}`,
        description: adfText(description),
        issuetype: { name: 'Task' },
        assignee: { accountId: input.reviewerAccountId },
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Jira issue creation failed (${response.status}). The quality task remains pending for retry.`);
  }
  const created = await response.json() as { key?: string };
  if (!created.key) throw new Error('Jira issue creation succeeded without an issue key.');

  await sql.prepare(
    `INSERT INTO jira_links (id, quality_task_id, issue_key, issue_status)
     VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(deterministicId('jira-link', task.id), task.id, created.key, 'OPEN').execute();
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bindParams(
    deterministicId('audit', `${task.id}:jira-created`),
    findingRow.assessment_id, actor, 'CREATE_JIRA_REVIEW',
    'QUALITY_TASK', task.id,
    JSON.stringify({ issueKey: created.key, findingId: input.findingId, reviewerAccountId: input.reviewerAccountId }),
  ).execute();
  return {
    id: task.id, findingId: task.finding_id, status: task.status,
    reviewerAccountId: task.reviewer_account_id, idempotencyKey: task.idempotency_key,
    issueKey: created.key, issueStatus: 'OPEN',
  };
}

export async function recordQualityDecision(input: {
  qualityTaskId: string;
  decision: 'NEEDS_REVIEW' | 'CONFIRMED_FINDING' | 'DISMISSED_FINDING';
  rationale: string;
  idempotencyKey: string;
  confirm: boolean;
}, actor: string): Promise<{ id: string; decision: string }> {
  validateConfirmation(input.confirm);
  validateKey(input.qualityTaskId, 'qualityTaskId', 36, 36);
  validateKey(input.idempotencyKey, 'idempotencyKey');
  if (typeof input.rationale !== 'string' || input.rationale.length < 5 || input.rationale.length > 4000) {
    throw new Error('Decision rationale must be 5 to 4000 characters.');
  }
  if (!['NEEDS_REVIEW', 'CONFIRMED_FINDING', 'DISMISSED_FINDING'].includes(input.decision)) {
    throw new Error('Unsupported quality decision.');
  }
  const task = await sql.prepare<TaskRow>(
    'SELECT id, finding_id, status, reviewer_account_id, idempotency_key FROM quality_tasks WHERE id = ?',
  ).bindParams(input.qualityTaskId).execute();
  if (task.rows.length !== 1) throw new Error('Quality task not found.');

  const existing = await sql.prepare<{ id: string; decision: string }>(
    'SELECT id, decision FROM approvals WHERE idempotency_key = ?',
  ).bindParams(input.idempotencyKey).execute();
  if (existing.rows.length === 1) return existing.rows[0];

  const approvalId = deterministicId('approval', input.idempotencyKey);
  await sql.prepare(
    `INSERT INTO approvals (id, quality_task_id, reviewer_account_id, decision, rationale, idempotency_key)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(approvalId, input.qualityTaskId, actor, input.decision, input.rationale, input.idempotencyKey).execute();
  await sql.prepare(
    'UPDATE quality_tasks SET status = ? WHERE id = ?',
  ).bindParams(input.decision === 'NEEDS_REVIEW' ? 'OPEN' : 'COMPLETE', input.qualityTaskId).execute();
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     SELECT ?, assessment_id, ?, ?, ?, ?, ? FROM impact_assessments
     WHERE id = (SELECT assessment_id FROM impact_findings WHERE id = ?)`,
  ).bindParams(
    deterministicId('audit', `${approvalId}:decision`),
    actor, 'RECORD_QUALITY_DECISION', 'QUALITY_TASK', input.qualityTaskId,
    JSON.stringify({ decision: input.decision, rationale: input.rationale, idempotencyKey: input.idempotencyKey }),
    task.rows[0].finding_id,
  ).execute();
  return { id: approvalId, decision: input.decision };
}
