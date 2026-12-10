# Implementation Status

## Current phase

Phases 0–6 and 8 are implemented. Phase 7 has live Rovo and MCP read verification; broader workflow verification remains. Phase 9 is in progress.

## Phase 0 — Repository and platform audit

**Status:** Complete

- Repository initially contained the requirements document, README, license, and development plan; no Forge app, manifest, or package manifest existed.
- Verified Forge CLI `16.1.0` and local Node.js `24.24.0`.
- Consulted current Atlassian documentation for Jira global page, Custom UI resources, resolver, Forge SQL, migrations, and supported Forge runtimes.
- Verified the selected Forge package peer requirements, React/Atlaskit compatibility, Vite build, and a clean npm audit.
- Chose a Forge-native Jira global page, Custom UI, Forge Functions, and Forge SQL architecture; see [ARCHITECTURE.md](./ARCHITECTURE.md).
- Added repository instructions and this implementation checklist.

## Phase 1 — Forge foundation

**Status:** Complete

- [x] Scaffold Jira global page Custom UI app.
- [x] Configure resolver and bridge.
- [x] Configure Forge SQL and named migration mechanism.
- [x] Add app build, lint, type-check, and environment configuration.
- [x] Build the dashboard shell.
- [x] Frontend production build, backend TypeScript check, and frontend lint.
- [x] Add the reproducible Forge CLI 16.1.0 development dependency.
- [x] Add Phase 1 manifest and migration foundation tests.
- [x] Pass `forge lint` and `forge build`.
- [x] Deploy to the Forge development environment.
- [x] Install on Jira.
- [x] Verify dashboard loads in Jira and reaches its resolver.

**Checks completed:** `npm run build`, `npm test`, frontend lint, `forge lint`, `forge build`, and `forge deploy --environment development` pass under Node.js `24.24.0`. The standalone browser preview renders the dashboard and correctly reports that the Forge bridge is unavailable outside an Atlassian product context.

**Browser verification:** Development installation `https://one-atlas-xrwv.atlassian.net/jira/apps/425b3362-e215-4bbc-9b96-54d16fef5361/01fc79f7-7a11-4389-b9ed-a29c8eac69d3` loads the FormuVanta dashboard. The Jira Custom UI reports "Connected" and "FormuVanta is connected to its Forge backend," confirming `getFoundationStatus` reaches the Forge resolver. Usage analytics remains disabled per user preference.

## Phase 2 — Data model and synthetic seed

**Status:** Complete

- [x] Define 25 normalized domain tables, unique constraints, indexes, and named migrations.
- [x] Schedule migration enqueue for existing installations after minor deployments.
- [x] Add parameterized supplier, ingredient, and historical-version read functions.
- [x] Define deterministic synthetic NutriCraft fixtures and test their relationships and historical lot consumption.
- [x] Deploy development version 2.1.0; Forge logs show all 25 new migrations applied to the existing installation.
- [x] Implement an explicitly confirmed Jira-admin seed action, restricted to a designated development installation.
- [x] Document reset through uninstall and reinstall of a dedicated disposable development installation.
- [x] Verify repeatable seeding and supplier/ingredient retrieval against Forge SQL.
- [x] Verify a fresh installation and reset.

**Checks:** `npm test` (9 tests), `npm run build`, `npm run typecheck`, `npm run lint`, and `forge build` pass under Node.js 24.24.0. Development version 3.4.0 is installed on the designated demo site. Two confirmed seed jobs completed on the original installation. After the approved uninstall/reinstall, all 26 migrations applied, the registry initially returned zero suppliers, and reseeding restored eight suppliers. The registry returned Dark Chocolate versions 1 and 2. A live SQL test exposed that a bound `LIMIT` was rejected; the query now uses a fixed safe upper bound and applies the requested limit in application code.

**Constraints:** Only registry reads and the authorized synthetic seed are implemented as data access paths; domain mutation services and further repositories belong to subsequent feature phases. Forge SQL does not support foreign keys or transactions, so future services must validate relationships and authorize writes.

## Phase 3 — Supplier, ingredient, and specification management

**Status:** Complete

- [x] Add supplier, ingredient, and allergen registries with Jira-administrator-only writes.
- [x] Publish immutable specification versions with supplier context, distinct declarations, nested components, and evidence.
- [x] Compare versions deterministically, retaining unresolved information and requiring review for removed declarations.
- [x] Add idempotent publication, audit events, partial-write visibility safeguards, server-side reference validation, and cycle detection.
- [x] Add a registry UI with version profiles and comparison, plus an administrator-only migration retry.
- [x] Apply the two Phase 3 migrations to the existing development installation and verify registry creation and comparison in Jira.

**Checks:** `npm test` (18 tests), `npm run build`, `npm run lint`, and `npm run build:forge` pass under Node.js 24.24.0. Authorization rejection and failed-write retries were exercised with mocks; a separate non-administrator account and an interrupted live write were not tested. Development version 3.7.0 is deployed. In Jira, a synthetic supplier, ingredient, and two versions were created; their comparison showed a `CONTAINS` to `MAY_CONTAIN` change, an added component, source evidence, and unresolved statuses. A seeded Dark Chocolate comparison also showed added soy and missing historical supplier context.

**Constraints:** Registry lists show at most 100 records. Retry data is retained only while the registry page remains open; a failed write may remain pending and hidden if that data is discarded or lost. Version-specific context missing from historical seed data is reported as `UNKNOWN`. A development deployment may temporarily report SQL errors until migration finishes; use the administrator-only schema retry and inspect Forge logs. Synthetic Phase 3 test records remain in the disposable development installation. Previously reported npm advisories remain outside this phase.

## Phase 4 — Deterministic impact engine

**Status:** Complete

- [x] Implement cycle-safe nested ingredient traversal and distinguish direct versus indirect paths.
- [x] Traverse recipes, products, labels, actual lot consumption, and shipments.
- [x] Apply deterministic severity and evidence-backed finding rules.
- [x] Persist immutable impact assessments, findings, evidence snapshots, and audit events with idempotency keys.
- [x] Expose authenticated resolver actions to create and retrieve assessments.
- [x] Preserve `UNKNOWN`, `UNVERIFIED`, and declaration removal as unresolved review conditions rather than safety conclusions.

**Checks:** `npm test` passes 21 tests under Node.js 24.24.0. Focused Phase 4 tests cover the soy-in-chocolate scenario, nested cycles, unrelated-item exclusion, and unresolved declaration removal. `npm run typecheck`, `npm run build`, `npm run build:forge`, and Forge lint pass.

## Phase 5 — Frontend and impact explorer

**Status:** Complete

- [x] Add an overview dashboard with change, product, lot, review, and severity metrics.
- [x] Add a Change Simulator for selecting previous and proposed published specifications.
- [x] Add an assessment-scoped React Flow impact graph with search, severity filters, pan/zoom, and selectable findings.
- [x] Show direct/indirect and current-formulation versus historical-production context.
- [x] Add product/label, production/shipment, evidence, and audit views.
- [x] Preserve loading, empty, error, and confirmation states for simulation and data retrieval.

**Checks:** `npm test` passes 23 tests under Node.js 24.24.0. `npm run typecheck`, `npm run build`, frontend lint, and `npm run build:forge` pass. The frontend bundle includes `@xyflow/react`; Forge lint reports no issues.

## Phase 6 — Jira quality workflow

**Status:** Complete

- [x] Add Jira project configuration and `write:jira-work` scope.
- [x] Create ADF Jira review issues from persisted impact findings.
- [x] Require Jira administrator authorization and explicit confirmation for writes.
- [x] Persist quality tasks and Jira issue links with idempotency.
- [x] Record human decisions and audit events without release/disposition automation.
- [x] Add Quality Workflows UI for project setup, issue creation, and decisions.

**Checks:** `npm test` passes 25 tests under Node.js 24.24.0. Frontend/backend type checks, frontend build, and `npm run build:forge` pass.

## Phase 7 — Rovo Investigator and Forge MCP

**Status:** Deployed; live Rovo and MCP read invocation verified

- [x] Add six hosted Rovo action handlers for profiles, comparison, simulation, reports, lot impact, and Jira review creation.
- [x] Add the FormuVanta Investigator agent prompt and six conversation starters.
- [x] Add the `rovo:mcp` tool declaration for the same six actions.
- [x] Add confirmation, application authorization, idempotency, evidence, and safety boundaries to write/read actions.
- [x] Fix missing action-input descriptions and use the authenticated Forge invocation principal for write actions.
- [x] Add `app.rovo` metadata for discovery and the January 2027 manifest requirement.
- [x] Discover the Rovo agent and invoke its ingredient profile action against synthetic data.
- [x] Discover all six MCP tools in Rovo Studio.
- [x] Invoke an MCP tool through a Rovo Studio agent.

**Checks:** `npm test` passes 31 tests, frontend/backend type checks and application build pass, and Forge CLI 16.1.0 builds the app successfully under Node.js 24.24.0. Forge lint passes with the major-version rule acknowledged; frontend lint reports two existing React effect warnings. The misleading `MANIFEST_INVALID_RULE` was caused by missing descriptions on several action inputs, not an unsupported action module.

**Live verification:** Development version 4.0.0 was deployed and the Jira installation upgraded with approval, including the `write:jira-work` scope. Forge lists the installation as up to date on version 4. The Investigator invoked `getIngredientProfile` for the synthetic Dark Chocolate ingredient. Rovo Studio listed all six FormuVanta tools; a temporary published Studio agent invoked the MCP-exposed ingredient profile tool and returned versions 1 and 2 with evidence references `NC-DEMO-SPEC-1-V1` and `NC-DEMO-SPEC-1-V2`. The temporary agent was deleted. Other MCP tools and live write authorization/confirmation were not tested in this verification.

## Phase 8 — Hardening and scenario testing

**Status:** Complete

- [x] Cover soy propagation, nested cycles, unrelated entities, unresolved declarations, and historical lots.
- [x] Cover idempotent retries and explicit confirmation safeguards.
- [x] Cover UI loading, empty, error, and confirmation states.
- [x] Add Phase 7 manifest and action boundary tests.
- [x] Keep unknown/unverified data unresolved and prohibit safety certification in Rovo instructions.

**Checks:** 29 tests pass under Node.js 24.24.0; frontend/backend type checks and the full build pass.

## Phase 9 — Production distribution and external installation

**Status:** In progress

- [x] Replace the installation-ID-gated seed with an admin-only, explicitly confirmed seed that is refused when non-demo suppliers, ingredients, or products exist (`assertNoNonDemoData`, unit-tested). No automatic demo reset, to preserve audit/history.
- [x] Deploy to production (app version 2.0.0) and development (4.1.0).
- [x] Install production on the dev Jira site (installation `c207d8d8-f74b-4bdf-866c-9db970cf4eea`), run the seed there, and confirm 30 ingredients, 8 suppliers, and 5 open changes. Migrations ran on first install.
- [x] Write judge setup steps in README.
- [ ] Enable sharing (Distribution → Sharing) in the developer console and record the installation link.
- [ ] Install through the link on a separate eligible Jira site and verify seed, simulation, Jira review issue, Rovo Investigator, and all MCP tools there.
- [ ] Commit the project files.

**Checks:** 31 tests pass; frontend/backend type checks, lint and build pass. The first production page load is slow (up to about a minute).

## Remaining phases
Phases 6–8 are implemented. Phase 7 live Rovo and MCP read invocation is verified; broader workflow verification remains. Phase 9 is in progress and Phase 10 remains pending. See [IMPLEMENTATION_CHECKLIST.md](./IMPLEMENTATION_CHECKLIST.md) and [plan.md](../plan.md) for phase scope and acceptance goals.
