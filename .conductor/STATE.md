# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-31T19:06Z`
- **Last VPS Deploy:** `2689f6d` (`CB-010` Epic R4 `Binary` clinical note body hydration + `CB-002` Dependabot PRs `#3`/`#4`/`#23` deployed live on top of `CB-006`, `CB-007`, and `CB-009`)
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` — CI green, `0` npm vulnerabilities, `141/141` tests passing across 13 test files, incl. `CB-004` Google Sign-In, `CB-005` Sleep Efficiency/Quality metrics, `CB-006` Gemini MCP guide + opt-in private Google Calendar Daily Health Brief, `CB-007` HR recency + `<dialog>` modal regressions, & `CB-010` `Binary` clinical note body hydration)
- **Live Site:** https://chartbridge.access.ly/ (`/healthz`, `/`, `/auth/google` 302 PKCE redirect, `/icon.png`, `/privacy`, `/terms`, `/api/profiles`, `/api/records`, `/api/live`, `/api/detail`, `/api/overview?days=30`, `/api/overview?days=30&profile=dahlia` all verified `200 OK`)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`; service `chartbridge-mcp.service` at `/opt/chartbridge-mcp` active; daily sync timer `chartbridge-mcp-sync.timer` enabled & active; env `/etc/chartbridge-mcp/env` `0600` includes `EPIC_FHIR_BASE_URL` (`https://epicproxy.et0301.epichosted.com/FHIRProxyPRD/api/FHIR/R4`), `EPIC_CLIENT_ID` (App `68640` Production Client ID), `EPIC_REDIRECT_URI` (`http://127.0.0.1:4123/callback`), `CHARTBRIDGE_PROFILES=dahlia:Dahlia`, `CHARTBRIDGE_CACHE_TTL_HOURS=0`, `CHARTBRIDGE_RETAIN_HISTORY=true`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, and `CHARTBRIDGE_WEB_ALLOWED_EMAILS=00postoffice00@gmail.com,joeguerrier@gmail.com,muffins08242004@gmail.com`; backups at `/etc/chartbridge-mcp/env.bak-pre-68640`, `/var/lib/chartbridge-mcp/tokens.enc.bak-pre-68640`, `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb003`, `cache.db.bak-pre-cb007`, and `cache.db.bak-pre-68640`)
- **Accounts:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com` — Branding completed (`ChartBridge`, `https://chartbridge.access.ly/`, `/privacy`, `/terms`, authorized domain `access.ly`), **Publishing status: In production** (7-day Testing token expiry eliminated), plus **Web application** OAuth client `ChartBridge Web Dashboard` (`https://chartbridge.access.ly/auth/google/callback`) live alongside the Desktop OAuth client for Google Health API sync.
  - Primary Google Health profile (`default` / `"Primary"`): `00postoffice00@gmail.com` — **connected & live** (`13,806` cached Google Health vitals, permanent retention enabled)
  - Secondary Google Health profile (`dahlia` / `"Dahlia"`): `muffins08242004@gmail.com` — **connected & live** (`6,886` 30d data points, permanent retention enabled)
  - Epic on FHIR: `dev@liquidmonks.com` (login username: `liquidmonks`):
    - **Production App `68640` (`ChartBridge`)** — **Production Ready & LIVE on Advocate Aurora / LiveWell (`CB-008` / `CB-009`, 2026-12-31)** with `Audience = Patients`, `Automatic Client Distribution = USCDI v3`, 22 read-only R4 endpoints, Public Client, **Dynamic Client Registration (`JWT Bearer`)**, SMART R4, Redirect URIs `http://127.0.0.1:4123/callback` + `https://chartbridge.access.ly/callback`, both 2021 & 2018 Data Use Questionnaires saved with zero warnings, and Emily Klein (`open@epic.com`) thank-you reply sent Dec 30.
    - Legacy app `68147` (`ChartBridge MCP (Local Dev)`) — Production Ready, Automatic Client Distribution locked to `None`, untouched.
  - LiveWell (Advocate Aurora patient account, `default` / `"Primary"` profile): `joeguerrier@gmail.com` — **connected & live (2026-12-31, `CB-009`)** via App `68640` with **8 scopes granted**, **`device key (Epic dynamic client)`** lasting renewal (`renew epic` verified exit `0`), and **`218` medications** (`10` active, `34` completed, `174` stopped), **`370` clinical visit notes**, **`517` conditions**, **`471` clinical vitals**, **`24` immunizations**, **`1` allergy**, and **`Patient` demographics** synced to `https://chartbridge.access.ly/`.

## Active Consent Gates in Progress
1. **`CB-006` Morning Google Home Brief Consent (Staged on `127.0.0.1:19222` + tunnel `127.0.0.1:4124`):** Waiting on Joe's click (`Advanced → Go to ChartBridge` → `Allow` for `00postoffice00@gmail.com`, `calendar.events` scope) to auto-enable `CHARTBRIDGE_CALENDAR_BRIEF_ENABLED=true` (`America/Chicago`) and upsert today's private wearable-only brief.
2. **`CB-010` Epic App `68640` `Binary.Read (Clinical Notes)` Enablement:** `CB-010` code (`patient/Binary.read`, SSRF-safe `FhirClient.readBinary`, HTML/RTF sanitization, searchable `<details>` disclosures) is live on VPS (`2689f6d`). Next: sign into `fhir.epic.com` (`liquidmonks`), add `Binary.Read (Clinical Notes)` (`GET /Binary/{id}`) to App `68640` (`Edit?appId=68640`), save, and re-run `auth epic` once propagated so all `370` visit note bodies populate.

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
