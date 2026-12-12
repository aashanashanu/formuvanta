import { createHash, randomUUID } from 'node:crypto';
import api, { route } from '@forge/api';
import { sql } from '@forge/sql';

import { idLabelMap, nameKey, replaceIdsWithLabels, resolveEntityLabels } from './names';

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
interface CreationClaimRow {
  quality_task_id: string;
  jira_marker: string;
  project_key: string;
  issue_type_id: string | null;
  actor_account_id: string;
  jira_issue_id: string | null;
  jira_issue_key: string | null;
  state: string;
  claim_token: string;
  safe_to_remove: number;
}
interface JiraIssue {
  id: string;
  key: string;
  status: string;
}
interface ApprovalRow {
  id: string;
  quality_task_id: string;
  reviewer_account_id: string;
  decision: string;
  rationale: string;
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
  findingLabel?: string;
}

export interface ProjectSetting {
  projectKey: string | null;
  issueTypeId: string | null;
  projectName: string | null;
  issueTypeName: string | null;
}

function deterministicId(kind: string, key: string): string {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function validateConfirmation(confirm: unknown): void {
  if (confirm !== true) throw new Error('Explicit confirmation is required for this write.');
}

function validateKey(value: unknown, field: string, min = 1, max = 255): asserts value is string {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new Error(`${field} must be between ${min} and ${max} characters.`);
  }
}

function validateUuid(value: unknown, field: string): asserts value is string {
  validateKey(value, field, 36, 36);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${field} must be a UUID.`);
  }
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function searchJiraProjects(query: string): Promise<{ key: string; name: string }[]> {
  if (query.length > 100) throw new Error('Project search must be at most 100 characters.');
  const response = await api.asUser().requestJira(
    route`/rest/api/3/project/search?query=${query}&maxResults=100`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error(`Jira project search failed (${response.status}).`);
  const body = objectValue(await response.json());
  if (!body || !Array.isArray(body.values)) throw new Error('Jira returned an invalid project search response.');
  return body.values.map((value) => {
    const project = objectValue(value);
    if (!project || typeof project.key !== 'string' || typeof project.name !== 'string') {
      throw new Error('Jira returned an invalid project.');
    }
    return { key: project.key, name: project.name };
  });
}

export async function listJiraIssueTypes(projectKey: string): Promise<{ id: string; name: string }[]> {
  validateKey(projectKey, 'projectKey', 1, 20);
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) throw new Error('Invalid Jira project key.');
  const types: { id: string; name: string }[] = [];
  let startAt = 0;
  for (;;) {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?startAt=${startAt}&maxResults=100`,
      { headers: { Accept: 'application/json' } },
    );
    if (!response.ok) throw new Error(`Jira issue type lookup failed (${response.status}). Check project access and create-issue permission.`);
    const body = objectValue(await response.json());
    if (!body || !Array.isArray(body.issueTypes) || typeof body.total !== 'number') {
      throw new Error('Jira returned invalid issue type metadata.');
    }
    for (const value of body.issueTypes) {
      const type = objectValue(value);
      if (!type || typeof type.id !== 'string' || typeof type.name !== 'string' || typeof type.subtask !== 'boolean') {
        throw new Error('Jira returned an invalid issue type.');
      }
      if (!type.subtask) types.push({ id: type.id, name: type.name });
    }
    startAt += body.issueTypes.length;
    if (startAt >= body.total) return types;
    if (body.issueTypes.length === 0 || startAt > 1000) throw new Error('Jira issue type pagination could not be completed.');
  }
}

export async function searchJiraReviewers(query: string): Promise<{ accountId: string; displayName: string }[]> {
  validateKey(query.trim(), 'Reviewer search', 1, 100);
  const { projectKey } = await getProjectSetting();
  if (!projectKey) throw new Error('Configure a Jira project before searching for reviewers.');
  const response = await api.asUser().requestJira(
    route`/rest/api/3/user/assignable/search?project=${projectKey}&query=${query.trim()}&maxResults=1000`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error(`Jira reviewer search failed (${response.status}). Check project assignment permissions.`);
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new Error('Jira returned an invalid reviewer search response.');
  return body.flatMap((value) => {
    const user = objectValue(value);
    if (!user || typeof user.accountId !== 'string' || typeof user.displayName !== 'string' || typeof user.active !== 'boolean') {
      throw new Error('Jira returned an invalid reviewer.');
    }
    return user.active ? [{ accountId: user.accountId, displayName: user.displayName }] : [];
  });
}

function jiraStatusFromFields(fields: unknown): string {
  const status = objectValue(objectValue(fields)?.status)?.name;
  if (typeof status !== 'string' || status.length === 0 || status.length > 100) {
    throw new Error('Jira returned an issue without a status.');
  }
  return status;
}

async function findJiraIssues(projectKey: string, marker: string, reconcileIds: number[] = []): Promise<JiraIssue[]> {
  const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jql: `project = ${JSON.stringify(projectKey)} AND labels = "${marker}"`,
      fields: ['status'],
      maxResults: 2,
      ...(reconcileIds.length > 0 ? { reconcileIssues: reconcileIds } : {}),
    }),
  });
  if (!response.ok) throw new Error(`Jira issue reconciliation failed (${response.status}).`);
  const body = objectValue(await response.json());
  if (!body || !Array.isArray(body.issues)) throw new Error('Jira returned an invalid issue-search response.');
  return body.issues.map((value) => {
    const issue = objectValue(value);
    if (!issue || typeof issue.id !== 'string' || typeof issue.key !== 'string'
        || issue.key.length === 0 || issue.key.length > 100) {
      throw new Error('Jira returned an issue without an ID or key.');
    }
    return { id: issue.id, key: issue.key, status: jiraStatusFromFields(issue.fields) };
  });
}

async function getJiraIssueStatus(issueKey: string): Promise<string> {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Jira issue status refresh failed (${response.status}).`);
  const issue = objectValue(await response.json());
  if (!issue) throw new Error('Jira returned an invalid issue response.');
  return jiraStatusFromFields(issue.fields);
}

async function setCreationState(
  taskId: string,
  state: 'READY' | 'CREATING' | 'UNCERTAIN' | 'LINKED',
  claimToken: string,
  delayedRetry = false,
): Promise<void> {
  await sql.prepare(
    `UPDATE quality_issue_creation_claims
     SET state = ?, claim_token = ?,
         ${state === 'UNCERTAIN' ? 'safe_to_remove = 0,' : ''}
         claim_expires_at = ${delayedRetry ? 'DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 10 MINUTE)' : 'CURRENT_TIMESTAMP'}
     WHERE quality_task_id = ?`,
  ).bindParams(state, claimToken, taskId).execute();
}

async function ensureCreationClaim(
  taskId: string,
  marker: string,
  projectKey: string,
  issueTypeId: string | null,
  actor: string,
): Promise<CreationClaimRow> {
  await sql.prepare(
    `INSERT INTO quality_issue_creation_claims
       (quality_task_id, jira_marker, project_key, actor_account_id, state, claim_token, claim_expires_at, issue_type_id, safe_to_remove)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, 1)
     ON DUPLICATE KEY UPDATE quality_task_id = quality_task_id`,
  ).bindParams(taskId, marker, projectKey, actor, 'READY', '', issueTypeId).execute();
  const result = await sql.prepare<CreationClaimRow>(
    `SELECT quality_task_id, jira_marker, project_key, issue_type_id, actor_account_id,
            jira_issue_id, jira_issue_key, state, claim_token, safe_to_remove
     FROM quality_issue_creation_claims WHERE quality_task_id = ?`,
  ).bindParams(taskId).execute();
  const claim = result.rows[0];
  if (!claim || claim.jira_marker !== marker) throw new Error('Jira issue creation claim could not be verified.');
  return claim;
}

async function saveCreatedJiraIssue(taskId: string, token: string, issueId: string, issueKey: string): Promise<void> {
  await sql.prepare(
    `UPDATE quality_issue_creation_claims
     SET jira_issue_id = ?, jira_issue_key = ?, state = ?, claim_expires_at = CURRENT_TIMESTAMP
     WHERE quality_task_id = ? AND claim_token = ?`,
  ).bindParams(issueId, issueKey, 'UNCERTAIN', taskId, token).execute();
  const result = await sql.prepare<{ jira_issue_id: string | null; jira_issue_key: string | null }>(
    'SELECT jira_issue_id, jira_issue_key FROM quality_issue_creation_claims WHERE quality_task_id = ?',
  ).bindParams(taskId).execute();
  if (result.rows[0]?.jira_issue_id !== issueId || result.rows[0]?.jira_issue_key !== issueKey) {
    throw new Error('The created Jira issue could not be saved for retry reconciliation.');
  }
}

async function acquireCreationClaim(taskId: string): Promise<string | null> {
  const token = randomUUID();
  await sql.prepare(
    `UPDATE quality_issue_creation_claims
     SET safe_to_remove = CASE WHEN state = 'READY' THEN safe_to_remove ELSE 0 END,
         state = ?, claim_token = ?, claim_expires_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 10 MINUTE)
     WHERE quality_task_id = ? AND (
       state = ? OR
       (state IN (?, ?) AND claim_expires_at < CURRENT_TIMESTAMP)
     )`,
  ).bindParams('CREATING', token, taskId, 'READY', 'CREATING', 'UNCERTAIN').execute();
  const result = await sql.prepare<{ state: string; claim_token: string }>(
    'SELECT state, claim_token FROM quality_issue_creation_claims WHERE quality_task_id = ?',
  ).bindParams(taskId).execute();
  return result.rows[0]?.state === 'CREATING' && result.rows[0]?.claim_token === token ? token : null;
}

async function persistJiraIssue(
  taskId: string,
  issue: JiraIssue,
  findingId: string,
  assessmentId: string,
  reviewerAccountId: string,
  actor: string,
): Promise<void> {
  await sql.prepare(
    `INSERT INTO jira_links (id, quality_task_id, issue_key, issue_status)
     VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(deterministicId('jira-link', taskId), taskId, issue.key, issue.status).execute();
  const link = await sql.prepare<LinkRow>(
    'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
  ).bindParams(taskId).execute();
  if (link.rows.length !== 1 || link.rows[0].issue_key !== issue.key) {
    throw new Error('The Jira issue link conflicts with the quality task.');
  }
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(
    deterministicId('audit', `${taskId}:jira-created`),
    assessmentId, actor, 'CREATE_JIRA_REVIEW', 'QUALITY_TASK', taskId,
    JSON.stringify({ issueKey: issue.key, findingId, reviewerAccountId }),
  ).execute();
  await setCreationState(taskId, 'LINKED', '');
}

async function createOrReconcileJiraIssue(input: {
  taskId: string;
  marker: string;
  projectKey: string;
  issueTypeId: string | null;
  actor: string;
  findingId: string;
  assessmentId: string;
  reviewerAccountId: string;
  summary: string;
  description: string;
}): Promise<JiraIssue> {
  const claim = await ensureCreationClaim(input.taskId, input.marker, input.projectKey, input.issueTypeId, input.actor);
  if (claim.state === 'REMOVING' || claim.state === 'REMOVED') {
    throw new Error('This pending review was removed and cannot be retried.');
  }
  const issues = await findJiraIssues(claim.project_key, claim.jira_marker);
  if (issues.length > 1) {
    throw new Error('Multiple Jira issues share this request marker; no issue was linked. Manual reconciliation is required.');
  }
  if (issues.length === 1) {
    await persistJiraIssue(
      input.taskId, issues[0], input.findingId, input.assessmentId,
      input.reviewerAccountId, claim.actor_account_id,
    );
    return issues[0];
  }
  if (claim.jira_issue_key && claim.jira_issue_id) {
    const status = await getJiraIssueStatus(claim.jira_issue_key);
    const issue = { id: claim.jira_issue_id, key: claim.jira_issue_key, status };
    await persistJiraIssue(
      input.taskId, issue, input.findingId, input.assessmentId,
      input.reviewerAccountId, claim.actor_account_id,
    );
    return issue;
  }

  const token = await acquireCreationClaim(input.taskId);
  if (!token) {
    throw new Error('Jira issue creation is already in progress or awaiting reconciliation. Retry shortly.');
  }

  let response;
  try {
    response = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          project: { key: claim.project_key },
          summary: input.summary,
          description: adfText(input.description),
          issuetype: claim.issue_type_id ? { id: claim.issue_type_id } : { name: 'Task' },
          assignee: { accountId: input.reviewerAccountId },
          labels: [claim.jira_marker],
        },
      }),
    });
  } catch (cause) {
    await setCreationState(input.taskId, 'UNCERTAIN', token, true);
    throw new Error('Jira issue creation outcome is uncertain. Retry later to reconcile by its request marker.', { cause });
  }
  if (!response.ok) {
    const uncertain = response.status !== 400;
    await setCreationState(input.taskId, uncertain ? 'UNCERTAIN' : 'READY', token, uncertain);
    throw new Error(`Jira issue creation failed (${response.status}). Check project permissions, the issue type, and any required Jira fields. The task can be retried safely.`);
  }
  const created = objectValue(await response.json());
  if (typeof created?.id !== 'string' || typeof created.key !== 'string'
      || created.key.length === 0 || created.key.length > 100 || !/^\d+$/.test(created.id)) {
    await setCreationState(input.taskId, 'UNCERTAIN', token, true);
    throw new Error('Jira created an issue but returned no usable issue ID or key; retry to reconcile it.');
  }
  const issueId = Number(created.id);
  if (!Number.isSafeInteger(issueId)) {
    await setCreationState(input.taskId, 'UNCERTAIN', token, true);
    throw new Error('Jira created an issue with an unsupported ID; retry to reconcile it by marker.');
  }
  await saveCreatedJiraIssue(input.taskId, token, created.id, created.key);
  let reconciled: JiraIssue[];
  try {
    reconciled = await findJiraIssues(claim.project_key, claim.jira_marker, [issueId]);
  } catch (cause) {
    try {
      const status = await getJiraIssueStatus(created.key);
      reconciled = [{ id: created.id, key: created.key, status }];
    } catch (statusCause) {
      throw new Error('Jira created the issue but status reconciliation failed. Retry to link the existing issue.', {
        cause: statusCause instanceof Error ? statusCause : cause,
      });
    }
  }
  if (reconciled.length === 0) {
    const status = await getJiraIssueStatus(created.key);
    reconciled = [{ id: created.id, key: created.key, status }];
  }
  if (reconciled.length !== 1 || reconciled[0].key !== created.key) {
    throw new Error('Jira created the issue but marker reconciliation found a conflict. Retry later; no second issue was created.');
  }
  await persistJiraIssue(
    input.taskId, reconciled[0], input.findingId, input.assessmentId,
    input.reviewerAccountId, claim.actor_account_id,
  );
  return reconciled[0];
}

export async function getProjectSetting(): Promise<ProjectSetting> {
  const result = await sql.prepare<SettingRow>(
    'SELECT setting_value FROM app_settings WHERE setting_key = ?',
  ).bindParams('jira.projectKey').execute();
  const value = result.rows[0]?.setting_value;
  if (!value) return { projectKey: null, issueTypeId: null, projectName: null, issueTypeName: null };
  if (!value.startsWith('{')) return { projectKey: value, issueTypeId: null, projectName: null, issueTypeName: null };
  const setting = objectValue(JSON.parse(value));
  if (!setting || typeof setting.projectKey !== 'string' || typeof setting.issueTypeId !== 'string') {
    throw new Error('Stored Jira project configuration is invalid.');
  }
  return {
    projectKey: setting.projectKey, issueTypeId: setting.issueTypeId,
    projectName: typeof setting.projectName === 'string' ? setting.projectName : null,
    issueTypeName: typeof setting.issueTypeName === 'string' ? setting.issueTypeName : null,
  };
}

export async function setProjectSetting(projectKey: string, issueTypeId: string, confirm: boolean, actor: string): Promise<ProjectSetting> {
  validateConfirmation(confirm);
  validateKey(projectKey, 'projectKey', 1, 20);
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) {
    throw new Error('Jira project key must be uppercase letters and digits.');
  }
  validateKey(issueTypeId, 'issueTypeId', 1, 32);
  const types = await listJiraIssueTypes(projectKey);
  const issueType = types.find((type) => type.id === issueTypeId);
  if (!issueType) {
    throw new Error('Select an available non-subtask issue type for this project.');
  }
  const response = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Jira project lookup failed (${response.status}).`);
  const project = objectValue(await response.json());
  if (!project || project.key !== projectKey || typeof project.name !== 'string') {
    throw new Error('Jira returned an invalid project.');
  }
  const setting = { projectKey, issueTypeId, projectName: project.name, issueTypeName: issueType.name };
  const value = JSON.stringify(setting);
  await sql.prepare(
    `INSERT INTO app_settings (setting_key, setting_value)
     VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?`,
  ).bindParams('jira.projectKey', value, value).execute();
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, NULL, ?, ?, ?, ?, ?)`,
  ).bindParams(
    randomUUID(),
    actor, 'CONFIGURE_JIRA_PROJECT', 'APP_SETTING', 'jira.projectKey',
    JSON.stringify({ projectKey, issueTypeId }),
  ).execute();
  return setting;
}

export async function listQualityTasks(assessmentId: string): Promise<QualityTaskView[]> {
  validateUuid(assessmentId, 'assessmentId');
  const tasks = await sql.prepare<TaskRow>(
    `SELECT t.id, t.finding_id, t.status, t.reviewer_account_id, t.idempotency_key
     FROM quality_tasks t
     INNER JOIN impact_findings f ON f.id = t.finding_id
     LEFT JOIN quality_issue_creation_claims c ON c.quality_task_id = t.id
     WHERE f.assessment_id = ? AND (c.state IS NULL OR c.state <> 'REMOVED'
       OR EXISTS (SELECT 1 FROM approvals a WHERE a.quality_task_id = t.id))
     ORDER BY t.idempotency_key, t.id LIMIT 501`,
  ).bindParams(assessmentId).execute();
  if (tasks.rows.length > 500) throw new Error('Assessment quality tasks exceed the supported limit.');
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
  const findings = views.length === 0 ? { rows: [] as { id: string; entity_type: string; entity_id: string }[] }
    : await sql.prepare<{ id: string; entity_type: string; entity_id: string }>(
      `SELECT id, entity_type, entity_id FROM impact_findings WHERE id IN (${views.map(() => '?').join(', ')})`,
    ).bindParams(...views.map((view) => view.findingId)).execute();
  const labels = await resolveEntityLabels(findings.rows.map((row) => ({ type: row.entity_type, id: row.entity_id })));
  return views.map((view) => {
    const finding = findings.rows.find((row) => row.id === view.findingId);
    return {
      ...view,
      findingLabel: finding
        ? `${finding.entity_type.replace('_', ' ')}: ${labels.get(nameKey(finding.entity_type, finding.entity_id)) ?? finding.entity_id}`
        : view.findingId,
    };
  });
}

export async function removePendingQualityTask(qualityTaskId: string, confirm: boolean, actor: string): Promise<void> {
  validateConfirmation(confirm);
  validateUuid(qualityTaskId, 'qualityTaskId');
  const task = await sql.prepare<{ assessment_id: string }>(
    `SELECT f.assessment_id FROM quality_tasks t
     INNER JOIN impact_findings f ON f.id = t.finding_id WHERE t.id = ?`,
  ).bindParams(qualityTaskId).execute();
  if (task.rows.length !== 1) throw new Error('Quality task not found.');

  const token = randomUUID();
  await sql.prepare(
    `UPDATE quality_issue_creation_claims
     SET state = ?, claim_token = ?
     WHERE quality_task_id = ? AND state = ? AND safe_to_remove = 1
       AND jira_issue_id IS NULL AND jira_issue_key IS NULL
       AND NOT EXISTS (SELECT 1 FROM jira_links WHERE quality_task_id = ?)
       AND NOT EXISTS (SELECT 1 FROM approvals WHERE quality_task_id = ?)`,
  ).bindParams('REMOVING', token, qualityTaskId, 'READY', qualityTaskId, qualityTaskId).execute();
  const claim = await sql.prepare<{ state: string; claim_token: string }>(
    'SELECT state, claim_token FROM quality_issue_creation_claims WHERE quality_task_id = ?',
  ).bindParams(qualityTaskId).execute();
  if (claim.rows[0]?.state === 'REMOVED') return;
  if (claim.rows[0]?.state !== 'REMOVING') {
    throw new Error('This pending review cannot be safely removed. Retry Jira reconciliation first; its creation outcome may be uncertain or it may have a decision.');
  }

  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(
    deterministicId('audit', `${qualityTaskId}:pending-removed`), task.rows[0].assessment_id,
    actor, 'REMOVE_PENDING_JIRA_REVIEW', 'QUALITY_TASK', qualityTaskId,
    JSON.stringify({ reason: 'Jira issue creation did not succeed' }),
  ).execute();
  await sql.prepare(
    'UPDATE quality_issue_creation_claims SET state = ? WHERE quality_task_id = ? AND state = ?',
  ).bindParams('REMOVED', qualityTaskId, 'REMOVING').execute();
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
  validateUuid(input.findingId, 'findingId');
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
  const labels = await resolveEntityLabels([
    { type: findingRow.entity_type, id: findingRow.entity_id },
    { type: 'INGREDIENT', id: change.rows[0].ingredient_id },
    { type: 'IMPACT_ASSESSMENT', id: findingRow.assessment_id },
  ]);
  const entityLabel = labels.get(nameKey(findingRow.entity_type, findingRow.entity_id)) ?? findingRow.entity_id;
  const ingredientLabel = labels.get(nameKey('INGREDIENT', change.rows[0].ingredient_id)) ?? change.rows[0].ingredient_id;
  const readableFinding = replaceIdsWithLabels(findingRow.description, idLabelMap(labels));
  const description = [
    `FormuVanta finding: ${readableFinding}`,
    `Ingredient: ${ingredientLabel} (${change.rows[0].ingredient_id})`,
    `Change event ID: ${assessment.rows[0].change_event_id}`,
    `Assessment: ${labels.get(nameKey('IMPACT_ASSESSMENT', findingRow.assessment_id)) ?? findingRow.assessment_id} (${findingRow.assessment_id})`,
    `Affected entity: ${findingRow.entity_type.replace('_', ' ')} ${entityLabel} (${findingRow.entity_id})`,
    `Severity: ${findingRow.severity}; evidence: ${findingRow.evidence_status}`,
    `Evidence references: ${references}`,
    'Decision in this issue coordinates review only. FormuVanta does not certify food safety or release product.',
  ].join('\n');

  const existingLink = await sql.prepare<LinkRow>(
    'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
  ).bindParams(task.id).execute();
  if (existingLink.rows.length === 1) {
    const claim = await sql.prepare<{ actor_account_id: string }>(
      'SELECT actor_account_id FROM quality_issue_creation_claims WHERE quality_task_id = ?',
    ).bindParams(task.id).execute();
    await persistJiraIssue(
      task.id,
      { id: '', key: existingLink.rows[0].issue_key, status: existingLink.rows[0].issue_status },
      input.findingId, findingRow.assessment_id, input.reviewerAccountId,
      claim.rows[0]?.actor_account_id ?? actor,
    );
    return {
      id: task.id, findingId: task.finding_id, status: task.status,
      reviewerAccountId: task.reviewer_account_id, idempotencyKey: task.idempotency_key,
      issueKey: existingLink.rows[0].issue_key, issueStatus: existingLink.rows[0].issue_status,
    };
  }

  const marker = `formuvanta-${createHash('sha256').update(input.idempotencyKey).digest('hex')}`;
  const issue = await createOrReconcileJiraIssue({
    taskId: task.id,
    marker,
    projectKey: setting.projectKey,
    issueTypeId: setting.issueTypeId,
    actor,
    findingId: input.findingId,
    assessmentId: findingRow.assessment_id,
    reviewerAccountId: input.reviewerAccountId,
    summary: `FormuVanta quality review: ${findingRow.entity_type.replace('_', ' ')} ${entityLabel}`,
    description,
  });
  return {
    id: task.id, findingId: task.finding_id, status: task.status,
    reviewerAccountId: task.reviewer_account_id, idempotencyKey: task.idempotency_key,
    issueKey: issue.key, issueStatus: issue.status,
  };
}

export async function refreshQualityTaskStatus(qualityTaskId: string): Promise<{ issueKey: string; issueStatus: string }> {
  validateUuid(qualityTaskId, 'qualityTaskId');
  const task = await sql.prepare<{ id: string }>(
    'SELECT id FROM quality_tasks WHERE id = ?',
  ).bindParams(qualityTaskId).execute();
  if (task.rows.length !== 1) throw new Error('Quality task not found.');
  const links = await sql.prepare<LinkRow>(
    'SELECT issue_key, issue_status FROM jira_links WHERE quality_task_id = ?',
  ).bindParams(qualityTaskId).execute();
  if (links.rows.length !== 1) throw new Error('Quality task has no linked Jira issue to refresh.');
  const issueStatus = await getJiraIssueStatus(links.rows[0].issue_key);
  await sql.prepare(
    'UPDATE jira_links SET issue_status = ? WHERE quality_task_id = ?',
  ).bindParams(issueStatus, qualityTaskId).execute();
  return { issueKey: links.rows[0].issue_key, issueStatus };
}

export async function recordQualityDecision(input: {
  qualityTaskId: string;
  decision: 'NEEDS_REVIEW' | 'CONFIRMED_FINDING' | 'DISMISSED_FINDING';
  rationale: string;
  idempotencyKey: string;
  confirm: boolean;
}, actor: string): Promise<{ id: string; decision: string }> {
  validateConfirmation(input.confirm);
  validateUuid(input.qualityTaskId, 'qualityTaskId');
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

  const finding = await sql.prepare<{ assessment_id: string }>(
    'SELECT assessment_id FROM impact_findings WHERE id = ?',
  ).bindParams(task.rows[0].finding_id).execute();
  if (finding.rows.length !== 1) throw new Error('Quality task finding not found.');

  const approvalId = deterministicId('approval', input.idempotencyKey);
  await sql.prepare(
    `INSERT INTO approvals (id, quality_task_id, reviewer_account_id, decision, rationale, idempotency_key)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(
    approvalId, input.qualityTaskId, actor, input.decision, input.rationale, input.idempotencyKey,
  ).execute();
  const approval = await sql.prepare<ApprovalRow>(
    `SELECT id, quality_task_id, reviewer_account_id, decision, rationale
     FROM approvals WHERE idempotency_key = ?`,
  ).bindParams(input.idempotencyKey).execute();
  const saved = approval.rows[0];
  if (!saved
      || saved.id !== approvalId
      || saved.quality_task_id !== input.qualityTaskId
      || saved.reviewer_account_id !== actor
      || saved.decision !== input.decision
      || saved.rationale !== input.rationale) {
    throw new Error('Decision idempotency key already belongs to a different decision request.');
  }
  await sql.prepare(
    'UPDATE quality_tasks SET status = ? WHERE id = ?',
  ).bindParams(input.decision === 'NEEDS_REVIEW' ? 'OPEN' : 'COMPLETE', input.qualityTaskId).execute();
  await sql.prepare(
    `INSERT INTO audit_events (id, assessment_id, actor_account_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
  ).bindParams(
    deterministicId('audit', `${approvalId}:decision`),
    finding.rows[0].assessment_id,
    actor, 'RECORD_QUALITY_DECISION', 'QUALITY_TASK', input.qualityTaskId,
    JSON.stringify({ decision: input.decision, rationale: input.rationale, idempotencyKey: input.idempotencyKey }),
  ).execute();
  return { id: saved.id, decision: saved.decision };
}
