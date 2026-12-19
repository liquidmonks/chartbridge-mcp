# Contributing to ChartBridge MCP

Thanks for helping! ChartBridge MCP is a local-first, read-only bridge to people's own health records, so a few rules are stricter than usual.

## Ground rules (non-negotiable)

1. **No real patient data, ever.** Not in code, tests, fixtures, issues, PRs, screenshots, or logs. Use fabricated, obviously synthetic data (see `fixtures/`). If you accidentally post PHI, tell a maintainer privately right away so it can be scrubbed.
2. **No real credentials.** Never commit `.env`, client secrets, tokens, `vault.key`, or `*.db` files. `.gitignore` covers these; don't override it.
3. **Read-only in v1.** No tools or adapter code that create, update, delete, or send anything to Epic, Google, or pharmacies.
4. **Zero telemetry.** No analytics, crash reporting, update pings, or requests to hosts other than the user-configured FHIR server and Google Health/OAuth endpoints. The `zero telemetry` test will fail if you add a new hostname to `src/`.
5. **Never write to stdout** outside the MCP transport. Use the redacted logger in `src/logger.ts` (ESLint enforces `no-console`). Never log tool arguments, results, tokens, or raw FHIR payloads.
6. **No scraping.** Future pharmacy adapters must use official, user-authorized APIs and implement `PharmacyAdapter`.
7. **New dependencies need discussion first.** Open an issue explaining why; prefer Node built-ins.

## Development

Requires Node.js **22.12+**.

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

`npm run check` runs typecheck + lint + tests. CI runs the same on every PR.

## Pull requests

- Keep PRs focused; include tests for new behavior using synthetic fixtures.
- Describe any security-relevant change explicitly in the PR description.
- Make sure `npm run check` and `npm run build` pass locally.
- By contributing you agree your contribution is licensed under the MIT License.

## Reporting security issues

See [SECURITY.md](./SECURITY.md). Please don't file public issues for vulnerabilities.
