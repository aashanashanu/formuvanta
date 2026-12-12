# Implementation Status

## Current phase

Repository implementation through the production distribution phase is under way. Phases 0–8 are locally implemented and Phase 7 action and shipment-scope hardening is locally verified. Phase 9 remains externally blocked by the need for a separate eligible Jira site.

## Phase 0 — Repository and platform audit

**Status:** Complete

- Repository initially contained the requirements document, README, license, and development plan; no Forge app, manifest, or package manifest existed.
- Verified Forge CLI `16.1.0` and local Node.js `24.24.0`.
- Consulted current Atlassian documentation for Jira global page, Custom UI resources, resolver, Forge SQL, migrations, and supported Forge runtimes.
- Verified the selected Forge package peer requirements, React/Atlaskit compatibility, Vite build, and a clean npm audit.
- Chose a Forge-native Jira global page, Custom UI, Forge Functions, and Forge SQL architecture; see [ARCHITECTURE.md](./ARCHITECTURE.md).
- Added repository instructions and this implementation checklist.
- Re-verified on 2026-12-10 with the pinned Node.js `24.24.0`: Forge CLI `16.1.0`, `forge lint`, `forge build`, and top-level dependency resolution pass. Current Forge runtime documentation supports `nodejs26.x`, matching the manifest. The shell's default Node.js is older than the CLI minimum, so local Forge commands must use the pinned version.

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

**Re-verified 2026-12-10:** `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` (31 tests), and `npm run build:forge` pass under the pinned Node.js `24.24.0`. The frontend linter reports two existing React effect warnings; the frontend build reports the existing `react-compiler-runtime` module-directive warning.

**Browser verification:** Development installation `https://one-atlas-xrwv.atlassian.net/jira/apps/425b3362-e215-4bbc-9b96-54d16fef5361/01fc79f7-7a11-4389-b9ed-a29c8eac69d3` loads the FormuVanta dashboard. The Jira Custom UI reports "Connected" and "FormuVanta is connected to its Forge backend," confirming `getFoundationStatus` reaches the Forge resolver. Usage analytics remains disabled per user preference.

## Phase 2 — Data model and synthetic seed

**Status:** Complete

- [x] Define 25 normalized domain tables, unique constraints, indexes, and named migrations.
- [x] Schedule migration enqueue for existing installations after minor deployments.
- [x] Add parameterized supplier, ingredient, and historical-version read functions.
- [x] Define deterministic synthetic NutriCraft fixtures and test their relationships and historical lot consumption.
- [x] Deploy development version 2.1.0; Forge logs show all 25 new migrations applied to the existing installation.
- [x] Implement an explicitly confirmed Jira-admin seed action that refuses non-demo suppliers, ingredients, or products.
- [x] Document the intentional absence of a destructive reset action; use a fresh disposable site for a clean dataset.
- [x] Verify repeatable seeding and supplier/ingredient retrieval against Forge SQL.
- [x] Verify fresh installation and repeatable seeding; no destructive reset operation is exposed in any environment.

**Checks:** `npm test` (9 tests), `npm run build`, `npm run typecheck`, `npm run lint`, and `forge build` pass under Node.js 24.24.0. Development version 3.4.0 is installed on the designated demo site. Two confirmed seed jobs completed on the original installation. After the approved uninstall/reinstall, all 26 migrations applied, the registry initially returned zero suppliers, and reseeding restored eight suppliers. The registry returned Dark Chocolate versions 1 and 2. A live SQL test exposed that a bound `LIMIT` was rejected; the query now uses a fixed safe upper bound and applies the requested limit in application code.

**Re-verified 2026-12-10:** The seven Phase 2 data/registry tests pass. Repeat seeding now explicitly asserts that both historical ingredient versions remain present and unchanged. The resolver and manifest expose no destructive reset operation.

**Demo naming follow-up:** Fictional suppliers, recipes, products, and facilities now have descriptive names. A confirmed reseed updates only exact original placeholder names at their deterministic demo IDs, preserving edited names and existing relationships; other conflicts are still reported. Deployed development v5.3.0 and production v3.2.0; production reseeding completed and the new product names were verified in Jira. Development reseeding was refused because non-demo suppliers and ingredients exist. No records were deleted. The build, Forge deploy lint, and all 48 tests pass.

**Development migration retry:** The deployment-triggered migration enqueue returned HTTP 400. Retrying schema setup from the registry completed successfully with no pending migrations.

**Constraints:** Only registry reads and the authorized synthetic seed are implemented as data access paths; domain mutation services and further repositories belong to subsequent feature phases. Forge SQL does not support foreign keys or transactions, so future services must validate relationships and authorize writes.

**Reset policy:** The app exposes no destructive demo-reset operation. This intentionally avoids deleting specification history, assessments, Jira links, or audit events; therefore there is no production reset path to invoke. The seed remains explicit, admin-authorized, repeat-safe, and refuses non-demo supplier, ingredient, or product records.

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

**Re-verified 2026-12-10:** All nine focused Phase 3 authorization, comparison, validation, and write/retry tests pass. The comparison tests preserve `CONTAINS` versus `CROSS_CONTACT`, require review for removals, and retain unresolved evidence statuses.

## Phase 4 — Deterministic impact engine

**Status:** Complete

- [x] Implement cycle-safe nested ingredient traversal and distinguish direct versus indirect paths.
- [x] Traverse recipes, products, labels, actual lot consumption, and shipments.
- [x] Apply deterministic severity and evidence-backed finding rules.
- [x] Persist immutable impact assessments, findings, evidence snapshots, and audit events with idempotency keys.
- [x] Derive expected allergens from the projected recipe formulation and compare every affected product-label version; record mismatches and unresolved formulation evidence without changing declarations.
- [x] Persist and reload typed relationship paths, finding-specific evidence references, and unresolved details with named Forge SQL migrations.
- [x] Trace both prior/proposed ingredient graphs while identifying lots only through their actual consumed ingredient versions.
- [x] Expose authenticated resolver actions to create and retrieve assessments.
- [x] Preserve `UNKNOWN`, `UNVERIFIED`, and declaration removal as unresolved review conditions rather than safety conclusions.

**Re-verified 2026-12-10:** `npm test` passes all 39 tests. Phase 4 regressions cover shared/cyclic paths, proposed-version substitution through nested recipes, typed path/evidence round-trip, expected-versus-declared label matches and mismatches across label versions, unknown formulation evidence, and no label mutation. `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run build:forge` pass. Existing two frontend effect warnings and the `react-compiler-runtime` build warning remain.

**Migration note:** Migration `004-impact-snapshots` must be applied by the next Forge deployment before these snapshot queries run in an installed site. Assessments created before this migration have no original persisted relationship paths or finding-to-evidence links, so those missing historical details cannot be reconstructed faithfully; new assessments preserve them.

## Phase 5 — Frontend and impact explorer

**Status:** Implemented and locally verified; installed-site smoke test pending site access.

- [x] Add an overview dashboard with change, product, lot, review, and severity metrics.
- [x] Add a Change Simulator for selecting previous and proposed published specifications.
- [x] Add an assessment-scoped React Flow impact graph with search, severity filters, pan/zoom, and selectable findings.
- [x] Show direct/indirect and current-formulation versus historical-production context.
- [x] Add product/label, production/shipment, evidence, and audit views.
- [x] Add Jira-admin-only, validated, append-only management for recipes/compositions, products/recipes, immutable label versions/declarations, facilities, lots/actual consumptions, shipments, and shipment-lot links.
- [x] Persist each multi-row record and its relationships as one retryable, audited operation; keep incomplete writes hidden and validate every referenced record.
- [x] Render persisted typed impact-path edges rather than implying direct relationships to downstream findings; expose path details and direct/indirect context.
- [x] Display every historical product-label version independently and preserve loading, empty, error, and retry states.
- [x] Fix Impact Explorer grid placement and compact-iframe layout; standardize app controls, focus states, form widths, and responsive audit rows.

**Checks:** `npm test` passes all 43 tests. `npm run typecheck`, `npm run build`, `npm run lint`, `npm run build:forge`, and `git diff --check` pass. Forge lint reports no issues; Oxlint retains two existing React effect warnings in `ImpactWorkspace.tsx`, and the frontend build reports the existing `react-compiler-runtime` directive warning. The test suite verifies atomic/idempotent management writes, server-input validation, historical label-version display, path-based graph edges, and persisted assessment reload.

**CSS follow-up:** The opened Jira screen showed the Impact Explorer explanation occupying the graph's first grid cell, leaving the graph in the narrow details column. The explanation now spans the layout, and the graph/details stack at the embedded iframe's compact width. The frontend build and lint pass, and all 45 tests pass; lint and build retain the previously noted warnings. The fix is deployed to development v5.2.0 and production v3.1.0.

**UI presentation refresh:** The app shell, overview, workspace navigation, and shared cards and controls have a refreshed visual treatment, with a compact layout for Jira iframes. A local browser preview with mocked Forge responses verified workspace navigation and layouts at 320, 480, 663, and 1200 pixels; a live Jira walkthrough is still required. Development v6.1.0 deployed successfully and Forge reports the development Jira installation up to date; production is unchanged. Before deployment, `npm run build` and all 49 tests passed, and deployment's Forge lint reported no issues. The build retains the existing compiler directive warning.

**Impact workspace follow-up:** The overview now offers guided links to simulation, exploration, and review. Jira review coordination presents the configured project, selected finding, and listed tasks alongside guided setup, review creation, and human decisions. Existing confirmation, retry, and safety boundaries remain. Frontend build and lint and eight focused workspace/quality tests pass, with the existing lint and build warnings. Local browser checks with mocked Forge responses covered navigation, review confirmation cancellation, creation, Jira status refresh, decisions, and 320–1200px layouts. Development v6.2.0 deployed successfully; Forge reports the development Jira installation up to date. Production is unchanged, and a live Jira walkthrough remains pending.

**Unresolved names follow-up:** New and reloaded assessments display ingredient and recipe names in unresolved details when available, while preserving the original stored details and evidence references. The build, all 49 tests, and deployment lint pass on Node.js 24.24.0. Development v6.5.0 and production v4.1.0 are deployed; Forge reports both Jira installations up to date. Live verification of the display in Jira remains pending.

**Validation note:** After both deployments, the opened Jira page loaded the new stylesheet and an existing assessment with 16 graph nodes. At an iframe width of 663px, the graph and finding details each occupy 581px and stack vertically. The page did not identify which of the two installed environments it was serving; a separate eligible site remains necessary for external-install testing.

## Phase 6 — Jira quality workflow

**Status:** Implemented and locally verified; installed-site Jira refresh/recovery smoke test pending

- [x] Add Jira project configuration and `write:jira-work` scope.
- [x] Add `read:jira-work` and refresh the cached issue status from Jira on demand.
- [x] Create ADF Jira review issues from persisted impact findings.
- [x] Require Jira administrator authorization and explicit confirmation for writes.
- [x] Persist quality tasks and Jira issue links with idempotency; protect concurrent creation with an expiring claim and reconcile retries using a stable Jira label marker and Jira's enhanced JQL search.
- [x] Retry pending Jira links from the UI using the persisted idempotency key, and repair missing creation audit/link writes without another Jira POST.
- [x] Verify decision payload identity on key reuse and make retries complete missing task-status and audit writes.
- [x] Record human decisions and audit events without release/disposition automation.
- [x] Add Quality Workflows UI for project setup, issue creation, and decisions.
- [x] Add per-task Jira status refresh, pending issue retry, and decision/audit retry controls with surfaced errors.

**Checks:** `npm test` passes all 44 tests, including concurrent same-key creation (one Jira POST), Jira-create-then-SQL-link-failure recovery without a second POST, Jira status refresh/cache update, changed-payload/idempotency-key rejection, and retry completion of status/audit writes. `npm run typecheck`, `npm run build:frontend`, and `npm run build:forge` pass under Node.js 24.24.0. Frontend lint reports the two pre-existing React effect warnings; `forge lint --non-interactive` requires approval for the major version upgrade caused by adding `read:jira-work` and exits with `MAJOR_VERSION_RULE`. The Forge package build succeeds. Existing React compiler directive build warning remains.

**External validation:** The new SQL claim migration and Jira read scope require deployment/installation upgrade before use on an existing site. No live Jira request or deployment was performed in this phase; an authenticated Jira administrator site was unavailable for this session. Jira's JQL search is eventually consistent, so retries first reconcile by the persisted request marker and only proceed after the claim expires; live-site behavior and Atlassian permission propagation remain to be smoke-tested.

**Jira review usability follow-up:** Project and reviewer searches now use Jira names, project setup selects an available non-subtask issue type, and Impact Explorer links directly to the review form. Confirmation and admin authorization remain mandatory. Issue type and project are retained on creation claims for safe retries; old project-only settings and claims retain the previous Task behavior. Focused quality/workspace tests, frontend/backend build, frontend lint, and Forge lint with the major-version rule acknowledged pass. The frontend retains its two existing effect warnings and the build's existing compiler directive warning. Development v6.0.0 was deployed, its Jira installation upgraded with `read:jira-user`, and Forge logs confirm migration `v034_add_quality_claim_issue_type` applied. Production remains unchanged. Live workflow validation is incomplete: the Jira app iframe did not load during two browser attempts. Jira may reject issue types with additional required fields.

**Jira search follow-up:** Space/project and assignee selectors now search automatically after three characters, with keyboard selection and protection against stale results. Jira's project API selects the space, and the saved project key remains the destination for issue creation. Frontend/backend build, frontend lint, six focused tests, and whitespace checks pass; the existing build and lint warnings remain. Local browser checks with mocked Forge responses covered the search threshold, stale results, selection, confirmation, issue creation, navigation, and a 320px layout. Development v6.3.0 is deployed and the Jira installation reports up to date; live workflow verification remains pending.

**Jira task links:** Existing issue keys in Tasks and decisions now link to the current Jira site and open via the Forge router; pending issues remain unlinked. Frontend/backend build, frontend lint, six focused tests, and whitespace checks pass with existing warnings. Mocked browser checks verified the URL, new-tab navigation request, pending state, and navigation-error display. Development v6.3.0 is deployed and its Jira installation reports up to date; live Jira verification remains pending. Production is unchanged.

**Jira setup layout follow-up:** Project search now occupies its own row, and search results are positioned relative to the input instead of a fixed offset. Frontend/backend build, frontend lint, all 49 tests, and whitespace checks pass with existing warnings. Mocked browser checks at 320, 480, 663, and 1200 pixels verified the result position and absence of horizontal overflow; keyboard selection and confirmed project save were also checked. Development v6.4.0 and production v4.0.0 are deployed; both Jira installations report up to date. The approved production upgrade added `read:jira-user`. Production migration completion and live Jira workflow verification remain pending; no upgrade migration logs were available immediately after installation.

**Jira reconciliation fix:** A production Jira project search initially returned key `FOR`, a reserved JQL word: a read-only Jira search returned HTTP 400 unquoted and HTTP 200 quoted. The reconciliation query now quotes project keys; focused quality tests cover a reserved-key creation and retry without a duplicate Jira POST. Four quality tests, backend type-check, frontend build, Forge build and lint, and `git diff --check` pass. Production v4.2.0 is deployed and its installation is up to date. With confirmation, the pending Sunflower Oil review was retried and linked to `FORMU-1`; Jira reports the project currently uses key `FORMU`, with `FOR` resolving to the same project. Two Dark Chocolate reviews remain pending and were not retried.

## Phase 7 — Rovo Investigator and Forge MCP

**Status:** Locally implemented and verified; prior deployed read invocation verified, live write/filter walkthrough pending

- [x] Add six hosted Rovo action handlers for profiles, comparison, simulation, reports, lot impact, and Jira review creation.
- [x] Add the FormuVanta Investigator agent prompt and six conversation starters.
- [x] Add the `rovo:mcp` tool declaration for the same six actions.
- [x] Require explicit confirmation for persistent simulations and Jira review creation; authorize issue creation against the authenticated Jira administrator and reject caller-supplied identity.
- [x] Limit assessment-scoped shipment results to shipments linked to that assessment's impacted lots and validate supplied assessment IDs.
- [x] Preserve idempotency, evidence, unknown-data, and safety boundaries across actions.
- [x] Fix missing action-input descriptions and use the authenticated Forge invocation principal for write actions.
- [x] Add `app.rovo` metadata for discovery and the January 2027 manifest requirement.
- [x] Discover the Rovo agent and invoke its ingredient profile action against synthetic data.
- [x] Discover all six MCP tools in Rovo Studio.
- [x] Invoke an MCP tool through a Rovo Studio agent.

**Checks:** `npm test` passes all 44 tests. Phase 7 regressions validate all six agent/MCP action mappings against the manifest, require confirmation/authorization for writes, and verify shipments are filtered by both impacted lot and shipment IDs. `npm run typecheck`, `npm run build:frontend`, and `npm run build:forge` pass under Node.js 24.24.0. Frontend lint reports the two pre-existing React effect warnings; `forge lint --non-interactive` reports the scope-change `MAJOR_VERSION_RULE` approval requirement from Phase 6. The frontend build retains the existing React compiler directive warning.

**Prior live verification:** Development version 4.0.0 was deployed and the Jira installation upgraded with approval, including the `write:jira-work` scope. Forge listed the installation as up to date on version 4. The Investigator invoked `getIngredientProfile` for synthetic Dark Chocolate. Rovo Studio listed all six tools; a temporary published Studio agent invoked the MCP profile tool and returned versions 1 and 2 with evidence references `NC-DEMO-SPEC-1-V1` and `NC-DEMO-SPEC-1-V2`. The temporary agent was deleted. These observations predate the current Phase 7 hardening; other MCP tools, live write authorization/confirmation, and the shipment filter have not been tested on the installed site.

## Phase 8 — Hardening and scenario testing

**Status:** Locally verified; fresh-install and external-site checks remain in Phase 9

- [x] Cover soy propagation, nested cycles, unrelated entities, unresolved declarations, and historical lots.
- [x] Verify duplicate simulations return the original assessment and reject an idempotency key reused for changed inputs.
- [x] Cover concurrent/partial Jira issue creation, Jira status refresh, decision payload conflicts, and retry completion of status/audit writes.
- [x] Verify assessment-scoped Rovo shipments exclude unrelated lots/shipments; require confirmation and enforce authorization on Rovo writes.
- [x] Verify management input/reference validation, administrator authorization, and that no demo-reset resolver or manifest action is exposed.
- [x] Cover UI loading, empty, error, and confirmation states.
- [x] Preserve regressions for expected-versus-declared label mismatches and evidence/path retention after assessment reload.
- [x] Keep unknown/unverified data unresolved and prohibit safety certification in Rovo instructions.

**Checks:** The full 44-test suite covers the listed scenarios across Phase 2–8 suites. Frontend/backend type checks, frontend production build, and Forge package build pass under Node.js 24.24.0. Frontend lint reports the existing two React effect warnings; Forge lint requires approval for the `read:jira-work` scope's major-version upgrade. `git diff --check` passes.

**Validation boundary:** Fresh-install migration execution and live write/filter behavior require an authenticated test site and are not simulated by these tests; those remain external-install checks in Phase 9.

## Phase 9 — Production distribution and external installation

**Status:** In progress

- [x] Improve Jira creation confirmation and scope quality tasks to the opened assessment. Add administrator-confirmed removal of provably unsuccessful pending requests, preserving an audit tombstone and blocking retries; uncertain and older unproven requests remain for reconciliation.
- [x] Deploy development v6.6.0 and production v4.3.0 and apply migration `v035_add_quality_claim_removal_safety` to both installations. Verify the production confirmation dialog and assessment-scoped task lists without creating an issue.
- [ ] Verify pending removal and uncertain-request recovery on an installed Jira site with suitable test requests.

**Jira review follow-up checks:** 19 targeted migration, dashboard, workspace, and quality tests pass under Node.js 24.24.0; `npm run build`, `npm run lint`, `npm run build:forge`, and `git diff --check` pass. The existing two frontend effect warnings and the build's module-directive warning remain. A local browser with a mocked Forge bridge verified Escape dismissal and compact-width layout. Both installations report up to date; Forge logs confirm v035 applied after the administrator schema retry. In production, the Cocoa Powder and Sunflower Oil assessments showed their respective issues separately, and the confirmation dialog opened and was cancelled. No issue was created or pending task removed during this check.

- [x] Replace the installation-ID-gated seed with an admin-only, explicitly confirmed seed that is refused when non-demo suppliers, ingredients, or products exist (`assertNoNonDemoData`, unit-tested). No automatic demo reset, to preserve audit/history.
- [x] Deploy to production (app version 2.0.0) and development (4.1.0).
- [x] Deploy current entity-label and registry usability changes to development (app version 4.2.0); Forge reports success and the Jira installation is up to date.
- [x] Deploy current entity-label and registry usability changes to production (app version 2.2.0); Forge reports success and the Jira installation is up to date.
- [x] Install production on the dev Jira site (installation `c207d8d8-f74b-4bdf-866c-9db970cf4eea`), run the seed there, and confirm 30 ingredients, 8 suppliers, and 5 open changes. Migrations ran on first install.
- [x] Write installation setup steps in README.
- [x] Confirm sharing is enabled for anyone in the developer console.
- [x] Record the current production installation link as a session artifact; do not commit its signed URL to source.
- [x] Deploy app v5.0.0 to development, upgrade the Jira installation with `read:jira-work`, and confirm migration `v033_create_quality_issue_creation_claims` completed in Forge logs.
- [x] Deploy app v5.1.0 to development and live-check the overview, product/label registry, and production/shipment panels. Fixed Forge SQL's unsupported subqueries in `JOIN ... ON`; all three panels now load data.
- [x] Deploy the current code to production and upgrade that installation to app v3.0.0 with `read:jira-work`; its v033 migration completed.
- [x] Deploy the Impact Explorer and responsive styling fix to development v5.2.0 and production v3.1.0; Forge reports both installations up to date.
- [x] Deploy realistic demo names to development v5.3.0 and production v3.2.0; production reseeding completed, while development reseeding was refused due to existing non-demo records.
- [x] Run and inspect a persistent Dark Chocolate v1-to-v2 assessment in development; create Jira review issue `TD-1` in the Tally Dev (`TD`) project and refresh its status from Jira.
- [x] Find FormuVanta Investigator in Rovo and successfully retrieve a Dark Chocolate profile through its read action.
- [ ] Install through the link on a separate eligible Jira site and verify seed, simulation, Jira review issue, Rovo Investigator, and all MCP tools there.
- [ ] Commit the project files.

**Checks:** 45 tests pass under Node.js 24.24.0; frontend/backend type checks, `npm run build`, and `npm run build:forge` pass. Development v5.1.0 and production v3.0.0 installations are up to date, and both v033 migrations completed. The live overview, product/label, production/shipment, simulation, Jira issue creation, Jira status refresh, and Rovo profile action were exercised. Frontend lint reports two existing React effect warnings, and the build reports a module-directive warning from `react-compiler-runtime`. The Forge account currently lists only development and production installations on `one-atlas-xrwv.atlassian.net`; a separate eligible Jira test site is not available, so separate-site and all-MCP-tool validation remain blocked.

## Remaining phases

Phase 9 requires a separate eligible Jira site for external installation and complete MCP/live-workflow verification. Development and production are deployed and sharing is enabled, but the project changes remain uncommitted. See [IMPLEMENTATION_CHECKLIST.md](./IMPLEMENTATION_CHECKLIST.md) and [plan.md](../plan.md) for remaining scope.
