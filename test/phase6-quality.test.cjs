const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { registerHooks } = require('node:module');
const test = require('node:test');
const api = require('@forge/api');
const { sql } = require('@forge/sql');

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './names' ? `${specifier}.ts` : specifier, context);
  },
});
const { createReviewTask, recordQualityDecision, refreshQualityTaskStatus, listQualityTasks, removePendingQualityTask,
  searchJiraProjects, listJiraIssueTypes, searchJiraReviewers, getProjectSetting, setProjectSetting } =
  require('../src/db/repositories/quality.ts');

test('Jira setup searches names, excludes subtasks and saves only available issue types', async () => {
  const originalPrepare = sql.prepare;
  const originalAsUser = api.asUser;
  let setting = 'FV';
  const calls = [];
  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.startsWith('SELECT setting_value')) return { rows: [{ setting_value: setting }] };
        if (query.startsWith('INSERT INTO app_settings')) { setting = params[1]; return { rows: [] }; }
        if (query.startsWith('INSERT INTO audit_events')) return { rows: [] };
        throw new Error(`Unexpected SQL: ${query}`);
      },
    };
  };
  api.asUser = () => ({
    async requestJira(url) {
      const path = url.value_ ?? String(url);
      calls.push(path);
      if (path.includes('/project/search')) return { ok: true, json: async () => ({ values: [{ key: 'FV', name: 'Quality' }] }) };
      if (path.endsWith('/project/FV')) return { ok: true, json: async () => ({ key: 'FV', name: 'Quality' }) };
      if (path.includes('/issuetypes')) {
        const second = path.includes('startAt=2');
        return { ok: true, json: async () => ({
          total: 3,
          issueTypes: second ? [{ id: '3', name: 'Review', subtask: false }] : [
            { id: '1', name: 'Task', subtask: false }, { id: '2', name: 'Sub-task', subtask: true },
          ],
        }) };
      }
      if (path.includes('/user/assignable/search')) return { ok: true, json: async () => [
        { accountId: 'abc', displayName: 'Alex', active: true },
        { accountId: 'def', displayName: 'Inactive', active: false },
      ] };
      throw new Error(`Unexpected Jira request: ${path}`);
    },
  });
  try {
    assert.deepEqual(await getProjectSetting(), { projectKey: 'FV', issueTypeId: null, projectName: null, issueTypeName: null });
    assert.deepEqual(await searchJiraProjects('Quality'), [{ key: 'FV', name: 'Quality' }]);
    assert.deepEqual(await listJiraIssueTypes('FV'), [{ id: '1', name: 'Task' }, { id: '3', name: 'Review' }]);
    await assert.rejects(setProjectSetting('FV', '2', true, 'admin'), /non-subtask/);
    await assert.rejects(setProjectSetting('FV', '3', false, 'admin'), /confirmation/);
    await setProjectSetting('FV', '3', true, 'admin');
    assert.deepEqual(await getProjectSetting(), { projectKey: 'FV', issueTypeId: '3', projectName: 'Quality', issueTypeName: 'Review' });
    assert.deepEqual(await searchJiraReviewers('Alex'), [{ accountId: 'abc', displayName: 'Alex' }]);
    assert.ok(calls.some((path) => path.includes('project=FV') && path.includes('query=Alex')));
  } finally {
    sql.prepare = originalPrepare;
    api.asUser = originalAsUser;
  }
});

test('Phase 6 quality workflow has Jira read/write scopes, named recovery migration, and confirmed resolvers', () => {
  const manifest = fs.readFileSync('manifest.yml', 'utf8');
  const resolver = fs.readFileSync('src/index.ts', 'utf8');
  const repository = fs.readFileSync('src/db/repositories/quality.ts', 'utf8');
  const migration = fs.readFileSync('src/db/migrations/005-quality-recovery.ts', 'utf8');
  const migrationRunner = fs.readFileSync('src/schema-migration.ts', 'utf8');
  assert.match(manifest, /write:jira-work/);
  assert.match(manifest, /read:jira-work/);
  assert.match(resolver, /createQualityReviewTask/);
  assert.match(resolver, /recordQualityDecision/);
  assert.match(resolver, /configureQualityProject/);
  assert.match(resolver, /refreshQualityTaskStatus/);
  assert.match(repository, /Explicit confirmation is required/);
  assert.match(repository, /reconcileIssues/);
  assert.match(repository, /labels: \[claim\.jira_marker\]/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS quality_issue_creation_claims/);
  assert.match(migrationRunner, /QUALITY_RECOVERY_SCHEMA/);
  assert.match(repository, /jira_links/);
  assert.match(repository, /RECORD_QUALITY_DECISION/);
});

test('finding IDs are database IDs when an assessment is returned for quality review', () => {
  const repository = fs.readFileSync('src/db/repositories/impact.ts', 'utf8');
  assert.match(repository, /result\.findings\[findingIndex\]\.id = findingId/);
});

test('quality task listing is restricted to the requested assessment', async () => {
  const originalPrepare = sql.prepare;
  const assessmentId = '00000000-0000-4000-8000-000000000002';
  const otherId = '00000000-0000-4000-8000-000000000003';
  const task = { id: 'task-1', finding_id: 'finding-1', status: 'OPEN', reviewer_account_id: 'reviewer', idempotency_key: 'key' };
  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.includes('FROM quality_tasks t')) {
          assert.match(query, /WHERE f\.assessment_id = \?/);
          return { rows: params[0] === assessmentId ? [task] : [] };
        }
        if (query.startsWith('SELECT issue_key')) return { rows: [{ issue_key: 'FV-1', issue_status: 'Open' }] };
        if (query.includes('FROM impact_findings WHERE id IN')) return { rows: [] };
        throw new Error(`Unexpected SQL: ${query}`);
      },
    };
  };
  try {
    assert.deepEqual((await listQualityTasks(assessmentId)).map((item) => item.issueKey), ['FV-1']);
    assert.deepEqual(await listQualityTasks(otherId), []);
    await assert.rejects(listQualityTasks('not-an-id'), /UUID|characters/);
  } finally {
    sql.prepare = originalPrepare;
  }
});

test('pending removal only tombstones proven unsuccessful requests and safely retries audit failures', async () => {
  const originalPrepare = sql.prepare;
  const taskId = '00000000-0000-4000-8000-000000000001';
  let claim = { state: 'READY', claim_token: '', safe_to_remove: 1, jira_issue_id: null, jira_issue_key: null };
  let link = false;
  let approval = false;
  let failAudit = false;
  const audits = new Map();
  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.startsWith('SELECT f.assessment_id')) return { rows: [{ assessment_id: 'assessment' }] };
        if (query.includes('SET state = ?, claim_token = ?')) {
          if (claim.state === 'READY' && claim.safe_to_remove === 1 && !claim.jira_issue_id && !claim.jira_issue_key && !link && !approval) {
            claim.state = params[0];
            claim.claim_token = params[1];
          }
          return { rows: [] };
        }
        if (query.startsWith('SELECT state, claim_token')) return { rows: [{ ...claim }] };
        if (query.startsWith('INSERT INTO audit_events')) {
          if (failAudit) { failAudit = false; throw new Error('audit unavailable'); }
          audits.set(params[0], params[3]);
          return { rows: [] };
        }
        if (query.startsWith('UPDATE quality_issue_creation_claims SET state')) {
          if (claim.state === params[2]) claim.state = params[0];
          return { rows: [] };
        }
        throw new Error(`Unexpected SQL: ${query}`);
      },
    };
  };
  try {
    await assert.rejects(removePendingQualityTask(taskId, false, 'admin'), /confirmation/);
    for (const unsafe of [
      { state: 'UNCERTAIN', safe_to_remove: 0 },
      { state: 'CREATING', safe_to_remove: 1 },
      { state: 'READY', safe_to_remove: 0 },
      { state: 'READY', safe_to_remove: 1, jira_issue_key: 'FV-1' },
    ]) {
      claim = { state: 'READY', claim_token: '', safe_to_remove: 1, jira_issue_id: null, jira_issue_key: null, ...unsafe };
      await assert.rejects(removePendingQualityTask(taskId, true, 'admin'), /cannot be safely removed/);
    }
    claim = { state: 'READY', claim_token: '', safe_to_remove: 1, jira_issue_id: null, jira_issue_key: null };
    link = true;
    await assert.rejects(removePendingQualityTask(taskId, true, 'admin'), /cannot be safely removed/);
    link = false;
    approval = true;
    await assert.rejects(removePendingQualityTask(taskId, true, 'admin'), /cannot be safely removed/);
    approval = false;
    failAudit = true;
    await assert.rejects(removePendingQualityTask(taskId, true, 'admin'), /audit unavailable/);
    assert.equal(claim.state, 'REMOVING');
    await removePendingQualityTask(taskId, true, 'admin');
    await removePendingQualityTask(taskId, true, 'admin');
    assert.equal(claim.state, 'REMOVED');
    assert.deepEqual([...audits.values()], ['REMOVE_PENDING_JIRA_REVIEW']);
  } finally {
    sql.prepare = originalPrepare;
  }
});

test('creation retries reconcile a Jira issue after link SQL failure and decision retries finish status/audit writes', async () => {
  const originalPrepare = sql.prepare;
  const originalAsUser = api.asUser;
  const findingId = '00000000-0000-4000-8000-000000000001';
  const assessmentId = '00000000-0000-4000-8000-000000000002';
  const changeEventId = '00000000-0000-4000-8000-000000000003';
  const ingredientId = '00000000-0000-4000-8000-000000000004';
  const previousVersionId = '00000000-0000-4000-8000-000000000005';
  const proposedVersionId = '00000000-0000-4000-8000-000000000006';
  const idempotencyKey = 'quality-review-retry-test';
  const taskId = deterministicId('quality-task', idempotencyKey);
  const taskRows = new Map();
  const claims = new Map();
  const links = new Map();
  const approvals = new Map();
  const audits = new Map();
  const state = {
    failLinkWrite: true,
    failDecisionStatus: true,
    failDecisionAudit: true,
    jiraCreateCount: 0,
    issues: new Map(),
    requests: [],
    concurrentMarker: null,
    concurrentSearchCount: 0,
    concurrentSearchGate: null,
    releaseConcurrentSearches: null,
    setting: JSON.stringify({ projectKey: 'FV', issueTypeId: '123' }),
    failNextCreate: false,
    failNextStatus: 0,
  };

  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.includes('FROM app_settings WHERE setting_key')) return { rows: [{ setting_value: state.setting }] };
        if (query.includes('FROM impact_findings WHERE id = ?') && query.includes('entity_type')) {
          return { rows: [{
            id: findingId, assessment_id: assessmentId, entity_type: 'PRODUCT',
            entity_id: ingredientId, severity: 'HIGH', evidence_status: 'VERIFIED',
            description: 'A deterministic impact finding.',
          }] };
        }
        if (query.includes('SELECT assessment_id FROM impact_findings')) return { rows: [{ assessment_id: assessmentId }] };
        if (query.startsWith('SELECT f.assessment_id FROM quality_tasks')) return { rows: [{ assessment_id: assessmentId }] };
        if (query.includes('FROM quality_tasks WHERE idempotency_key')) {
          const task = taskRows.get(params[0]);
          return { rows: task ? [{ ...task }] : [] };
        }
        if (query.includes('FROM quality_tasks WHERE id = ?')) {
          const task = [...taskRows.values()].find((item) => item.id === params[0]);
          return { rows: task ? [{ ...task }] : [] };
        }
        if (query.startsWith('INSERT INTO quality_tasks')) {
          if (!taskRows.has(params[4])) taskRows.set(params[4], {
            id: params[0], finding_id: params[1], status: params[2],
            reviewer_account_id: params[3], idempotency_key: params[4],
          });
          return { rows: [] };
        }
        if (query.includes('FROM impact_assessments WHERE id = ?')) {
          return { rows: [{ id: assessmentId, change_event_id: changeEventId, status: 'COMPLETE' }] };
        }
        if (query.includes('FROM change_events WHERE id = ?')) {
          return { rows: [{
            ingredient_id: ingredientId, previous_version_id: previousVersionId,
            proposed_version_id: proposedVersionId,
          }] };
        }
        if (query.includes('FROM evidence_documents')) return { rows: [] };
        if (query.includes('FROM ingredients WHERE id IN')
            || query.includes('FROM products WHERE id IN')
            || query.includes('FROM recipes WHERE id IN')
            || query.includes('FROM impact_assessments a')) return { rows: [] };
        if (query.includes('FROM product_labels pl') || query.includes('FROM production_lots l')
            || query.includes('FROM ingredient_versions v')) return { rows: [] };
        if (query.startsWith('SELECT issue_key, issue_status FROM jira_links')) {
          const link = links.get(params[0]);
          return { rows: link ? [{ ...link }] : [] };
        }
        if (query.startsWith('INSERT INTO quality_issue_creation_claims')) {
          if (!claims.has(params[0])) claims.set(params[0], {
            quality_task_id: params[0], jira_marker: params[1], project_key: params[2],
            actor_account_id: params[3], jira_issue_id: null, jira_issue_key: null,
            state: params[4], claim_token: params[5],
            issue_type_id: params[6], safe_to_remove: 1,
          });
          return { rows: [] };
        }
        if (query.startsWith('UPDATE quality_issue_creation_claims') && query.includes('SET jira_issue_id')) {
          const claim = claims.get(params[3]);
          if (claim?.claim_token === params[4]) {
            claim.jira_issue_id = params[0];
            claim.jira_issue_key = params[1];
            claim.state = params[2];
          }
          return { rows: [] };
        }
        if (query.includes('SELECT jira_issue_id, jira_issue_key FROM quality_issue_creation_claims')) {
          const claim = claims.get(params[0]);
          return { rows: claim ? [{ jira_issue_id: claim.jira_issue_id, jira_issue_key: claim.jira_issue_key }] : [] };
        }
        if (query.includes('FROM quality_issue_creation_claims WHERE quality_task_id')) {
          const claim = claims.get(params[0]);
          return { rows: claim ? [{ ...claim }] : [] };
        }
        if (query.startsWith('UPDATE quality_issue_creation_claims')) {
          if (query.includes('AND safe_to_remove = 1')) {
            const claim = claims.get(params[2]);
            if (claim?.state === 'READY' && claim.safe_to_remove === 1 && !claim.jira_issue_id && !claim.jira_issue_key
                && !links.has(params[2]) && ![...approvals.values()].some((item) => item.quality_task_id === params[2])) {
              claim.state = params[0];
              claim.claim_token = params[1];
            }
            return { rows: [] };
          }
          if (query.includes('SET state = ? WHERE quality_task_id')) {
            const claim = claims.get(params[1]);
            if (claim?.state === params[2]) claim.state = params[0];
            return { rows: [] };
          }
          const acquiring = query.includes('WHERE quality_task_id = ? AND (');
          const claim = claims.get(acquiring ? params[2] : params.at(-1));
          if (!claim) return { rows: [] };
          if (query.includes('state = ? AND claim_token = ?')) {
            claim.state = params[0];
            claim.claim_token = params[1];
          } else if (acquiring) {
            if (claim.state === 'READY' || (claim.expired && ['CREATING', 'UNCERTAIN'].includes(claim.state))) {
              if (claim.state !== 'READY') claim.safe_to_remove = 0;
              claim.state = params[0];
              claim.claim_token = params[1];
            }
          } else {
            claim.state = params[0];
            claim.claim_token = params[1];
            if (query.includes('safe_to_remove = 0')) claim.safe_to_remove = 0;
          }
          return { rows: [] };
        }
        if (query.startsWith('INSERT INTO jira_links')) {
          if (state.failLinkWrite) {
            state.failLinkWrite = false;
            throw new Error('simulated Forge SQL link failure');
          }
          if (!links.has(params[1])) links.set(params[1], { issue_key: params[2], issue_status: params[3] });
          return { rows: [] };
        }
        if (query.startsWith('INSERT INTO audit_events')) {
          if (params[3] === 'RECORD_QUALITY_DECISION' && state.failDecisionAudit) {
            state.failDecisionAudit = false;
            throw new Error('simulated decision audit failure');
          }
          audits.set(params[0], { action: params[3], details: params[6] });
          return { rows: [] };
        }
        if (query.includes('FROM approvals WHERE idempotency_key')) {
          const approval = approvals.get(params[0]);
          return { rows: approval ? [{ ...approval }] : [] };
        }
        if (query.startsWith('INSERT INTO approvals')) {
          if (!approvals.has(params[5])) approvals.set(params[5], {
            id: params[0], quality_task_id: params[1], reviewer_account_id: params[2],
            decision: params[3], rationale: params[4],
          });
          return { rows: [] };
        }
        if (query.startsWith('UPDATE quality_tasks SET status')) {
          if (state.failDecisionStatus) {
            state.failDecisionStatus = false;
            throw new Error('simulated decision status failure');
          }
          for (const task of taskRows.values()) {
            if (task.id === params[1]) task.status = params[0];
          }
          return { rows: [] };
        }
        if (query.startsWith('UPDATE jira_links SET issue_status')) {
          const link = links.get(params[1]);
          if (link) link.issue_status = params[0];
          return { rows: [] };
        }
        throw new Error(`Unexpected SQL in Phase 6 test: ${query}`);
      },
    };
  };

  api.asUser = () => ({
    async requestJira(url, options = {}) {
      const path = url.value_ ?? String(url);
      state.requests.push({ url: path, options });
      if (path.includes('/search/jql')) {
        const search = JSON.parse(options.body);
        const marker = search.jql.match(/labels = "([^"]+)"/)?.[1];
        const claim = [...claims.values()].find((item) => item.jira_marker === marker);
        assert.ok(claim);
        assert.equal(search.jql, `project = "${claim.project_key}" AND labels = "${marker}"`);
        if (marker === state.concurrentMarker && !search.reconcileIssues) {
          state.concurrentSearchCount += 1;
          if (state.concurrentSearchCount === 2) state.releaseConcurrentSearches();
          await state.concurrentSearchGate;
        }
        return {
          ok: true,
          async json() {
            const issue = state.issues.get(marker);
            return { issues: issue ? [{
              id: issue.id, key: issue.key, fields: { status: { name: 'Open' } },
            }] : [] };
          },
        };
      }
      if (path.endsWith('/issue') && options.method === 'POST') {
        state.jiraCreateCount += 1;
        const body = JSON.parse(options.body);
        assert.deepEqual(body.fields.issuetype, { id: '123' });
        const marker = body.fields.labels[0];
        assert.match(marker, /^formuvanta-[a-f0-9]{64}$/);
        const claim = [...claims.values()].find((item) => item.jira_marker === marker);
        assert.deepEqual(body.fields.project, { key: claim.project_key });
        if (state.failNextCreate) {
          state.failNextCreate = false;
          return { ok: false, status: 400 };
        }
        if (state.failNextStatus) {
          const status = state.failNextStatus;
          state.failNextStatus = 0;
          return { ok: false, status };
        }
        const issue = { id: String(10000 + state.jiraCreateCount), key: `FV-${100 + state.jiraCreateCount}` };
        state.issues.set(marker, issue);
        return { ok: true, async json() { return issue; } };
      }
      if (path.includes('/issue/FV-101') || path.includes('/issue/FV-102')) {
        return { ok: true, async json() { return { fields: { status: { name: 'In Progress' } } }; } };
      }
      throw new Error(`Unexpected Jira request: ${path}`);
    },
  });

  try {
    const request = {
      findingId, idempotencyKey, reviewerAccountId: 'reviewer-1', confirm: true,
    };
    await assert.rejects(createReviewTask(request, 'admin-1'), /simulated Forge SQL link failure/);
    assert.equal(state.jiraCreateCount, 1);
    state.setting = JSON.stringify({ projectKey: 'FV', issueTypeId: '456' });
    const recovered = await createReviewTask(request, 'admin-2');
    assert.equal(recovered.issueKey, 'FV-101');
    assert.equal(recovered.issueStatus, 'Open');
    assert.equal(state.jiraCreateCount, 1, 'retry should reconcile, not POST another Jira issue');
    assert.equal(links.get(taskId).issue_key, 'FV-101');
    assert.equal([...audits.values()].filter((row) => row.action === 'CREATE_JIRA_REVIEW').length, 1);
    await assert.rejects(
      createReviewTask({ ...request, reviewerAccountId: 'different-reviewer' }, 'admin-1'),
      /different review request/,
    );

    const refreshed = await refreshQualityTaskStatus(taskId);
    assert.deepEqual(refreshed, { issueKey: 'FV-101', issueStatus: 'In Progress' });
    assert.equal(links.get(taskId).issue_status, 'In Progress');

    const decision = {
      qualityTaskId: taskId, decision: 'CONFIRMED_FINDING',
      rationale: 'Evidence reviewed by quality.', idempotencyKey: 'decision-retry-key', confirm: true,
    };
    await assert.rejects(recordQualityDecision(decision, 'reviewer-1'), /simulated decision status failure/);
    assert.equal(taskRows.get(idempotencyKey).status, 'OPEN');
    await assert.rejects(recordQualityDecision(decision, 'reviewer-1'), /simulated decision audit failure/);
    const saved = await recordQualityDecision(decision, 'reviewer-1');
    assert.equal(saved.decision, 'CONFIRMED_FINDING');
    assert.equal(taskRows.get(idempotencyKey).status, 'COMPLETE');
    assert.equal([...audits.values()].filter((row) => row.action === 'RECORD_QUALITY_DECISION').length, 1);
    await assert.rejects(
      recordQualityDecision({ ...decision, rationale: 'A different rationale.' }, 'reviewer-1'),
      /different decision request/,
    );
    await assert.rejects(recordQualityDecision(decision, 'another-admin'), /different decision request/);

    const concurrentKey = 'quality-review-concurrent-test';
    state.setting = JSON.stringify({ projectKey: 'FV', issueTypeId: '123' });
    const concurrentMarker = `formuvanta-${createHash('sha256').update(concurrentKey).digest('hex')}`;
    state.concurrentMarker = concurrentMarker;
    state.concurrentSearchGate = new Promise((resolve) => { state.releaseConcurrentSearches = resolve; });
    const concurrentRequest = { ...request, idempotencyKey: concurrentKey };
    const results = await Promise.allSettled([
      createReviewTask(concurrentRequest, 'admin-1'),
      createReviewTask(concurrentRequest, 'admin-1'),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
    assert.equal(state.jiraCreateCount, 2, 'one concurrent request must own the creation claim');
    const concurrentTaskId = deterministicId('quality-task', concurrentKey);
    const concurrentRetry = await createReviewTask(concurrentRequest, 'admin-1');
    assert.equal(concurrentRetry.issueKey, 'FV-102');
    assert.equal(links.get(concurrentTaskId).issue_key, 'FV-102');
    assert.equal(state.jiraCreateCount, 2);

    const changedSettingsRequest = { ...request, idempotencyKey: 'quality-review-setting-change' };
    state.failNextCreate = true;
    await assert.rejects(createReviewTask(changedSettingsRequest, 'admin-1'), /Jira issue creation failed \(400\)/);
    state.setting = JSON.stringify({ projectKey: 'FV', issueTypeId: '456' });
    const retried = await createReviewTask(changedSettingsRequest, 'admin-1');
    assert.equal(retried.issueKey, 'FV-104', 'retry uses the issue type saved in the original claim');

    state.setting = JSON.stringify({ projectKey: 'FOR', issueTypeId: '123' });
    state.failLinkWrite = true;
    const reservedProjectRequest = { ...request, idempotencyKey: 'quality-review-reserved-project' };
    await assert.rejects(createReviewTask(reservedProjectRequest, 'admin-1'), /simulated Forge SQL link failure/);
    const createCount = state.jiraCreateCount;
    const reservedProjectRetry = await createReviewTask(reservedProjectRequest, 'admin-1');
    assert.equal(reservedProjectRetry.issueKey, 'FV-105');
    assert.equal(state.jiraCreateCount, createCount, 'reserved-word project retries reconcile without another issue');

    state.setting = JSON.stringify({ projectKey: 'FV', issueTypeId: '123' });
    const removableRequest = { ...request, idempotencyKey: 'rejected-review' };
    const removableTaskId = deterministicId('quality-task', removableRequest.idempotencyKey);
    state.failNextCreate = true;
    await assert.rejects(createReviewTask(removableRequest, 'admin-1'), /failed \(400\)/);
    await removePendingQualityTask(removableTaskId, true, 'admin-1');
    const countAfterRemoval = state.jiraCreateCount;
    await assert.rejects(createReviewTask(removableRequest, 'admin-1'), /removed and cannot be retried/);
    assert.equal(state.jiraCreateCount, countAfterRemoval);

    const uncertainRequest = { ...request, idempotencyKey: 'uncertain-review' };
    const uncertainTaskId = deterministicId('quality-task', uncertainRequest.idempotencyKey);
    state.failNextStatus = 503;
    await assert.rejects(createReviewTask(uncertainRequest, 'admin-1'), /failed \(503\)/);
    assert.equal(claims.get(uncertainTaskId).safe_to_remove, 0);
    await assert.rejects(removePendingQualityTask(uncertainTaskId, true, 'admin-1'), /cannot be safely removed/);
    claims.get(uncertainTaskId).expired = true;
    state.failNextCreate = true;
    await assert.rejects(createReviewTask(uncertainRequest, 'admin-1'), /failed \(400\)/);
    assert.equal(claims.get(uncertainTaskId).state, 'READY');
    await assert.rejects(removePendingQualityTask(uncertainTaskId, true, 'admin-1'), /cannot be safely removed/);
  } finally {
    sql.prepare = originalPrepare;
    api.asUser = originalAsUser;
  }
});

function deterministicId(kind, key) {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}
