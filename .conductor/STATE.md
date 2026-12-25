# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-25T18:30Z`
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` at `7a9ee47`, live VPS at `396e609` — only `docs/ACCOUNTS.md` changed since deploy)
- **Live Site:** https://chartbridge.access.ly/ (`/`, `/icon.png`, `/privacy`, `/terms` all verified `200 OK`)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`)
- **Accounts:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com`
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
