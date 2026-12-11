const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

test('Phase 5 workspace exposes simulator, scoped graph, and operational views', () => {
  const workspace = fs.readFileSync('static/formuvanta/src/ImpactWorkspace.tsx', 'utf8');
  assert.match(workspace, /Change Simulator/);
  assert.match(workspace, /ASSESSMENT-SCOPED GRAPH/);
  assert.match(workspace, /Search<input/);
  assert.match(workspace, /Products & Labels/);
  assert.match(workspace, /Historical lot impact/);
  assert.match(workspace, /Evidence & Audit/);
  assert.match(workspace, /ReactFlow/);
  assert.match(workspace, /No assessment selected/);
  assert.match(workspace, /did not change production or label status/);
  assert.match(workspace, /Manage Records/);
  assert.match(workspace, /Each arrow is a persisted direct relationship/);
  assert.match(workspace, /labelVersion/);
  assert.match(fs.readFileSync('static/formuvanta/src/Management.tsx', 'utf8'), /Record lot and actual consumption/);
  assert.match(fs.readFileSync('src/domain/impact-graph.ts', 'utf8'), /path\.edges\.slice\(0, terminalIndex \+ 1\)/);
});

test('Phase 5 backend exposes dashboard and operational resolvers', () => {
  const resolver = fs.readFileSync('src/index.ts', 'utf8');
  const repository = fs.readFileSync('src/db/repositories/ui.ts', 'utf8');
  assert.match(resolver, /getDashboard/);
  assert.match(resolver, /listProductsAndLabels/);
  assert.match(resolver, /listProductionAndShipments/);
  assert.match(resolver, /listAudit/);
  assert.match(resolver, /getManagementCatalog/);
  for (const action of ['createRecipe', 'createProduct', 'createProductLabel', 'createFacility', 'createProductionLot', 'createShipment']) {
    assert.match(resolver, new RegExp(`resolver\\.define\\('${action}'.*requireJiraAdmin`, 's'));
  }
  assert.match(repository, /SELECT COUNT\(\*\)/);
  assert.match(repository, /production_lots/);
  assert.match(repository, /shipment_lots/);
});
