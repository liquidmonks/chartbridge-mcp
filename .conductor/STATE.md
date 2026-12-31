# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-31T23:01Z`
- **Last VPS Deploy:** `CB-011` (`9ccbf68` + Gizmo QA accessibility/200%-zoom/comparison polish — **Marlow** floating river otter health guide on `gemini-3.8-flash`, 3-person household profiles `Joe`/`Dahlia`/`Ariane`, multi-profile Epic sync, and zero-PHI `/demo` sandbox deployed live on top of `CB-006`, `CB-007`, `CB-009`, and `CB-010`)
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` — CI green, `0` npm vulnerabilities, `143/143` tests passing across 14 test files)
- **Live Site:** https://chartbridge.access.ly/ (`/healthz`, `/`, `/demo`, `/auth/google` 302 PKCE redirect, `/icon.png`, `/privacy`, `/terms`, `/api/profiles`, `/api/assistant/context`, `/api/assistant/chat`, `/api/records`, `/api/live`, `/api/detail`, `/api/overview?days=30` all verified `200 OK`)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`; service `chartbridge-mcp.service` on `127.0.0.1:4190` at `/opt/chartbridge-mcp` active; daily sync timer `chartbridge-mcp-sync.timer` enabled & active; env `/etc/chartbridge-mcp/env` `0600` includes `EPIC_FHIR_BASE_URL`, `EPIC_CLIENT_ID` (App `68640`), `EPIC_REDIRECT_URI` (`http://127.0.0.1:4123/callback`), `CHARTBRIDGE_PROFILES=default:Joe,dahlia:Dahlia,ariane:Ariane`, `GEMINI_API_KEY`, `CHARTBRIDGE_ASSISTANT_MODEL=gemini-3.8-flash`, `CHARTBRIDGE_ASSISTANT_TIMEZONE=America/Chicago`, `CHARTBRIDGE_CACHE_TTL_HOURS=0`, `CHARTBRIDGE_RETAIN_HISTORY=true`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, and `CHARTBRIDGE_WEB_ALLOWED_EMAILS`; backups at `/etc/chartbridge-mcp/env.bak-pre-cb011`, `env.bak-pre-68640`, `/var/lib/chartbridge-mcp/tokens.enc.bak-pre-68640`, and `cache.db.bak-pre-68640`)
- **Accounts & Household Profiles:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com` — Branding completed, **Publishing status: In production**, Web + Desktop OAuth clients live.
  - **`Joe` (`default`):** Google Health (`00postoffice00@gmail.com`, `13,806` vitals) + LiveWell (`joeguerrier@gmail.com` via App `68640`, DCR `JWT Bearer` renewal verified, `218` medications, `370` visit notes, `517` conditions, `471` clinical vitals, `24` immunizations, `1` allergy) — **both connected & live in Marlow**.
  - **`Dahlia` (`dahlia`):** Google Health (`muffins08242004@gmail.com`, `6,886` 30d points) **connected & live**; LiveWell clinical profile **staged as Step 2 of chained LiveWell OAuth (`CB-012`)**.
  - **`Ariane` (`ariane`):** Profile configured & live on dashboard; LiveWell clinical profile **staged in foreground tab on `127.0.0.1:19222` (`LiveWell - Login Page`) as Step 1 of chained LiveWell OAuth (`CB-012`)**.
  - Epic on FHIR (`dev@liquidmonks.com`, login `liquidmonks`):
    - **Production App `68640` (`ChartBridge`)** — **Production Ready & LIVE on Advocate Aurora / LiveWell (`USCDI v3`)**.
    - Legacy app `68147` (`ChartBridge MCP (Local Dev)`) — untouched.

## Active Consent Gates in Progress
1. **`CB-012` Chained Family LiveWell Login (`Ariane` → auto-advances to `Dahlia`, LIVE NOW on `127.0.0.1:19222` + tunnel `127.0.0.1:4123`):** Foreground Chrome tab on Mac `:19222` is sitting on **`LiveWell - Login Page`** (`livewell.aah.org`). Once Joe signs in with Ariane's LiveWell username/password and selects **Ariane → Allow**, `/tmp/cb_family_livewell_chain.py` automatically syncs `ariane`, restarts `chartbridge-mcp.service`, and 2 seconds later opens **Dahlia's** patient picker in that exact same browser tab (reusing the active LiveWell session) so Joe selects **Dahlia → Allow**, auto-syncing `dahlia`, restarting the service, and reloading `https://chartbridge.access.ly/`.
2. **`CB-010` Epic App `68640` `Binary.Read (Clinical Notes)` Enablement:** Code live on VPS; optional toggle on `fhir.epic.com/Developer/Edit?appId=68640` whenever Joe wants full clinical note prose bodies hydrated alongside metadata.
3. **`CB-006` Optional Morning Google Home Calendar Brief:** Code live on VPS (`Calendar brief: off`); can re-open 1-click `auth calendar` consent anytime Joe wants it turned on.

## Open Dependabot PRs
- `#3` (`actions/checkout` 4 → 7), `#4` (`actions/setup-node` 4 → 7), and `#23` (`minimatch` 11.0.19 → 11.0.31 security fix) — **MERGED (`2026-12-31`, `CB-002`)**
- `#5` `@types/node` 22 → 26 (left open intentionally while `engines.node` targets Node 22+)
- `#21` `typescript-eslint` 8.76.0 → 8.77.0 (optional minor dev bump, CI green)
- `#22` `typescript` 5.9.3 → 7.1.2 (replaces `#6`; CI failing on TS 7 — left untouched per instructions)

## 2026-12-30 — Epic 68640 questionnaires saved & verified (CB-008 follow-up)
- 2021 (v8): Q285 (retention, freetext), Q286 (delete all: Yes), Q288 (approve per entity), Q289 (notify: No) were unanswered; answered and clicked per-question **Save Changes**, waiting for `AreChangesSaved()` = true each time.
- 2018 (v2): all 12 questions already saved.
- After a clean reload, both questionnaires' answers loaded from server (2021: 14 questions, Q293 conditional/hidden; 2018: 12). No unsaved warnings.
- Not clicked (Joe's gate): the "I understand that customers will have access to my responses…" acknowledgment, "I accept the terms of use of open.epic.", "Save & Ready for Production".
- Note: 2021 Q285 uses "stores data for: until user disconnects/deletes"; 2018 Q44 says "indefinitely". Consider aligning.

## 2026-12-30 — Epic 68640 zero-warnings confirmation (CB-008)
- Reloaded `https://fhir.epic.com/Developer/Edit?appId=68640` in the existing authenticated tab (port 19222, no new tabs). The Data Use Questionnaire row reads **"All recommended questionnaires have been filled out."** No "unanswered questions" text anywhere on the page.
- Re-inspected the questionnaire page DOM: answers for both sets (2021 Response282–295, 2018 Response34–45) load from the server with a selection in every visible group, so no further edits or saves were needed.
- Screenshot: `/tmp/cdp/epic-68640-zero-warnings.png` (local only; shows client IDs, do not commit).
- Legal gate held: "I accept the terms of use of open.epic." is still unticked; "Save & Ready for Production" not clicked.

## 2026-12-30 — Epic 68640 Production Ready verification (read-only, CB-008)
- Verified in the existing authenticated tab on `127.0.0.1:19222` (`My Apps - Epic on FHIR`, no new tabs or windows, no clicks, no saves, no emails). Read the page text and same-session GETs of the Edit pages only.
- **App `68640` (ChartBridge):** My Apps lists it as **Production Ready**. Edit page shows Audience = Patients, Automatic Client Distribution = **USCDI v3** (not None), Public Client (Confidential not required), Dynamic Client Registration on with **JWT Bearer** grant, R4, 22 selected read-only endpoints (all Read/Search R4: AllergyIntolerance, Condition, DocumentReference, Immunization, MedicationRequest, Observation, Patient), and both redirect URIs present (`127.0.0.1:4123/callback`, `chartbridge.access.ly/callback`). Production Client ID and Non-Production Client ID fields are populated (values not recorded here).
- **App `68147` (ChartBridge MCP (Local Dev)):** still Production Ready, Automatic Client Distribution = **None**, DCR JWT Bearer on, R4, 24 endpoints, 2 redirect URIs. Matches the `docs/ACCOUNTS.md` baseline; not modified.
- The "Save & Ready for Production" gate is therefore already passed on the Epic side. This verification did not perform that action and does not know who did or when. Joe to confirm.
- Remaining next steps from the earlier gate still apply: wait for USCDI v3 Automatic Client Distribution to propagate to Advocate Aurora / LiveWell, then update `EPIC_CLIENT_ID` to 68640's Production Client ID and run the `chartbridge-mcp auth epic` flow.
