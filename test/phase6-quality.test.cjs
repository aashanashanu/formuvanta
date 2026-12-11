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
const { createReviewTask, recordQualityDecision, refreshQualityTaskStatus } =
  require('../src/db/repositories/quality.ts');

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
  };

  sql.prepare = (query) => {
    let params = [];
    return {
      bindParams(...values) { params = values; return this; },
      async execute() {
        if (query.includes('FROM app_settings WHERE setting_key')) return { rows: [{ setting_value: 'FV' }] };
        if (query.includes('FROM impact_findings WHERE id = ?') && query.includes('entity_type')) {
          return { rows: [{
            id: findingId, assessment_id: assessmentId, entity_type: 'PRODUCT',
            entity_id: ingredientId, severity: 'HIGH', evidence_status: 'VERIFIED',
            description: 'A deterministic impact finding.',
          }] };
        }
        if (query.includes('SELECT assessment_id FROM impact_findings')) return { rows: [{ assessment_id: assessmentId }] };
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
          const acquiring = query.includes('WHERE quality_task_id = ? AND (');
          const claim = claims.get(acquiring ? params[2] : params.at(-1));
          if (!claim) return { rows: [] };
          if (query.includes('state = ? AND claim_token = ?')) {
            claim.state = params[0];
            claim.claim_token = params[1];
          } else if (acquiring) {
            if (claim.state === 'READY') {
              claim.state = params[0];
              claim.claim_token = params[1];
            }
          } else {
            claim.state = params[0];
            claim.claim_token = params[1];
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
        const marker = body.fields.labels[0];
        assert.match(marker, /^formuvanta-[a-f0-9]{64}$/);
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
  } finally {
    sql.prepare = originalPrepare;
    api.asUser = originalAsUser;
  }
});

function deterministicId(kind, key) {
  const digest = createHash('sha256').update(`formuvanta:${kind}:${key}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}
