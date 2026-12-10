# FormuVanta Copilot Instructions

Treat [Project_Requirement_Doccument.md](../Project_Requirement_Doccument.md) as the product and architecture specification and [plan.md](../plan.md) as the development roadmap.

## Development workflow

- Work one phase at a time. At each phase start, state the objective, files, dependencies, risks, and acceptance tests. At phase end, run relevant checks, report outcomes, update `docs/IMPLEMENTATION_STATUS.md`, and wait for approval before starting another phase.
- Inspect and preserve existing configuration before editing. Do not replace working code or introduce unrelated changes.
- Verify current Forge APIs, manifest schemas, runtime compatibility, and package compatibility against official documentation and the installed Forge CLI. Do not invent module properties or supported APIs.
- Follow `docs/ARCHITECTURE.md`; keep the app Forge-native and do not add an external backend, database, or independent MCP server without explicit approval.
- Add focused tests with domain behavior. Run the smallest relevant lint, type-check, build, and test commands after each change.
- Keep `docs/IMPLEMENTATION_STATUS.md` current and report files changed, checks run, results, and blockers.

## Product correctness and safety

- Keep impact and severity calculations deterministic and independently testable. Never use an LLM to determine impact relationships or certify food safety.
- Treat `UNKNOWN` and `UNVERIFIED` as unresolved, never safe. Preserve the differences between `CONTAINS`, `CROSS_CONTACT`, and `MAY_CONTAIN`.
- Preserve specification versions, historical assessments, actual lot consumption, decisions, and audit events.
- Never automatically remove label declarations, release or disposition production lots, or make safety certifications.
- Validate every resolver/action input server-side, check authorization for every write, use parameterized SQL, enforce tenant boundaries, and make retried mutations idempotent.
- Require explicit confirmation for Jira issue creation and quality decisions. Rovo and MCP must use application authorization and cannot bypass it.
- Test nested ingredient traversal for cycles and ensure unrelated entities are not reported as impacted.

## Forge SQL

- Use documented Forge SQL capabilities and named schema operations; do not assume table creation happens automatically, or that transactions and full foreign-key enforcement are available.
- Keep domain relationships normalized. Use JSON for preserved source material only, not as the sole representation of graph edges.
- Surface failures explicitly; do not silently default, swallow errors, or return success-shaped fallbacks.
