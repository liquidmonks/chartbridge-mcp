# ChartBridge MCP — Conductor Queue

Shared task bus for pinned worker threads (`[QUICK-OPS]`, `[BUILDER]`, `[DEEP-DEBUG]`).
See `liquidmonks/ai-command-center/template/CLOUD_CONDUCTOR_TEMPLATE.md` for protocol.

| ID | Lane | Status | Summary | Updated (UTC) |
| --- | --- | --- | --- | --- |
| `CB-001` | `[QUICK-OPS]` | `DONE` | Checked `dev@liquidmonks.com` (Dec 25 18:32Z): no human reply yet after Dec 24 01:10 PM escalation; only a Dec 24 `open.epic` automatic reply ("within 5 business days"). | `2026-12-26T14:41Z` |
| `CB-002` | `[BUILDER]` | `PENDING` (optional) | Review/merge green Dependabot CI PRs `#3` (`actions/checkout@v7`) and `#4` (`actions/setup-node@v7`) — leave `#6` (TS 7) untouched. | `2026-12-25T18:30Z` |
| `CB-003` | `[BUILDER]` | `PENDING` | **Multi-profile Google Health support (`Dahlia` / `muffins082004@gmail.com`)**: currently ChartBridge stores Google Health tokens under a single key (`"google-health"` in `src/auth/flows.ts`). Design & implement clean backward-compatible profile scoping (default/primary profile keeps all existing data unchanged; add secondary profile `"dahlia"` / display name `"Dahlia"`), per-profile token storage + sync, profile switcher in the web UI, optional `profile` param on MCP tools, tests, and deploy to `https://chartbridge.access.ly/`. Also check whether `muffins082004@gmail.com` needs to be added as an OAuth Test User in Google Cloud project `chartbridge-mcp-518220` (`dev@liquidmonks.com`), then pause strictly at the OAuth sign-in/consent for `muffins082004@gmail.com` (Standing Order #3). | `2026-12-27T00:02Z` |
