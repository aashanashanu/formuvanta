const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

test('Phase 6 quality workflow requires Jira write scope and explicit confirmations', () => {
  const manifest = fs.readFileSync('manifest.yml', 'utf8');
  const resolver = fs.readFileSync('src/index.ts', 'utf8');
  const repository = fs.readFileSync('src/db/repositories/quality.ts', 'utf8');
  assert.match(manifest, /write:jira-work/);
  assert.match(resolver, /createQualityReviewTask/);
  assert.match(resolver, /recordQualityDecision/);
  assert.match(resolver, /configureQualityProject/);
  assert.match(repository, /Explicit confirmation is required/);
  assert.match(repository, /ON DUPLICATE KEY UPDATE id = id/);
  assert.match(repository, /jira_links/);
  assert.match(repository, /RECORD_QUALITY_DECISION/);
});

test('finding IDs are database IDs when an assessment is returned for quality review', () => {
  const repository = fs.readFileSync('src/db/repositories/impact.ts', 'utf8');
  assert.match(repository, /result\.findings\[findingIndex\]\.id = findingId/);
});
