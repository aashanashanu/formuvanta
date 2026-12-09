# FormuVanta — End-to-End Project Requirements & Development Blueprint

**Product name:** FormuVanta  
**Product category:** Apps for Specialized Industries  
**Hackathon:** Atlassian Codegeist 2026  
**Target bonus prizes:** Best Agents + Best app with Atlassian MCP  
**Deadline:** December 22, 2026, 12:00 PM Pacific

**Tagline:** One ingredient changes. Every consequence becomes visible.

**Product description:** FormuVanta is an AI-powered ingredient and formulation change intelligence platform for food manufacturers. It detects supplier specification changes, traces their effects across nested ingredients, recipes, products, labels, production lots and shipments, and coordinates evidence-backed quality reviews through Jira and Rovo.

---

# 1. Hackathon objectives and non-negotiable requirements

The application MUST:

1. Be built using Atlassian Forge.
2. Integrate with at least one Atlassian product or platform capability. FormuVanta will integrate with Jira and Rovo.
3. Be a working, installable application, not a static prototype.
4. Support installation by judges through a Forge distribution installation link.
5. Include a publicly accessible YouTube demonstration video under five minutes.
6. Include complete installation and configuration instructions for judges.
7. Demonstrate meaningful use of Forge and Atlassian capabilities.
8. Be original work owned by the entrant, with third-party licenses respected.

Target prizes:

- Specialized Industries category.
- Best Agents: implement a Rovo agent using the supported Forge Rovo modules.
- Best Atlassian MCP: expose useful FormuVanta operations through `rovo:mcp`.

Judging dimensions to optimize:

- Technological implementation.
- Product design and completeness.
- Real-world impact.
- Innovation.
- Presentation and demonstration quality.

Do not optimize for the number of screens or lines of code. Optimize for a complete, credible, working business workflow.

# 2. Problem statement

Food manufacturers depend on supplier specifications to understand the ingredients used in their products.

When a supplier changes an ingredient specification, the manufacturer must understand the downstream consequences.

For example:

A chocolate supplier changes its specification and adds a soy declaration.

That change may affect:
- The chocolate ingredient.
- Nested ingredients containing that chocolate.
- Recipes using the ingredient.
- Finished food products.
- Product allergen labels.
- Existing production lots.
- Shipments containing those lots.
- Quality review and disposition decisions.

Today, these relationships may be spread across spreadsheets, supplier documents, product databases and quality workflows.

FormuVanta creates a connected dependency model and calculates the impact of each change.

**Core promise:** A specification change should trigger a traceable impact assessment, not a manual search across disconnected records.

# 3. Primary users

1. Quality Assurance Manager
   - Reviews allergen and formulation changes.
   - Assigns reviews.
   - Records quality decisions.

2. Supplier Quality Specialist
   - Maintains supplier specifications.
   - Compares specification versions.
   - Investigates supplier changes.

3. Product Development / Formulation Engineer
   - Understands recipe and ingredient dependencies.
   - Reviews formulation impacts.

4. Manufacturing Operations Manager
   - Investigates affected production lots.
   - Reviews shipment exposure.

5. Quality Auditor
   - Examines evidence, historical changes and approvals.

# 4. End-to-end product workflow

```mermaid
flowchart TD
    A["Supplier specification received"] --> B["Register new ingredient version"]
    B --> C["Compare previous and proposed versions"]
    C --> D{"Meaningful change detected?"}
    D -->|No| E["Record comparison and evidence"]
    D -->|Yes| F["Create change event"]
    F --> G["Run deterministic impact engine"]
    G --> H["Traverse ingredient dependency graph"]
    H --> I["Find affected recipes and products"]
    I --> J["Compare product label declarations"]
    J --> K["Find historical production lots"]
    K --> L["Find shipments containing affected lots"]
    L --> M["Generate impact assessment"]
    M --> N["Display interactive impact graph"]
    N --> O["Rovo Investigator explains findings"]
    O --> P["Create Jira quality review tasks"]
    P --> Q["Authorized QA review"]
    Q --> R["Record decision and evidence"]
    R --> S["Audit history updated"]
```

Important: Rovo explains and coordinates. The deterministic application logic calculates the impact. Only authorized human reviewers make quality disposition decisions.

# 5. System architecture

Use a Forge-native architecture. Do not create a separate AWS backend, external database or independent MCP server.

```mermaid
flowchart TB
    USER["Quality / Supplier / Manufacturing Users"]
    JUDGE["Hackathon Judges"]

    subgraph ATL["Atlassian Cloud"]
        JIRA["Jira"]
        ROVO["Rovo Investigator"]
        MCP["Atlassian MCP Server"]
    end

    subgraph FORGE["FormuVanta — Forge Application"]
        UI["Forge Custom UI<br/>React + TypeScript + Atlaskit"]
        BRIDGE["@forge/bridge"]
        RES["Forge Functions<br/>Resolvers + Domain Services"]
        ENGINE["Change Intelligence Engine"]
        GRAPH["Dependency Graph Engine"]
        JIRAAPI["Jira Integration"]
        ACTIONS["Rovo Actions"]
        AUDIT["Evidence + Audit Service"]
        SQL[("Forge SQL")]
    end

    USER --> UI
    JUDGE --> UI
    UI --> BRIDGE
    BRIDGE --> RES
    RES --> ENGINE
    RES --> GRAPH
    RES --> SQL
    ENGINE --> GRAPH
    ENGINE --> AUDIT
    RES --> JIRAAPI
    JIRAAPI --> JIRA
    ROVO --> ACTIONS
    MCP --> ACTIONS
    ACTIONS --> RES
    ROVO <--> JIRA
```

## Approved technology choices

| Layer | Technology |
|---|---|
| Platform | Atlassian Forge |
| Frontend | React + TypeScript |
| UI | Atlaskit + custom components |
| Graph | `@xyflow/react` |
| Frontend bridge | `@forge/bridge` |
| Backend | Forge Functions |
| API routing | `@forge/resolver` |
| Database | Forge SQL |
| Validation | Zod |
| Atlassian integration | Jira REST API v3 |
| AI assistant | Rovo Agent |
| MCP | Forge `rovo:mcp` |
| Tests | Vitest/Jest-compatible unit tests and integration tests |

Use only currently supported Forge modules and APIs. Verify module schemas and runtime compatibility using the installed Forge CLI and current official documentation before implementing.

# 6. Functional modules

## Module A — Overview Dashboard

Purpose: Show the current state of ingredient-change intelligence.

Required widgets:
- Total ingredients.
- Active suppliers.
- Open specification changes.
- Affected products.
- Production lots requiring investigation.
- Pending quality reviews.
- Recent changes.
- High-severity findings.

Actions:
- Open a change event.
- Start a change simulation.
- Review pending tasks.
- Open the impact graph.

## Module B — Supplier and Ingredient Registry

Manage:
- Suppliers.
- Ingredients.
- Ingredient categories.
- Supplier reference numbers.
- Ingredient versions.
- Specification documents.
- Effective dates.
- Allergen declarations.
- Nested ingredients.

Each ingredient must support immutable specification versions.

Never overwrite the historical specification. A new specification creates a new version.

## Module C — Specification Comparison

Compare two ingredient versions.

Detect:
- Added allergens.
- Removed allergens.
- Changed allergen declaration types.
- New or removed sub-ingredients.
- Changed formulation text.
- Changed supplier information.
- Missing or incomplete declarations.

Supported declaration types:
- CONTAINS
- CROSS_CONTACT
- MAY_CONTAIN

Supported evidence statuses:
- CONFIRMED
- DECLARED
- UNKNOWN
- UNVERIFIED

Output:
- Before/after comparison.
- Change summary.
- Evidence references.
- Confidence or verification status.
- Whether human review is required.

Do not interpret a removed allergen declaration as proof that the ingredient is allergen-free.

## Module D — Change Intelligence Engine

This is the core intellectual property and main differentiator of FormuVanta.

Input:
- Ingredient ID.
- Previous specification version.
- Proposed specification version.
- Source evidence.

Processing:
1. Validate the ingredient and versions.
2. Compare the specifications.
3. Create a change event.
4. Identify direct ingredient dependencies.
5. Traverse nested ingredient dependencies.
6. Identify affected recipes.
7. Identify affected products.
8. Identify affected product labels.
9. Compare expected and declared allergens.
10. Identify affected production lots using actual consumed ingredient versions.
11. Identify affected shipments.
12. Calculate severity and review requirements.
13. Generate evidence-backed findings.
14. Persist an immutable assessment snapshot.

The engine must be deterministic and independently testable.

Never rely on an LLM to determine the actual impact graph.

## Module E — Interactive Impact Explorer

Use React Flow (`@xyflow/react`).

Node types:
- Supplier
- Ingredient
- Ingredient Version
- Recipe
- Product
- Product Label
- Production Lot
- Shipment

Edge types:
- SUPPLIES
- CONTAINS
- USED_IN
- PRODUCES
- HAS_LABEL
- CONSUMED_IN
- SHIPPED_IN

Features:
- Pan and zoom.
- Search.
- Severity filtering.
- Highlight impact paths.
- Select a node and open detail panel.
- Show evidence for each finding.
- Compare previous and proposed states.
- Distinguish direct and indirect impact.
- Separate current formulation impact from historical production impact.

Do not render the entire database. Render the graph relevant to the selected impact assessment.

## Module F — Change Simulator

Allow the user to select an ingredient and proposed version, then simulate the impact.

Display:
- Specification changes.
- Added and removed allergen declarations.
- Affected ingredients.
- Affected recipes.
- Affected products.
- Label discrepancies.
- Affected production lots.
- Shipment exposure.
- Unknown or unverified evidence.
- Recommended quality review tasks.

Simulation is analysis only. It must not release or block actual products automatically.

## Module G — Products and Labels

Manage:
- Products.
- Recipes.
- Recipe ingredient relationships.
- Product-label versions.
- Declared allergens.
- Expected allergen declarations.

Show mismatches between formulation evidence and label declarations.

A label mismatch should create a review finding, not automatically rewrite or publish a label.

## Module H — Production and Shipment Traceability

Manage:
- Facilities.
- Production lots.
- Ingredient consumption records.
- Actual consumed ingredient versions.
- Supplier lot codes.
- Shipments.
- Shipment-to-lot relationships.

Critical requirement: Historical lots must be evaluated against the actual ingredient version consumed, not the latest specification version.

## Module I — Quality Workflow and Jira

Jira is the quality-workflow coordination layer.

Required functionality:
- Create a Jira review task from an impact finding.
- Include ingredient, change event and assessment identifiers.
- Include affected product and lot information.
- Include evidence references.
- Assign a reviewer.
- Track Jira issue key and status.
- Record review decisions in FormuVanta.
- Maintain an audit trail.

Use Jira REST API v3 through Forge backend APIs.

Do not create duplicate Jira tasks when an action is retried.

Require explicit confirmation and authorization before creating Jira issues or recording approvals.

## Module J — Evidence and Audit

Every assessment and finding should be traceable.

Record:
- Source specification version.
- Previous and proposed values.
- Source evidence.
- Calculation result.
- Impacted entities.
- Reviewer.
- Review decision.
- Timestamp.
- Jira task reference.
- Audit event.

Do not silently rewrite historical assessments or approvals.

# 7. Rovo Investigator

Create a Rovo agent named:

**FormuVanta Investigator**

Description:
An AI assistant that investigates supplier specification changes, explains downstream ingredient and product impacts, retrieves evidence and coordinates quality reviews.

The agent must use real application data through actions.

Required conversation starters:
- Which products are affected by the latest supplier change?
- Simulate adding soy to Dark Chocolate.
- Which production lots may be affected?
- Explain why Chocolate Cookies requires a quality review.
- Which quality approvals are outstanding?
- Show the evidence behind this impact assessment.

## Required Rovo actions

| Action | Purpose |
|---|---|
| getIngredientProfile | Retrieve ingredient details and version history |
| compareSpecifications | Compare two specification versions |
| simulateChange | Calculate downstream impact |
| getImpactReport | Retrieve an assessment |
| getLotImpact | Retrieve production lot and shipment impact |
| createReviewTask | Create a Jira review task after confirmation |

Rovo must:
- Explain direct versus indirect impact.
- Reference evidence.
- Distinguish declaration types.
- Identify unknown data.
- Ask for confirmation before write operations.
- Never fabricate data.
- Never certify food safety.
- Never approve product release.

# 8. Atlassian MCP

Implement the Forge `rovo:mcp` module.

Expose the same useful domain actions through the Atlassian MCP server.

Requirements:
- Meaningful tool descriptions.
- Valid input and output schemas.
- Structured JSON responses.
- Read-only operations wherever possible.
- Explicit confirmation for mutations.
- Authorization checks.
- Idempotency for writes.
- Useful error responses.

The MCP integration must be tested through actual Rovo/MCP tool discovery and invocation. A manifest declaration alone is not sufficient.

Do not build a separate external MCP server.

# 9. Data model

Implement these domain entities.

```mermaid
erDiagram
    SUPPLIER ||--o{ INGREDIENT : supplies
    INGREDIENT ||--o{ INGREDIENT_VERSION : has
    INGREDIENT_VERSION ||--o{ VERSION_ALLERGEN : declares
    ALLERGEN ||--o{ VERSION_ALLERGEN : classified_as
    INGREDIENT_VERSION ||--o{ INGREDIENT_COMPONENT : contains
    INGREDIENT ||--o{ INGREDIENT_COMPONENT : nested_component

    RECIPE ||--o{ RECIPE_INGREDIENT : uses
    INGREDIENT_VERSION ||--o{ RECIPE_INGREDIENT : specified_version
    RECIPE ||--o{ PRODUCT_RECIPE : produces
    PRODUCT ||--o{ PRODUCT_RECIPE : composed_from
    PRODUCT ||--o{ PRODUCT_LABEL : has
    PRODUCT_LABEL ||--o{ LABEL_ALLERGEN : declares

    FACILITY ||--o{ PRODUCTION_LOT : manufactures
    PRODUCTION_LOT ||--o{ LOT_CONSUMPTION : consumes
    INGREDIENT_VERSION ||--o{ LOT_CONSUMPTION : actual_version
    PRODUCTION_LOT ||--o{ SHIPMENT_LOT : included_in
    SHIPMENT ||--o{ SHIPMENT_LOT : contains

    INGREDIENT ||--o{ CHANGE_EVENT : changed
    CHANGE_EVENT ||--o{ IMPACT_ASSESSMENT : assessed_by
    IMPACT_ASSESSMENT ||--o{ IMPACT_FINDING : contains
    IMPACT_FINDING ||--o{ QUALITY_TASK : reviewed_by
    QUALITY_TASK ||--o{ APPROVAL : records
    IMPACT_ASSESSMENT ||--o{ EVIDENCE_DOCUMENT : supported_by
    IMPACT_ASSESSMENT ||--o{ AUDIT_EVENT : audited_by
```

Required tables:

1. suppliers
2. ingredients
3. ingredient_versions
4. allergens
5. version_allergens
6. ingredient_components
7. recipes
8. recipe_ingredients
9. products
10. product_recipes
11. product_labels
12. label_allergens
13. facilities
14. production_lots
15. lot_consumptions
16. shipments
17. shipment_lots
18. change_events
19. impact_assessments
20. impact_findings
21. evidence_documents
22. quality_tasks
23. approvals
24. jira_links
25. audit_events

Use UUIDs, indexes, appropriate uniqueness constraints and parameterized SQL.

Important Forge SQL implementation constraints:
- Do not assume full foreign-key or transaction support.
- Enforce referential integrity in application services.
- Use idempotency keys for mutations.
- Use explicit workflow states.
- Implement supported schema migrations and verify fresh-install initialization.
- Do not assume adding a SQL module automatically creates tables.

Use a normalized `ingredient_components` relationship for nested ingredient traversal. JSON may preserve original source text, but must not be the sole source of graph relationships.

# 10. Synthetic demonstration dataset

Use a fictional food manufacturer:

**NutriCraft Foods**

Create a deterministic and repeatable synthetic dataset.

Suggested seed:
- 8 suppliers.
- 30 ingredients.
- 40 ingredient versions.
- 9 allergen categories.
- 15 recipes.
- 20 finished products.
- 20 product labels.
- 3 manufacturing facilities.
- 30 production lots.
- 15 shipments.
- 5 specification change scenarios.

Use synthetic data only. Do not depend on live supplier systems, external food databases or external regulatory data for the hackathon MVP.

Primary demo scenario:

A supplier changes the Dark Chocolate specification and adds a soy declaration.

The system must show:
1. Previous versus proposed specification.
2. Detected allergen change.
3. Nested ingredient dependencies.
4. Affected recipes.
5. Affected finished products.
6. Label discrepancies.
7. Affected production lots.
8. Shipment exposure.
9. Evidence-backed impact assessment.
10. Rovo explanation.
11. Jira review task creation.
12. QA review and audit history.

Additional scenarios:
- Peanut cross-contact warning added.
- Milk declaration removed but requires verification.
- Ingredient version changed.
- Nested ingredient adds a new allergen.

Seed data must be deterministic and idempotent. Provide a safe demo reset mechanism restricted to development/test use.

# 11. Safety, correctness and security requirements

These rules override convenience and AI behavior.

1. UNKNOWN is never equivalent to SAFE.
2. UNKNOWN and UNVERIFIED data must be visibly identified.
3. CONTAINS, CROSS_CONTACT and MAY_CONTAIN must remain distinct.
4. Never automatically remove a product label declaration because a supplier removed a declaration.
5. Never certify a product as safe.
6. Never automatically release or disposition a production lot.
7. Never let Rovo bypass application authorization.
8. Every write operation must validate permissions.
9. Require explicit confirmation for Jira creation and quality decisions.
10. Record audit events for important mutations.
11. Do not expose unrelated tenant data.
12. Do not store credentials in source code.
13. Validate every resolver and action input.
14. Keep SQL parameterized.
15. Protect against cycles in nested ingredient graphs.
16. Preserve historical specification and production records.

# 12. User interface requirements

Main navigation:

1. Overview
2. Suppliers & Ingredients
3. Change Simulator
4. Impact Explorer
5. Products & Labels
6. Production & Shipments
7. Quality Workflows
8. Evidence & Audit

Design direction:
- Modern enterprise quality-intelligence platform.
- Clear visual hierarchy.
- Strong use of status indicators.
- High-quality impact graph.
- Evidence visible without excessive navigation.
- Consistent Atlaskit-compatible interactions.
- Responsive layout.
- Accessible contrast and readable typography.

The Change Simulator and Impact Explorer should be the visual centerpiece.

# 13. Suggested repository structure

```text
formuvanta/
├── .github/
│   └── copilot-instructions.md
├── manifest.yml
├── package.json
├── tsconfig.json
├── README.md
├── docs/
│   ├── PRODUCT_REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   ├── DATA_MODEL.md
│   ├── API_CONTRACTS.md
│   ├── SECURITY.md
│   ├── JUDGE_INSTALLATION.md
│   └── DEMO_SCRIPT.md
├── sql/
│   └── migrations/
├── src/
│   ├── resolvers/
│   ├── actions/
│   ├── domain/
│   │   ├── allergen/
│   │   ├── changes/
│   │   ├── graph/
│   │   ├── impact/
│   │   └── workflow/
│   ├── repositories/
│   ├── integrations/
│   ├── seed/
│   └── types/
├── static/
│   └── formuvanta/
│       └── src/
│           ├── components/
│           ├── pages/
│           ├── graph/
│           ├── hooks/
│           ├── services/
│           └── types/
├── resources/
│   └── rovo/
└── tests/
    ├── unit/
    ├── integration/
    └── scenarios/
```

# 14. Development phases and acceptance criteria

Copilot must work phase by phase. Do not implement everything in one task.

## Phase 0 — Repository inspection and implementation plan

Tasks:
- Inspect existing repository and generated Forge template.
- Verify Forge CLI version.
- Verify supported runtime and manifest module schemas.
- Verify package versions and dependency compatibility.
- Create project documentation.
- Create `.github/copilot-instructions.md`.
- Create implementation checklist.

Acceptance:
- Existing configuration is preserved.
- Architecture decisions are documented.
- Risks and unknowns are identified.
- No speculative Forge APIs are introduced.

## Phase 1 — Forge foundation

Tasks:
- Set up Forge app.
- Configure Jira global page / Custom UI.
- Configure resolver and frontend bridge.
- Configure Forge SQL.
- Add schema migration mechanism.
- Add environment configuration.
- Build a basic dashboard shell.

Acceptance:
- `forge lint` passes.
- Frontend build passes.
- Backend build passes.
- App deploys to development.
- App installs on the developer Jira site.
- Dashboard loads successfully.

## Phase 2 — Database and seed data

Tasks:
- Implement all core tables.
- Add migrations and indexes.
- Implement repositories.
- Implement deterministic seed data.
- Implement data validation.
- Implement tenant-safe access.

Acceptance:
- Fresh install initializes schema.
- Seed operation can be repeated safely.
- Ingredient and supplier data can be retrieved.
- Historical versions are preserved.
- No external database is required.

## Phase 3 — Ingredient and specification management

Tasks:
- Build supplier registry.
- Build ingredient registry.
- Build ingredient profile.
- Add version history.
- Add allergen declaration management.
- Add specification comparison.

Acceptance:
- Two ingredient versions can be compared.
- Added and removed declarations are detected.
- Evidence and source references are retained.
- UNKNOWN is represented correctly.

## Phase 4 — Impact intelligence engine

Tasks:
- Implement normalized dependency graph.
- Implement nested ingredient traversal.
- Implement cycle detection.
- Implement recipe/product/label traversal.
- Implement lot and shipment traversal.
- Implement severity rules.
- Generate evidence-backed findings.
- Persist assessment snapshots.

Acceptance:
- Main soy scenario passes.
- Nested allergen propagation passes.
- Unrelated ingredients are not falsely impacted.
- Historical lots use actual consumed versions.
- Missing data is surfaced as unknown.
- Results are deterministic.

## Phase 5 — Frontend and visual experience

Tasks:
- Implement dashboard.
- Implement supplier/ingredient screens.
- Implement Change Simulator.
- Implement React Flow graph.
- Implement products/labels screens.
- Implement production/shipments views.
- Implement evidence and audit views.

Acceptance:
- Complete end-to-end workflow works through UI.
- Graph shows the selected assessment.
- Findings can be inspected.
- Search and filters work.
- UI has polished loading, empty and error states.

## Phase 6 — Jira workflow integration

Tasks:
- Implement Jira issue creation.
- Use ADF descriptions.
- Implement project configuration.
- Add idempotency.
- Link Jira issues to FormuVanta tasks.
- Implement authorized review and approval recording.

Acceptance:
- Jira task can be created from an impact finding.
- Duplicate creation is prevented.
- Jira issue key is persisted.
- Permissions are checked.
- QA decisions are auditable.

## Phase 7 — Rovo Agent and MCP

Tasks:
- Implement six Rovo actions.
- Implement FormuVanta Investigator.
- Add agent instructions and conversation starters.
- Implement `rovo:mcp`.
- Define structured input/output schemas.
- Add confirmation for write actions.
- Test discovery and actual invocation.

Acceptance:
- Rovo can retrieve actual ingredient data.
- Rovo can explain an impact assessment.
- Rovo can retrieve lot impact.
- Rovo can create a Jira task only after confirmation.
- MCP tools are discoverable and usable.
- Unknown data is never described as safe.

## Phase 8 — Hardening and scenario testing

Required test cases:
1. Add soy to chocolate.
2. Unrelated ingredient change.
3. Nested ingredient adds allergen.
4. Remove an allergen declaration.
5. Missing specification data.
6. Duplicate simulation.
7. Historical production lot.
8. Shipment containing an affected lot.
9. Duplicate Jira task prevention.
10. Unauthorized approval attempt.
11. Circular ingredient dependency.
12. Multiple ingredient versions.

Acceptance:
- All tests pass.
- No false-safe results.
- No duplicate side effects.
- No unauthorized writes.
- Fresh installation works.
- Logs provide enough information to diagnose failures.

## Phase 9 — Production deployment and judge installation

This phase is mandatory for Codegeist.

Tasks:
1. Finalize production-ready manifest and permissions.
2. Verify app has no Marketplace license configuration.
3. Deploy using Forge CLI to production.
4. Open Atlassian Developer Console.
5. Select FormuVanta.
6. Open Distribution.
7. Edit Distribution controls.
8. Select **Sharing** so external judges can install.
9. Complete app details.
10. Select Jira as the installation product.
11. Save changes.
12. Copy the installation link.
13. Test the link using a separate eligible Atlassian site/admin.
14. Confirm installation and app launch.
15. Confirm synthetic demo data is initialized.
16. Confirm Jira and Rovo features work in the judge environment.

Important:
- Installation must be possible by judges outside the app owner's organization.
- The installing user must be an Atlassian site admin.
- The app must be deployed to production before enabling sharing.
- If multiple Atlassian products are selected, judges must install it on all required products.
- Do not rely on your developer site being available to judges.

Acceptance:
- External test admin can install FormuVanta.
- App launches on the judge test site.
- Main scenario works without developer intervention.
- Installation link is documented.
- No hidden setup steps are required.

## Phase 10 — Submission and presentation

Prepare:
- Public YouTube demo under five minutes.
- Devpost project description.
- Installation link.
- Judge installation instructions.
- Required Atlassian configuration steps.
- Main technology explanation.
- Specialized Industries category selection.
- Best Agents bonus write-up.
- Atlassian MCP bonus write-up.
- Screenshots and architecture diagram.
- GitHub repository and README.

Suggested demo flow:
1. Introduce the food-manufacturing problem.
2. Show the supplier specification change.
3. Compare previous and proposed specifications.
4. Run impact analysis.
5. Show affected products, labels, lots and shipments.
6. Explore the interactive graph.
7. Ask Rovo Investigator to explain the impact.
8. Create a Jira review task.
9. Show evidence and audit history.
10. Explain the MCP integration.

Acceptance:
- Demo is under five minutes.
- Video is public on YouTube.
- Judges can install and test the application.
- All submission fields are complete.
- Submission is completed before the deadline.

# 15. Time allocation

Target schedule:

| Dates | Main milestone |
|---|---|
| Dec 9 | Phase 0 and Forge foundation |
| Dec 10–11 | Phase 1–2: backend, schema, seed |
| Dec 12–13 | Phase 3: ingredient/versioning |
| Dec 14–15 | Phase 4: impact engine |
| Dec 16–17 | Phase 5: frontend and graph |
| Dec 18 | Phase 6: Jira |
| Dec 19 | Phase 7: Rovo and MCP |
| Dec 20 | Phase 8: testing |
| Dec 21 | Phase 9: production deployment and installation test |
| Dec 22 | Phase 10: final demo and submission |

Prioritize the complete primary workflow over optional features.

# 16. Definition of Done

FormuVanta is ready only when:

- [ ] Forge app installs successfully.
- [ ] Database initializes on fresh installation.
- [ ] Synthetic data loads.
- [ ] Ingredient versions are preserved.
- [ ] Specification comparisons work.
- [ ] Nested dependency graph works.
- [ ] Impact assessments are deterministic.
- [ ] Affected products and labels are identified.
- [ ] Historical production lots and shipments are identified.
- [ ] Interactive impact graph works.
- [ ] Jira review tasks are created safely.
- [ ] Rovo Investigator works against actual data.
- [ ] MCP tools are discoverable and executable.
- [ ] Unknown data is never treated as safe.
- [ ] All required scenarios pass.
- [ ] Production deployment succeeds.
- [ ] External judge installation succeeds.
- [ ] Judge instructions are complete.
- [ ] Public demo video is under five minutes.
- [ ] Devpost submission is complete.

# 17. Instructions to GitHub Copilot

You are the lead implementation engineer for FormuVanta.

Follow these rules:

1. Treat this document as the approved product and architecture specification.
2. Inspect the existing repository before editing anything.
3. Work one phase at a time.
4. Do not skip acceptance criteria.
5. Do not create placeholder implementations for critical workflows.
6. Do not invent Forge APIs or manifest properties.
7. Verify API contracts and current Forge documentation.
8. Preserve working code and configuration.
9. Add tests with each domain feature.
10. Run lint, type checking, build and tests after each phase.
11. Report files changed, tests run, outcomes and blockers.
12. Ask before making architecture changes.
13. Never silently replace Forge-native services with external infrastructure.
14. Do not implement optional features before the primary workflow is complete.
15. Keep a `docs/IMPLEMENTATION_STATUS.md` file updated after every phase.

At the beginning of each phase:
- Explain the objective.
- List files to create or modify.
- List dependencies.
- Identify risks.
- Define acceptance tests.

At the end of each phase:
- Run the relevant checks.
- Report results.
- Update implementation status.
- Stop and wait for approval before starting the next phase.

The goal is a complete, working, judge-installable Atlassian Forge application—not merely a codebase that compiles.
