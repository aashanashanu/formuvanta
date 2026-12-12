# FormuVanta Architecture

## Product workflow

```mermaid
flowchart TD
    A["Register proposed ingredient version"] --> B["Compare specifications"]
    B --> C{"Meaningful change?"}
    C -->|No| D["Record comparison and evidence"]
    C -->|Yes| E["Create change event"]
    E --> F["Deterministic impact analysis"]
    F --> G["Traverse ingredient dependencies"]
    G --> H["Find recipes, products, and label findings"]
    H --> I["Trace actual lot consumption and shipments"]
    I --> J["Persist evidence-backed assessment"]
    J --> K["Explore impact in Custom UI"]
    K --> L["Rovo explains and coordinates"]
    L --> M["Authorized Jira quality review"]
    M --> N["Record decision and audit history"]
```

Impact calculation belongs to deterministic domain services. Rovo may explain persisted findings and request authorized actions, but it does not calculate the impact graph, certify safety, approve release, or override application authorization.

## Forge application

- **Atlassian product surface:** one Jira `jira:globalPage` module.
- **Frontend:** Forge Custom UI with React and TypeScript, served as a Forge static resource. Use `@forge/bridge` for resolver invocation.
- **Backend:** Forge Functions with `@forge/resolver`; keep domain logic independent of the UI.
- **Persistence:** Forge SQL (`sql` manifest module using the documented MySQL engine) through `@forge/sql`.
- **Schema changes:** ordered, named `migrationRunner` operations, invoked by the supported Forge installation/upgrade event mechanism. Do not assume adding the SQL module creates tables.
- **Migration retries:** an hourly scheduled trigger enqueues schema migration work, including on minor releases; queue concurrency is limited to one migration job per installation. A deployment can precede migration completion, so registry operations may report errors until the migration succeeds. A Jira administrator can also enqueue a retry from the registry; check Forge logs for its completion before reloading the registry.
- **Later integrations:** Jira REST API v3 through Forge backend APIs; Rovo actions and `rovo:mcp` are implemented in their planned phases.
- **No external backend, external database, or independent MCP server.**

```mermaid
flowchart LR
    User["Quality and operations users"] --> UI["Jira global page<br/>Custom UI"]
    UI --> Bridge["@forge/bridge"]
    Bridge --> Resolver["Forge Function<br/>@forge/resolver"]
    Resolver --> Domain["Domain services"]
    Domain --> SQL["Forge SQL"]
    Domain --> Jira["Jira REST API"]
    Rovo["Rovo / Atlassian MCP"] --> Actions["Authorized Forge actions"]
    Actions --> Domain
```

## Domain invariants

- Ingredient specification versions, assessments, production consumption records, and audit history are preserved; never silently overwrite historical records.
- Forge SQL isolates databases by installation and does not support foreign keys. Services must validate referenced records before writes; database indexes are not referential-integrity enforcement.
- `CONTAINS`, `CROSS_CONTACT`, and `MAY_CONTAIN` remain distinct. `UNKNOWN` and `UNVERIFIED` are not equivalent to safe.
- Historical lot impact is computed from the actual ingredient versions consumed, not the latest specification.
- Impact assessments preserve typed dependency paths, source-evidence references, and unresolved details for reload; allergen expectations are deterministically derived from the projected formulation and compared with each affected label version. Findings never modify label declarations.
- Management writes are Jira-admin-only, append-only operations. Recipes, products, label versions and declarations, facilities, lots and their actual consumptions, and shipments and their lot links are created as one idempotent audited operation; referenced records are validated and incomplete operations stay hidden.
- The impact explorer renders persisted path edges and their typed relationships. It does not draw a direct changed-ingredient edge to every downstream finding; indirect paths remain visible through their actual intermediate entities.
- Jira review creation persists a request marker and an expiring SQL claim before calling Jira, adds that marker to the issue, and reconciles it through Jira's enhanced JQL search before retrying or linking. Decision retries verify the complete idempotency payload and repeat the missing status/audit writes; cached Jira issue status is refreshed through the authenticated Jira API.
- Quality tasks are listed for the opened assessment. Administrators may remove a pending request only when its claim proves creation has never had an uncertain outcome and no issue or decision is linked. Removal retains the task and claim as an audited tombstone and prevents reuse of the request; pre-existing claims without that proof remain available for reconciliation, not removal.
- A finding may require review but cannot automatically rewrite a label, release a lot, or make a food-safety certification.
- Writes require server-side input validation, tenant-aware authorization, explicit confirmation where specified, parameterized SQL, and idempotency.
- Nested ingredient traversal must detect cycles and avoid exposing unrelated tenant data.

## Verified platform constraints

The initial repository had no Forge manifest or package manifest. The initial dependency set is now installed and validated locally; `npm audit` reports no known advisories. Root npm overrides keep vulnerable transitive Forge/Atlaskit dependencies on patched compatible versions. Current official references consulted for this phase:

- The Jira global page supports a Custom UI `resource` and resolver. Custom UI layout options are distinct from UI Kit's `render` option.
- Forge SQL uses the `sql` manifest module with the `mysql` engine and the `@forge/sql` package. Prepared statements use bound parameters.
- Forge SQL schema operations are explicit. The documented `migrationRunner` tracks named DDL operations; Atlassian recommends orchestrating them with an async event consumer for installation/upgrade.
- The Forge native runtime currently supports Node.js 22, 24, and 26. The project will explicitly choose a supported runtime and validate it with the installed Forge CLI.

References:

- [Jira global page manifest module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/)
- [Forge SQL manifest module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/sql/)
- [Execute SQL operations](https://developer.atlassian.com/platform/forge/storage-reference/sql-api/)
- [Manage database schemas](https://developer.atlassian.com/platform/forge/storage-reference/sql-api-schema/)
- [Forge Node.js runtime](https://developer.atlassian.com/platform/forge/function-reference/nodejs-runtime/)
