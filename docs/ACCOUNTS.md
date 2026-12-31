# Account ownership

Which accounts own the ChartBridge MCP registrations (Standing Order #14, confirmed 2026-12-19).
No secrets or client IDs belong in this file.

| Registration | Owner account | Status |
| --- | --- | --- |
| Google Cloud project `chartbridge-mcp` (project ID `chartbridge-mcp-518220`, org liquidmonks.com, no billing) | dev@liquidmonks.com | Created 2026-12-19 |
| Epic on FHIR | dev@liquidmonks.com (login username: `liquidmonks`) | Created 2026-12-19 (sandbox ready, app 68147, DCR JWT Bearer enabled) |

Notes:
- An earlier, cancelled setup run created a project with ID `chartbridge-mcp` under a different Google account. It is not used and was left untouched. Do not build on it.
- Duplicate Draft Epic apps `68146` and `68148` under `dev@liquidmonks.com` were deactivated; app `68147` is configured with Dynamic Client Registration (JWT Bearer) on and Requires Persistent Access off.
