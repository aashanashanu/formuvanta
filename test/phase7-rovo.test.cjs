const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire, registerHooks } = require('node:module');
const test = require('node:test');

const forgeRequire = createRequire(require.resolve('@forge/cli/package.json'));
const yaml = forgeRequire('yaml');

test('Rovo agent and MCP expose the six required actions', () => {
  const manifest = fs.readFileSync('manifest.yml', 'utf8');
  const parsed = yaml.parse(manifest);
  const required = [
    'getIngredientProfile', 'compareSpecifications', 'simulateChange',
    'getImpactReport', 'getLotImpact', 'createReviewTask',
  ];
  required.forEach((action) => assert.match(manifest, new RegExp(action)));
  assert.match(manifest, /rovo:agent:/);
  assert.match(manifest, /rovo:mcp:/);
  assert.match(manifest, /FormuVanta Investigator/);
  assert.match(manifest, /Simulate adding soy to Dark Chocolate/);
  assert.deepEqual(parsed.modules['rovo:agent'][0].actions, required);
  assert.deepEqual(parsed.modules['rovo:mcp'][0].tools, required);
});

test('actions satisfy the installed Forge schema and lot impact accepts an omitted assessment', () => {
  const Ajv = forgeRequire('ajv');
  const addFormats = forgeRequire('ajv-formats');
  const schema = forgeRequire('@forge/manifest/schema.json');
  const manifest = yaml.parse(fs.readFileSync('manifest.yml', 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile({
    ...schema.definitions.ModuleSchema.properties.action,
    definitions: schema.definitions,
  });

  assert.ok(validate(manifest.modules.action), JSON.stringify(validate.errors, null, 2));
  assert.equal(manifest.modules.action.find((action) => action.key === 'getLotImpact')
    .inputs.assessmentId.required, false);
  assert.equal(manifest.modules.action.find((action) => action.key === 'simulateChange')
    .inputs.confirm.required, true);
});

test('Rovo action handlers preserve authorization and safety boundaries', () => {
  const actions = fs.readFileSync('src/actions.ts', 'utf8');
  assert.match(actions, /requireJiraAdmin/);
  assert.match(actions, /explicit confirm=true/);
  assert.match(actions, /safetyNotice/);
  assert.match(actions, /actual consumed ingredient versions/);
  assert.match(actions, /shipmentIds\.has\(shipment\.id\)/);
});

test('write actions use the authenticated Forge principal, never payload identity', async () => {
  const stubs = {
    './domain/compare-specifications': 'export const compareSpecifications = () => {};',
    './authorization': 'export const requireJiraAdmin = async (actor) => { if (actor !== "actual-admin") throw new Error("administrator permission required"); return actor; };',
    './db/repositories/impact': 'export const createImpactAssessment = async (_, actor) => actor; export const listImpactAssessment = async () => globalThis.__phase7Assessment;',
    './db/repositories/specifications': 'export const getSpecification = () => {};',
    './db/repositories/ui': 'export const listProductionAndShipments = async () => globalThis.__phase7ProductionRows;',
    './db/repositories/quality': 'export const createReviewTask = async (_, actor) => actor;',
    './db/repositories/registry': 'export const validateUuid = () => {};',
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (Object.hasOwn(stubs, specifier)) {
        return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { actionSimulateChange, actionCreateReviewTask, actionGetLotImpact } = require('../src/actions.ts');
    const spoofed = { accountId: 'spoofed', context: { accountId: 'spoofed' } };
    const simulation = {
      ...spoofed, ingredientId: 'ingredient', previousVersionId: 'old',
      proposedVersionId: 'new', idempotencyKey: 'key', confirm: true,
    };
    const review = {
      ...spoofed, findingId: 'finding', reviewerAccountId: 'reviewer',
      idempotencyKey: 'key', confirm: true,
    };
    const context = { principal: { accountId: 'actual-user' } };
    const adminContext = { principal: { accountId: 'actual-admin' } };
    assert.equal(await actionSimulateChange(simulation, context), 'actual-user');
    assert.equal(await actionCreateReviewTask(review, adminContext), 'actual-admin');
    await assert.rejects(actionSimulateChange(simulation), /authenticated account/);
    await assert.rejects(actionSimulateChange({ ...simulation, confirm: false }, context), /Explicit confirmation/);
    await assert.rejects(actionCreateReviewTask(review, context), /administrator permission required/);
    await assert.rejects(actionCreateReviewTask({ ...review, confirm: false }, adminContext), /explicit confirm=true/);
    await assert.rejects(actionCreateReviewTask(review, { principal: {} }), /authenticated account/);

    globalThis.__phase7Assessment = { impactedLotIds: ['lot-1'], impactedShipmentIds: ['shipment-1'] };
    globalThis.__phase7ProductionRows = [
      {
        lotId: 'lot-1', shipmentIds: ['shipment-1', 'shipment-2'],
        shipmentReferences: ['SHIP-IMPACTED', 'SHIP-NOT-IN-ASSESSMENT'],
      },
      {
        lotId: 'lot-2', shipmentIds: ['shipment-3'],
        shipmentReferences: ['SHIP-UNRELATED'],
      },
    ];
    const impact = await actionGetLotImpact({ assessmentId: '00000000-0000-4000-8000-000000000001' });
    assert.deepEqual(impact.lots.map((lot) => lot.lotId), ['lot-1']);
    assert.deepEqual(impact.shipments, ['SHIP-IMPACTED']);
    assert.deepEqual(impact.shipmentIds, ['shipment-1']);
    await assert.rejects(actionGetLotImpact({ assessmentId: 7 }), /must be a UUID/);
  } finally {
    delete globalThis.__phase7Assessment;
    delete globalThis.__phase7ProductionRows;
    hooks.deregister();
  }
});
