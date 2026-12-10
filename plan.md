# FormuVanta Development Plan

## Problem and approach

Build FormuVanta as an installable Atlassian Forge application that turns supplier specification changes into deterministic, evidence-backed impact assessments and authorized quality reviews. The repository currently contains the requirements document, README, and license, but no application implementation.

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
   - Add deterministic, repeatable synthetic NutriCraft data and a development/test-only reset.
   - Verify fresh-install initialization, repeatable seeding, and preserved version history.

4. **Phase 3 — Supplier, ingredient, and specification management**
   - Build supplier and ingredient registries, immutable specification versions, allergen declarations, evidence references, and version comparison.
   - Keep `CONTAINS`, `CROSS_CONTACT`, and `MAY_CONTAIN` distinct; represent `UNKNOWN` and `UNVERIFIED` explicitly.
   - Verify comparison of previous and proposed versions without treating removed declarations as proof of safety.

5. **Phase 4 — Deterministic impact engine**
   - Implement validated change events, cycle-safe nested ingredient traversal, recipe/product/label impact, severity, evidence-backed findings, and immutable assessment snapshots.
   - Trace production lots using the actual ingredient versions consumed, then identify shipments containing affected lots.
   - Verify determinism, the soy-in-chocolate scenario, unrelated-item exclusion, and surfaced unknown data.

6. **Phase 5 — Frontend and impact explorer**
   - Build dashboard, registries, change simulator, products/labels, production/shipments, quality workflows, and evidence/audit views.
   - Implement an assessment-scoped React Flow graph with search, filters, impact paths, evidence detail, and direct/indirect distinctions.
   - Verify the complete primary workflow and polished loading, empty, and error states.

7. **Phase 6 — Jira quality workflow**
   - Create review issues from findings through Forge backend APIs; persist issue links and statuses.
   - Add idempotency, authorization, explicit confirmation, reviewer assignment, decision recording, and audit events.
   - Verify retries do not duplicate issues and unauthorized or unconfirmed writes are rejected.

8. **Phase 7 — Rovo Investigator and Forge MCP**
   - Implement the six specified Rovo actions, agent instructions/starters, and structured Forge `rovo:mcp` tools using real application data.
   - Keep impact calculations in deterministic domain services; require confirmation and authorization for writes.
   - Verify action/tool discovery and invocation, evidence-grounded explanations, and safe handling of unknown data.

9. **Phase 8 — Hardening and scenario testing**
   - Exercise all required scenarios, including declaration removal, missing data, duplicate simulations, historical lots, shipments, cycles, duplicate Jira tasks, and unauthorized approvals.
   - Run relevant unit/integration/scenario suites, fresh-install checks, lint, type checks, and builds; resolve failures and improve diagnostic logs.

10. **Phase 9 — Production distribution and external installation**
    - Finalize Forge permissions and production configuration, deploy, enable external sharing, and produce judge installation instructions.
    - Test the distribution link on a separate eligible Atlassian site/admin and verify the app, seed data, Jira, and Rovo/MCP workflows there.

11. **Phase 10 — Submission and presentation**
    - Complete README and judge setup/configuration documentation, submission materials, screenshots, and architecture diagram.
    - Record and publish a public demonstration under five minutes showing the full primary scenario and Atlassian integrations.
    - Verify all required submission fields and deliverables are complete.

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
