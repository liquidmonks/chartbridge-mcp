# ChartBridge MCP — Conductor Queue

Shared task bus for pinned worker threads (`[QUICK-OPS]`, `[BUILDER]`, `[DEEP-DEBUG]`).
See `liquidmonks/ai-command-center/template/CLOUD_CONDUCTOR_TEMPLATE.md` for protocol.

| ID | Lane | Status | Summary | Updated (UTC) |
| --- | --- | --- | --- | --- |
| `CB-001` | `[QUICK-OPS]` | `DONE` | Checked `dev@liquidmonks.com` (Dec 25 18:32Z): no human reply yet after Dec 24 01:10 PM escalation; only a Dec 24 `open.epic` automatic reply ("within 5 business days"). | `2026-12-26T14:41Z` |
| `CB-002` | `[BUILDER]` | `PENDING` (optional) | Review/merge green Dependabot CI PRs `#3` (`actions/checkout@v7`) and `#4` (`actions/setup-node@v7`) — leave `#6` (TS 7) untouched. | `2026-12-25T18:30Z` |
| `CB-003` | `[BUILDER]` | `WAITING_USER` | **Multi-profile Google Health support (`Dahlia` / `muffins08242004@gmail.com`)** — Code, tests (`117/117` passing, CI green on `e80e85e`), and live VPS deploy on `https://chartbridge.access.ly/` complete (`CHARTBRIDGE_PROFILES=dahlia:Dahlia`, `cache.db` backed up to `cache.db.bak-pre-cb003`, primary profile data verified intact, `/api/profiles` + `/api/live?profile=dahlia` verified isolated). **Paused for Joe (Standing Order #3):** (1) Google Cloud Console for `chartbridge-mcp-518220` (`dev@liquidmonks.com`) requires passkey re-verification to inspect/add `muffins08242004@gmail.com` as an OAuth Test User; (2) OAuth sign-in/consent for `muffins08242004@gmail.com` (`chartbridge-mcp auth google --profile dahlia`). | `2026-12-27T00:22Z` |
