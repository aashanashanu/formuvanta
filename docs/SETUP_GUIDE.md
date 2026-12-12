# FormuVanta Setup Guide

This guide walks through installing FormuVanta, loading the optional synthetic data, running the soy-change scenario, creating a Jira review issue, and using the Rovo agent and MCP tools.

All data is synthetic. FormuVanta is decision support only: it never certifies food safety, never releases or disposes lots, and never edits label declarations.

## Requirements

- A Jira Cloud site where you are a **site administrator**.
- A Jira project on that site (for example key `QA`) to receive review issues.
- Rovo available on the site (for Part 5 and Part 6).

## Part 1 — Install

1. Open the distribution link and choose your Jira site.
2. Accept the permissions: `read:permission:jira` (checks whether you are an admin), `read:jira-work` (refreshes the linked Jira issue status), and `write:jira-work` (creates a review issue only after you confirm).
3. Wait about one minute for the database migrations to finish.

## Part 2 — Load the demo data

1. In Jira, open **Apps → FormuVanta**. The first load can take up to a minute.
2. Click **Load synthetic demo data** and confirm. This needs Jira administrator rights, and it is refused if the site already has its own suppliers, ingredients, or products.
3. Wait about 20 seconds, then reload the page.
4. **Expected:** the Overview shows **30 ingredients, 8 suppliers, 5 open specification changes**.

Clicking the button again does not duplicate data. On older demo datasets, reseeding also replaces unchanged numbered placeholder names with fictional, realistic names; manually changed names are not overwritten and may cause a conflict.

## Part 3 — Run the soy-change scenario

Story: the supplier of *Dark Chocolate* issues a new specification that adds soy. Which products, labels, and lots are affected?

1. Open **Change Simulator**.
2. Select a supplier, set **Ingredient** to **Dark Chocolate**, **Previous version** to Version 1 and **Proposed version** to Version 2.
3. Click **Run impact assessment**.
4. Open **Impact Explorer**. **Expected:**
   - Findings for the ingredient, the nested ingredients and recipes that contain it, the affected products and labels, and production lots.
   - Severity per finding, filterable by severity or search.
   - Unrelated products are not listed.
   - `UNKNOWN` or `UNVERIFIED` values show as unresolved, never as safe. `CONTAINS`, `CROSS_CONTACT`, and `MAY_CONTAIN` are kept distinct.
5. Open **Products & Labels** and **Production & Shipments** to see the products and the lots that actually consumed the affected version.
6. Open **Evidence & Audit** to see the source evidence (`NC-DEMO-SPEC-1-V1`, `NC-DEMO-SPEC-1-V2`) and the audit trail. Results come from deterministic code, not an AI model. Simulations do not change any real product status.

## Part 4 — Create a Jira review issue

1. In **Impact Explorer**, select a finding.
2. Click **Create Jira review**. A Jira administrator first searches for a project, selects an available issue type, and saves the configuration.
3. Search for the reviewer by name and select an assignable user.
4. Click **Create Jira quality review** and confirm the finding, project, and reviewer. Creation never happens without confirmation.
5. **Expected:** a Jira issue in your project. Select its issue key in **Tasks and decisions** to open it in Jira. Use the retry action for a pending issue rather than starting a new review.
6. Use **Needs review**, **Confirm finding** or **Dismiss finding** to record a human decision and rationale. These are recorded with your account and audit event. No release or disposition is performed.

## Part 5 — Rovo agent

1. In Jira, open **Ask Rovo** and choose **FormuVanta Investigator**.
2. Try these:
   - "Which products are affected by the latest supplier change?"
   - "Simulate adding soy to Dark Chocolate."
   - "Which production lots may be affected?"
3. **Expected:** answers are based on stored FormuVanta data, cite finding IDs and evidence, treat unknown data as unresolved, and never say anything is safe. Before creating a Jira review it restates the finding and asks for confirmation.

## Part 6 — MCP tools (`rovo:mcp`)

FormuVanta exposes the same six tools through its MCP module `formuvanta-mcp`:

| Tool | What it does |
|---|---|
| Get ingredient profile | An ingredient with its immutable specification versions |
| Compare specifications | Differences between two specification versions |
| Simulate change | Create a deterministic impact assessment |
| Get impact report | A saved assessment with findings and evidence |
| Get lot impact | Production lots and shipments, using actual consumed versions |
| Create review task | Create a Jira review issue only with explicit confirmation |

To try them:

1. Open **Rovo Studio** → **Agents** → **Create agent**.
2. Under **Connected apps → formuvanta**, add the tools you want to try.
3. **Publish** the agent. Studio's Test button may not respond, so chat with the published agent from **Ask Rovo** in Jira.
4. Ask for the tools, supplying IDs copied from the app (ingredient, version, assessment and finding IDs appear in the Impact Explorer and Evidence & Audit views). Look for "Invoking tool: …" in the chat.
5. For **Create review task**, a call without explicit confirmation is refused. All write actions use your own Jira permissions, and Rovo and MCP cannot bypass them.
6. Delete the test agent when done.

## Troubleshooting

- **Blank or loading page:** wait up to a minute on first load and reload.
- **Demo button refused:** you are not a Jira admin, or the site already holds non-demo suppliers, ingredients, or products. Use a fresh Jira site.
- **Counts still zero:** the seed job is queued; wait a little longer and reload.
- **Review creation fails:** check Jira project and assignment permissions, and whether the selected issue type requires additional fields. Jira project configuration can require fields that FormuVanta does not supply.

See also the [Privacy Policy](./PRIVACY_POLICY.md) and [Terms of Service](./TERMS_OF_SERVICE.md).
