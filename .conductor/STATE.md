# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-28T01:50Z`
- **Last VPS Deploy:** `76045b5` (all-12-type `:reconcile` + stale window prune + source device display) pulled fast-forward from `47cda30`, built, and `chartbridge-mcp.service` restarted (active); `chartbridge-mcp-sync.service` re-run 01:48Z: Google Health `default` and `dahlia` syncs OK with no warnings; `/healthz` 200 (port 4190). Epic FHIR sync still fails with "session expired" (needs `chartbridge-mcp auth epic` re-run by Joe; interactive, not automated). `sourceDevice` is not yet populated: Google returned no `dataSource` on sleep or exercise points in a read-only probe (14-day sleep window, 90-day exercise window), so the device label will stay blank until Google sends it.
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` — CI green, 127/127 tests passing, incl. `CB-004` Google Sign-In & `CB-005` Sleep Efficiency/Quality metrics)
- **Live Site:** https://chartbridge.access.ly/ (`/healthz`, `/`, `/auth/google` 302 PKCE redirect, `/icon.png`, `/privacy`, `/terms`, `/api/profiles`, `/api/live`, `/api/overview?days=365`, `/api/overview?days=365&profile=dahlia` all verified)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`; service `chartbridge-mcp.service` at `/opt/chartbridge-mcp`; daily sync timer `chartbridge-mcp-sync.timer` enabled & active; env `/etc/chartbridge-mcp/env` includes `CHARTBRIDGE_PROFILES=dahlia:Dahlia`, `CHARTBRIDGE_CACHE_TTL_HOURS=0`, `CHARTBRIDGE_RETAIN_HISTORY=true`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, and `CHARTBRIDGE_WEB_ALLOWED_EMAILS=00postoffice00@gmail.com,joeguerrier@gmail.com,muffins08242004@gmail.com`; pre-CB-003 backup at `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb003`)
- **Accounts:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com` — Branding completed (`ChartBridge`, `https://chartbridge.access.ly/`, `/privacy`, `/terms`, authorized domain `access.ly`), **Publishing status: In production** (7-day Testing token expiry eliminated), plus **Web application** OAuth client `ChartBridge Web Dashboard` (`https://chartbridge.access.ly/auth/google/callback`) live alongside the Desktop OAuth client for Google Health API sync.
  - Primary Google Health profile (`default` / `"Primary"`): `00postoffice00@gmail.com` — **connected & live** (`3,850` vitals across 9 metric types incl. `sleep`, permanent retention enabled)
  - Secondary Google Health profile (`dahlia` / `"Dahlia"`): `muffins08242004@gmail.com` — **connected & live** (`2,694` vitals across 10 metric types incl. `sleep`, permanent retention enabled)
  - Epic on FHIR: `dev@liquidmonks.com` (login username: `liquidmonks`), app `68147` (`ChartBridge MCP (Local Dev)` — Production Ready, Automatic Client Distribution locked to `None`, untouched)
  - LiveWell (target patient account to connect once unblocked): `joeguerrier@gmail.com`

## Current Blocker — LiveWell / Epic Production
- **Status:** Waiting on Epic developer team escalation reply from `open@epic.com`.
- **Verified failure (2026-12-24):** Under signed-in account `liquidmonks` (`dev@liquidmonks.com`), `https://fhir.epic.com/Developer/Create` loads cleanly, but clicking **Save** fails twice (including after cache-busted reload) with:
  > `An error occurred while updating your account. Please contact Epic on FHIR support to resolve the issue`
- **Escalation sent (2026-12-24 01:10 PM):** Replied to Emily Klein (`open@epic.com`, Dec 23 thread) with exact error text, URL, fields attempted, and `epic-create-error.png` attached. Verified cleared from Drafts and present in Sent.
- **LiveWell connected?** **No** (waiting on clean `ChartBridge` app with **USCDI v3** + 22 read-only R4 endpoints, then ~12–24h propagation).

## Open Dependabot PRs (Not Yet Merged)
- `#3` `actions/checkout` 4 → 7 (CI green)
- `#4` `actions/setup-node` 4 → 7 (CI green)
- `#5` `@types/node` 22 → 26 (CI green)
- `#6` `typescript` 5.9.3 → 7.0.2 (CI **failing** on Node 22 & 24)

## Target App Settings Once Epic Unblocks `/Developer/Create`
- Name: `ChartBridge` | Audience: `Patients` | Public Client | **Can Register Dynamic Clients (JWT Bearer)** | SMART on FHIR R4
- Icon: `assets/chartbridge-icon-256.png`
- Redirect URIs: `http://127.0.0.1:4123/callback` and `https://chartbridge.access.ly/callback`
- Privacy: `https://chartbridge.access.ly/privacy` | Terms: `https://chartbridge.access.ly/terms`
- Automatic Client Distribution: **USCDI v3** (22 supported read-only R4 endpoints; skip the 2 DocumentReference Document Information endpoints)
- Data Use Questionnaire pre-filled; **pause strictly before final Terms checkbox / "Save & Ready for Production"** for Joe's click.
