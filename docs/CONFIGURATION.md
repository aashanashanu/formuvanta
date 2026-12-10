# Environment Configuration

The Forge app manifest is the source of truth for app modules and runtime configuration. Phase 1 has no application secrets or tenant-specific settings.

- Use Forge's development, staging, and production environments for deployments.
- Configure future credentials and environment-specific values with Forge's environment-specific variables/configuration commands. Do not commit credentials, place them in frontend `VITE_*` variables, or add secret values to `.env` files.
- The Forge CLI usage-analytics preference is a local CLI setting and is not part of this repository.
- Rovo and MCP actions use the manifest's scopes and application authorization checks; write actions require an authenticated Forge principal.
- Root npm overrides keep vulnerable Forge/Atlaskit transitive packages on patched compatible versions; verify the overrides and audit results when upgrading dependencies.

The application runtime is currently configured as `nodejs26.x`. For local Forge CLI development, use the pinned Node.js 24.24.0 release from `.nvmrc` and `.node-version`. Forge CLI 16.1.0 requires Node.js 22.23.4 or later in the 22.x line or 24.22.1 or later in the 24.x line.

## Rovo and MCP verification

Each action input needs a description for Forge manifest validation. The `app.rovo` metadata supports discovery and is required for apps with `rovo:mcp` from January 5, 2027.

Development version 4.1.0 is deployed and installed with the `write:jira-work` scope. The Investigator's profile action and the MCP-exposed profile tool were invoked using seeded data, and all six MCP tools were discovered in Rovo Studio. Other tools and live write authorization and confirmation remain to be verified. A successful build or manifest declaration alone does not establish live discovery or invocation.

## Synthetic demo data

Any Jira administrator can load the synthetic NutriCraft dataset from the FormuVanta page with **Load synthetic demo data**; no environment variable or installation-ID configuration is needed. The server requires the Jira `ADMINISTER` permission (checked with `read:permission:jira`) and explicit confirmation. The operation is refused when any supplier, ingredient, or product exists that is not part of the synthetic dataset, so it cannot be mixed into real records. Repeating it preserves matching rows and reports conflicting records rather than overwriting them. All demo records are synthetic and use `NC-DEMO-*` references.

The button reports that the job was queued, not that it completed. Reload and wait for the Overview to show 30 ingredients and 8 suppliers, or check `npx forge logs --environment <environment>` for `NutriCraft demo seed completed`.

There is no automatic reset: removing rows would break the preserved history, audit events, and Jira links the product requires. To start over, use a fresh Jira site; Forge retains previous installation data per its [storage lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).
