const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const repositoryRoot = path.resolve(__dirname, '..');

test('manifest registers the Jira Custom UI and Forge SQL foundation', () => {
  const manifest = fs.readFileSync(
    path.join(repositoryRoot, 'manifest.yml'),
    'utf8',
  );

  assert.match(manifest, /jira:globalPage:/);
  assert.match(manifest, /resource: formuvanta-ui/);
  assert.match(manifest, /resolver:\s*\n\s*function: main-resolver/);
  assert.match(manifest, /sql:\s*\n\s*- key: main\s*\n\s*engine: mysql/);
});

test('named app-settings migration is parameter-free and repeat-safe', () => {
  const migration = fs.readFileSync(
    path.join(repositoryRoot, 'src/db/migrations/001-app-settings.ts'),
    'utf8',
  );

  assert.match(migration, /CREATE TABLE IF NOT EXISTS app_settings/);
  assert.match(migration, /setting_key VARCHAR\(100\) NOT NULL PRIMARY KEY/);
  assert.match(migration, /setting_value TEXT NOT NULL/);
});
