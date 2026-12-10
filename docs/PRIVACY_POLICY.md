# FormuVanta Privacy Policy

Last updated: 2026-12-10

FormuVanta is an Atlassian Forge app for Jira Cloud that helps food-quality teams trace ingredient specification changes. It is provided for the Atlassian Codegeist 2026 hackathon.

## Where data lives

FormuVanta is Forge-native. It has no external backend, database, or analytics service. All data it stores is kept in Forge SQL, hosted by Atlassian within the customer's Jira installation, and is governed by Atlassian's [Forge data-residency, storage, and security terms](https://developer.atlassian.com/platform/forge/runtime-reference/storage-api/). FormuVanta makes no network requests to third-party services (the manifest declares no external egress).

## Data we process

- **Product and quality data you enter:** suppliers, ingredients, specification versions, allergen declarations, recipes, products, labels, production lots, shipments, evidence references, impact assessments, and quality decisions. The optional demo dataset is entirely synthetic.
- **Jira account identifiers:** the Atlassian account ID of the user who performs an action, recorded in audit events and decisions so that changes are attributable.
- **Jira issues:** when a user explicitly confirms, FormuVanta creates a Jira issue in a project they choose, and stores a link to it.
- **Permission checks:** FormuVanta reads whether the current user has Jira administrator permission, to authorise administrative actions such as loading demo data.

FormuVanta does not collect payment data, does not use cookies of its own, and does not sell or share data.

## Rovo and MCP

When you use the FormuVanta Investigator agent or the MCP tools, Atlassian Rovo passes your request to FormuVanta's actions, which return data from your installation. Processing by Rovo and any AI model is governed by Atlassian's terms and privacy policy. FormuVanta calculates impact and severity with deterministic code; it does not use an AI model to decide impact or safety.

## Retention and deletion

Records are retained to preserve specification history, assessments, lot consumption, decisions, and audit events. When the app is uninstalled, retention and deletion follow Forge's [hosted-storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/). To request deletion of specific data, contact us as described below.

## Security

Every write action checks the authenticated Forge user, validates input on the server, uses parameterised SQL, and is scoped to the installation. Jira issue creation and quality decisions require explicit confirmation.

## Children

FormuVanta is a business tool and is not directed at children.

## Changes and contact

We may update this policy; the date above shows the latest revision. Questions or data requests: open an issue at <https://github.com/aashanashanu/formuvanta/issues>.
