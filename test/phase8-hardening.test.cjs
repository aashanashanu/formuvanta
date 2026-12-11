const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

test('Phase 8 scenario safeguards remain explicit in implementation', () => {
  const impact = fs.readFileSync('src/domain/impact-engine.ts', 'utf8');
  const quality = fs.readFileSync('src/db/repositories/quality.ts', 'utf8');
  const comparison = fs.readFileSync('src/domain/compare-specifications.ts', 'utf8');
  const actions = fs.readFileSync('src/actions.ts', 'utf8');
  const manifest = fs.readFileSync('manifest.yml', 'utf8');
  const resolver = fs.readFileSync('src/index.ts', 'utf8');
  for (const name of [
    'createRecipe', 'createProduct', 'createProductLabel', 'createFacility',
    'createProductionLot', 'createShipment',
  ]) {
    assert.match(resolver, new RegExp(`resolver\\.define\\('${name}'[\\s\\S]*requireJiraAdmin\\(context\\.accountId\\)`));
  }
  assert.match(impact, /cycleDetected/);
  assert.match(impact, /unresolved/);
  assert.match(impact, /nestedIngredients/);
  assert.match(quality, /Idempotency key already belongs/);
  assert.match(quality, /Explicit confirmation is required/);
  assert.match(comparison, /removedDeclarations/);
  assert.match(actions, /safetyNotice/);
  assert.match(manifest, /Never claim an ingredient or lot is safe/);
  assert.match(resolver, /resolver\.define\('recordQualityDecision'[\s\S]*recordQualityDecision\([\s\S]*await requireJiraAdmin\(context\.accountId\)/);
  assert.doesNotMatch(manifest, /resetNutricraft|resetDemo|demo-reset/i);
  assert.doesNotMatch(resolver, /resetNutricraft|resetDemo|demo-reset/i);
});

test('Phase 8 UI has loading, empty, error, and confirmation states', () => {
  const ui = fs.readFileSync('static/formuvanta/src/ImpactWorkspace.tsx', 'utf8');
  assert.match(ui, /Loading FormuVanta data/);
  assert.match(ui, /No impact assessments yet/);
  assert.match(ui, /registry-error/);
  assert.match(ui, /window\.confirm/);
});
