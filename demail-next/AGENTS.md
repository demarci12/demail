# Demail

Read [Demail product goals](docs/port-map/DEMAIL_GOALS.md) before changing a product workflow. Use the [Demail parity skill](.agents/skills/demail-parity/SKILL.md) when porting a Warmbly capability, adding agent or MCP access, or auditing release coverage.

Update the existing port map with the behavior changed, source evidence, implementation and verification. Include the agent-driven path for customer setup and operations. Keep workspace authorization and business rules shared across the dashboard, API and MCP.

## Delivery

- Check the current branch and scoped status first. Prefer one owner for a small fix. Split independent changes by file ownership and integrate before final verification.
- During edits run targeted tests. At handoff use the [delivery checks](docs/port-map/RELEASE_QUALITY.md) and report the revision, checks, remaining risks and migration requirements. Read the local report only for the matching revision. A draft is not final evidence.
- Seek independent review of changes to credentials, tenant isolation, billing, migrations or actual sending. Keep review and production approval separate. Local checks do not authorize deployment.
