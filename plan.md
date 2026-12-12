# FormuVanta Development Plan

## Problem and approach

Complete FormuVanta as an installable Atlassian Forge application that turns supplier specification changes into deterministic, evidence-backed impact assessments and authorized quality reviews. The Forge application is implemented; see [IMPLEMENTATION_STATUS.md](./docs/IMPLEMENTATION_STATUS.md) for verified progress and remaining external-installation work. This roadmap includes the remaining functional and delivery gaps before the requirements can be considered complete.

The workflow diagram establishes the product's critical path: register a proposed ingredient version, compare specifications, detect a meaningful change, compute downstream effects, present evidence and impact paths, coordinate review through Rovo and Jira, then preserve decisions in the audit history. The architecture and entity diagrams constrain the implementation to Forge Custom UI, Forge Functions, Forge SQL, Jira, Rovo actions, and Forge `rovo:mcp`; no external backend or database.

Work phase by phase, verify each phase's acceptance criteria, update implementation status, and stop for approval before beginning the next phase.

## Development phases

1. **Phase 0 — Repository and platform audit**
   - Inspect the repository and preserve existing configuration.
   - Verify Forge CLI, supported runtime, manifest/module schemas, and dependency compatibility against current Forge documentation.
   - Record architecture decisions, risks, implementation status, and repository instructions.

2. **Phase 1 — Forge foundation**
   - Scaffold the Forge app with a Jira Custom UI entry point, React/TypeScript frontend, resolver/bridge, and Forge SQL configuration.
   - Establish build, lint, test, and migration workflows; render a working dashboard shell.
   - Verify the app builds, lints, deploys to development, and loads on a Jira development site.

3. **Phase 2 — Data model and synthetic seed**
   - Implement the normalized domain schema, indexes, supported migrations, repositories, and parameterized access.
   - Add deterministic, repeatable synthetic NutriCraft data.
   - Separate non-destructive first-time seeding on an empty installation from destructive reset; restrict reset to explicitly identified development/test environments.
   - Verify fresh-install initialization, repeatable seeding, production reset refusal, and preserved version history.

4. **Phase 3 — Supplier, ingredient, and specification management**
   - Build supplier and ingredient registries, immutable specification versions, allergen declarations, evidence references, and version comparison.
   - Keep `CONTAINS`, `CROSS_CONTACT`, and `MAY_CONTAIN` distinct; represent `UNKNOWN` and `UNVERIFIED` explicitly.
   - Verify comparison of previous and proposed versions without treating removed declarations as proof of safety.

5. **Phase 4 — Deterministic impact engine**
   - Implement validated change events, cycle-safe nested ingredient traversal, recipe/product/label impact, severity, evidence-backed findings, and immutable assessment snapshots.
   - Deterministically derive expected allergens from formulation evidence and compare them with each product-label version; record mismatches as review findings without changing declarations.
   - Persist and retrieve the complete assessment evidence references and relationship paths needed to reproduce historical reports.
   - Trace production lots using the actual ingredient versions consumed, then identify shipments containing affected lots.
   - Verify determinism, label agreement and mismatch cases, the soy-in-chocolate scenario, unrelated-item exclusion, persisted report fidelity, and surfaced unknown data.

6. **Phase 5 — Frontend and impact explorer**
   - Build dashboard, registries, change simulator, products/labels, production/shipments, quality workflows, and evidence/audit views.
   - Add authorized, validated management workflows for products, recipes, product-label versions/declarations, facilities, production lots/consumptions, shipments, and shipment-lot links; preserve historical records and prohibit automatic label or lot disposition changes.
   - Implement an assessment-scoped React Flow graph with persisted real dependency paths and typed relationships, search, filters, evidence detail, and direct/indirect distinctions. Do not imply direct relationships where only an indirect path exists.
   - Verify the complete primary workflow, graph fidelity after reloading an assessment, and polished loading, empty, and error states.

7. **Phase 6 — Jira quality workflow**
   - Create review issues from findings through Forge backend APIs; persist issue links and statuses.
   - Refresh and display Jira issue status from Jira rather than treating the creation-time status as current.
   - Add idempotency, authorization, explicit confirmation, reviewer assignment, decision recording, and audit events.
   - Make issue creation recoverable across partial failures between Jira and Forge SQL; reconcile retries so one idempotency key cannot create duplicate Jira issues.
   - Verify status refresh, retry/reconciliation behavior, and rejection of unauthorized or unconfirmed writes.

8. **Phase 7 — Rovo Investigator and Forge MCP**
   - Implement the six specified Rovo actions, agent instructions/starters, and structured Forge `rovo:mcp` tools using real application data.
   - Ensure lot-impact responses include only shipments linked to the selected assessment's impacted lots.
   - Keep impact calculations in deterministic domain services; require confirmation and authorization for writes.
   - Verify discovery and live invocation of all six tools, including confirmed writes and rejected unauthorized/unconfirmed writes, evidence-grounded explanations, shipment filtering, and safe handling of unknown data.

9. **Phase 8 — Hardening and scenario testing**
   - Exercise all required scenarios, including declaration removal, missing data, duplicate simulations, historical lots, shipments, cycles, duplicate Jira tasks, and unauthorized approvals.
   - Add focused regressions for expected-versus-declared label mismatches, evidence/path retention after assessment reload, unrelated shipment exclusion, Jira status refresh, and issue-creation recovery after partial failure.
   - Verify management writes validate permissions and references, and that demo reset is unavailable outside development/test.
   - Run relevant unit/integration/scenario suites, fresh-install checks, lint, type checks, and builds; resolve failures and improve diagnostic logs.

10. **Phase 9 — Production distribution and external installation**
    - Finalize Forge permissions and production configuration, deploy, enable external sharing, and produce installation documentation.
    - Test the distribution link on a separate eligible Atlassian site/admin and verify first-time synthetic seeding, the primary scenario, label findings, evidence and graph reload, Jira issue/status/decision workflows, Rovo, and all MCP tools there.
    - Confirm external installations cannot invoke the development/test reset operation.

## Important constraints and risks

- The impact graph and risk assessment must be calculated by deterministic application logic, never delegated to an LLM.
- Human reviewers retain all product safety, release, and disposition decisions; simulations must not mutate actual product status.
- Preserve immutable ingredient versions, historical assessments, actual lot consumption records, and audit history.
- Enforce tenant boundaries, authorization on every write, input validation, parameterized SQL, idempotency, and cycle protection.
- Forge SQL capabilities and current Forge module/runtime schemas must be verified before depending on them; do not assume transactions, full foreign keys, or automatic table creation.
- Rovo and MCP must be tested through actual discovery and invocation, not only manifest declarations.
- Deployment and external installation require an authenticated Atlassian account and an eligible external test site/admin; obtain credentials through secure login flows, never source code.

## Approval boundary

This is the full-project roadmap requested. Implementation should begin with Phase 0 only after plan approval; complete and report each phase, update `docs/IMPLEMENTATION_STATUS.md`, and wait for approval before proceeding to the next.
