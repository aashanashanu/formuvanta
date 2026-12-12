# FormuVanta

FormuVanta is a Forge-native ingredient and formulation change intelligence app for food manufacturers. It will trace supplier specification changes through ingredients, recipes, products, production lots, and shipments, then coordinate evidence-backed quality reviews through Jira and Rovo.

The product workflow, safety requirements, and acceptance criteria are defined in [Project_Requirement_Doccument.md](./Project_Requirement_Doccument.md). See [plan.md](./plan.md), [architecture](./docs/ARCHITECTURE.md), and [implementation status](./docs/IMPLEMENTATION_STATUS.md) for development details.

## Technology

- Atlassian Forge, Jira global page, and Forge Functions
- React, TypeScript, Vite, `@forge/bridge`, and Atlassian design tokens
- Forge SQL and `@forge/resolver`
- Forge SQL `migrationRunner` with asynchronous installation/upgrade orchestration

No external backend or database is used.

## Local development

Use Node.js 24.24.0 with the pinned `.nvmrc` and `.node-version` files. This is the verified supported CLI runtime for the current Forge CLI:

```sh
nvm use
npm install
```

Forge CLI 16.1.0 also accepts Node.js 22.23.4+ in the 22.x line or 24.22.1+ in the 24.x line. The Forge app runtime is configured separately as `nodejs26.x`.

```sh
npm install
npm run build
npm run typecheck
npm run lint
npm test
```

`npm run build` builds the Custom UI and checks the backend TypeScript. `npm run lint` runs the frontend linter and Forge manifest/source validation.

To run the Custom UI locally:

```sh
npm run dev --workspace @formuvanta/frontend
```

The Forge bridge is available when the page is running inside its Jira context; a standalone Vite preview will report a bridge connection error.

## Forge account setup

Deploying or installing the app requires an authenticated Forge CLI account, an app ID registered to that account, and a Jira development site. From the repository root, run `forge login`, then run `forge register` once to assign the app ID to this manifest. Re-registering creates a different app ID and disconnects the previous registration's environments and stored data, so do not repeat it for this app.

Use an Atlassian API-scoped token through the Forge CLI's local login flow. Enter it only in the local CLI prompt; never put API tokens or other credentials in source files or share them in chat.

Forge environments and any future secrets/configuration are managed through Forge's environment-specific configuration, not checked-in `.env` files. See [CONFIGURATION.md](./docs/CONFIGURATION.md).

## Status

The implementation is complete across the product workflow, quality integrations, and operational testing. See [IMPLEMENTATION_STATUS.md](./docs/IMPLEMENTATION_STATUS.md).

## Legal

- [Privacy Policy](./docs/PRIVACY_POLICY.md)
- [Terms of Service](./docs/TERMS_OF_SERVICE.md)

## Installation and setup

A full walkthrough is in the [Setup Guide](./docs/SETUP_GUIDE.md). In short:

1. Install the app on a Jira Cloud site using the distribution link (site admin rights required).
2. Open **Apps → FormuVanta** from Jira. The first load can take up to a minute.
3. As a Jira administrator, select **Load synthetic demo data**, confirm, then reload after a few seconds. The Overview should show 30 ingredients and 8 suppliers. The data is synthetic, and the button refuses to run if the site already has its own suppliers, ingredients, or products.
4. Open **Change Simulator**, choose the Dark Chocolate specification change that adds soy, and run the simulation. The impact graph, affected products, labels, and lots are calculated deterministically; nothing is certified safe and nothing is released or modified.
5. Optionally create the Jira quality review issue from the results; creation requires explicit confirmation.
6. Rovo: open Rovo chat in Jira and select **FormuVanta Investigator** to request an ingredient profile or impact summary. The same tools are exposed through the `rovo:mcp` module `formuvanta-mcp`.
