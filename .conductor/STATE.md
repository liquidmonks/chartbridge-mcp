# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-29T19:25Z`
- **Last VPS Deploy:** `9e402ab` (`CB-007` heart-rate recency pipeline fix + `:list` fresh-tail bridge + rollup/raw `mergeSource` isolation + coalesced live sync + native top-layer `<dialog>` 7-day detail modal) pulled fast-forward from `f015e3b`, built, `134/134` tests green on VPS, `chartbridge-mcp.service` restarted (`active`), and both `default` and `dahlia` Google Health profiles synced & verified live (`200 OK` across `/healthz`, `/`, `/api/profiles`, `/api/live`, `/api/detail`, and `/api/overview`). `sourceDevice` is now populated on raw `heart-rate` rows via `:list` (`Google Pixel Watch 2` on `dahlia`; `Fitbit Air` & `Google Pixel Watch 4` on `default`). Epic FHIR sync still fails with "session expired" (needs interactive `chartbridge-mcp auth epic` by Joe).
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` — CI green, `134/134` tests passing across 12 test files, incl. `CB-004` Google Sign-In, `CB-005` Sleep Efficiency/Quality metrics, & `CB-007` HR recency + `<dialog>` modal regressions)
- **Live Site:** https://chartbridge.access.ly/ (`/healthz`, `/`, `/auth/google` 302 PKCE redirect, `/icon.png`, `/privacy`, `/terms`, `/api/profiles`, `/api/live`, `/api/detail`, `/api/overview?days=30`, `/api/overview?days=30&profile=dahlia` all verified `200 OK`)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`; service `chartbridge-mcp.service` at `/opt/chartbridge-mcp`; daily sync timer `chartbridge-mcp-sync.timer` enabled & active; env `/etc/chartbridge-mcp/env` includes `CHARTBRIDGE_PROFILES=dahlia:Dahlia`, `CHARTBRIDGE_CACHE_TTL_HOURS=0`, `CHARTBRIDGE_RETAIN_HISTORY=true`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, and `CHARTBRIDGE_WEB_ALLOWED_EMAILS=00postoffice00@gmail.com,joeguerrier@gmail.com,muffins08242004@gmail.com`; SQLite backups at `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb003` and `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb007`)
- **Accounts:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com` — Branding completed (`ChartBridge`, `https://chartbridge.access.ly/`, `/privacy`, `/terms`, authorized domain `access.ly`), **Publishing status: In production** (7-day Testing token expiry eliminated), plus **Web application** OAuth client `ChartBridge Web Dashboard` (`https://chartbridge.access.ly/auth/google/callback`) live alongside the Desktop OAuth client for Google Health API sync.
  - Primary Google Health profile (`default` / `"Primary"`): `00postoffice00@gmail.com` — **connected & live** (`8,743` 30d data points across 9 metric types incl. `800` raw `heart-rate` rows + `sleep`, permanent retention enabled)
  - Secondary Google Health profile (`dahlia` / `"Dahlia"`): `muffins08242004@gmail.com` — **connected & live** (`5,370` 30d data points across 10 metric types incl. `309` raw `heart-rate` rows + `sleep` + `weight`, permanent retention enabled)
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
