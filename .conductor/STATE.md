# ChartBridge MCP — Conductor State

- **Last Updated (UTC):** `2026-12-30T15:46Z`
- **Last VPS Deploy:** `391ecfa` (`CB-006` Gemini MCP guide + opt-in private Google Calendar Daily Health Brief deployed live on top of `9e402ab` `CB-007`)
- **Repository:** `liquidmonks/chartbridge-mcp` (`main` — CI green, `139/139` tests passing across 13 test files, incl. `CB-004` Google Sign-In, `CB-005` Sleep Efficiency/Quality metrics, `CB-006` Gemini MCP guide + opt-in private Google Calendar Daily Health Brief, & `CB-007` HR recency + `<dialog>` modal regressions)
- **Live Site:** https://chartbridge.access.ly/ (`/healthz`, `/`, `/auth/google` 302 PKCE redirect, `/icon.png`, `/privacy`, `/terms`, `/api/profiles`, `/api/live`, `/api/detail`, `/api/overview?days=30`, `/api/overview?days=30&profile=dahlia` all verified `200 OK`)
- **VPS Host:** HomeGateway `157.173.196.255` (SSH strictly `root@157.173.196.255` with `~/.ssh/id_ed25519`; service `chartbridge-mcp.service` at `/opt/chartbridge-mcp`; daily sync timer `chartbridge-mcp-sync.timer` enabled & active; env `/etc/chartbridge-mcp/env` includes `CHARTBRIDGE_PROFILES=dahlia:Dahlia`, `CHARTBRIDGE_CACHE_TTL_HOURS=0`, `CHARTBRIDGE_RETAIN_HISTORY=true`, `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_WEB_CLIENT_SECRET`, and `CHARTBRIDGE_WEB_ALLOWED_EMAILS=00postoffice00@gmail.com,joeguerrier@gmail.com,muffins08242004@gmail.com`; SQLite backups at `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb003` and `/var/lib/chartbridge-mcp/cache.db.bak-pre-cb007`)
- **Accounts:**
  - Google Cloud project `chartbridge-mcp` (`chartbridge-mcp-518220`): `dev@liquidmonks.com` — Branding completed (`ChartBridge`, `https://chartbridge.access.ly/`, `/privacy`, `/terms`, authorized domain `access.ly`), **Publishing status: In production** (7-day Testing token expiry eliminated), plus **Web application** OAuth client `ChartBridge Web Dashboard` (`https://chartbridge.access.ly/auth/google/callback`) live alongside the Desktop OAuth client for Google Health API sync.
  - Primary Google Health profile (`default` / `"Primary"`): `00postoffice00@gmail.com` — **connected & live** (`8,743` 30d data points across 9 metric types incl. `800` raw `heart-rate` rows + `sleep`, permanent retention enabled)
  - Secondary Google Health profile (`dahlia` / `"Dahlia"`): `muffins08242004@gmail.com` — **connected & live** (`5,370` 30d data points across 10 metric types incl. `309` raw `heart-rate` rows + `sleep` + `weight`, permanent retention enabled)
  - Epic on FHIR: `dev@liquidmonks.com` (login username: `liquidmonks`):
    - **New clean app `68640` (`ChartBridge`)** — **Created & saved `Ready for Sandbox` (2026-12-30, `CB-008`)** with `Audience = Patients`, **`Automatic Client Distribution = USCDI v3`**, all **22 supported read-only R4 endpoints**, Public Client, **Can Register Dynamic Clients (`JWT Bearer`)**, SMART R4, Redirect URIs `http://127.0.0.1:4123/callback` + `https://chartbridge.access.ly/callback`, 256px icon (`/Developer/Thumbnail?appId=68640`), Summary, Description, Intended Purpose (`Individuals' Access to their EHI`), Intended Users (`Individual/Caregiver`), Website (`https://chartbridge.access.ly/`), Terms (`/terms`), and Privacy (`/privacy`). Waiting on Joe's final legal click on `https://fhir.epic.com/Developer/Edit?appId=68640`.
    - Legacy app `68147` (`ChartBridge MCP (Local Dev)`) — Production Ready, Automatic Client Distribution locked to `None`, untouched.
  - LiveWell (target patient account to connect once `68640` propagates): `joeguerrier@gmail.com`

## Next Gate — Epic App `68640` Production Promotion (`CB-008` Unblocked)
- **Root cause resolved (2026-12-30):** `"An error occurred while updating your account. Please contact Epic on FHIR support to resolve the issue"` (`#PrivacyPolicyError`) was static hidden template markup inside `display: none` `#modal_PrivacyPolicy` on `GET /Developer/Create` (explaining why Emily Klein at `open@epic.com` saw no error in the Dec 24 screenshot), while earlier scripted `Save` clicks had left the 22 `Incoming APIs` unselected or missed real DOM click events. Selecting `Patients` + `USCDI v3` + all 22 read-only R4 endpoints via real DOM clicks created App **`68640`** cleanly on the first `Save`.
- **Staged in Chrome (`127.0.0.1:19222`) at `https://fhir.epic.com/Developer/Edit?appId=68640`:**
  1. *(Optional)* Click `"I understand that customers will have access to my responses and that my answers will be shown to users of my app"` on the Data Use Questionnaire if you want the 2 recommended questionnaires (2021 & 2018) filled before/after promotion.
  2. **Required legal gate (Standing Order #3):** Tick **`"I accept the terms of use of open.epic."`** and click **`"Save & Ready for Production"`** on App **`68640`**.
  3. Wait ~12–24h for Epic's `USCDI v3` Automatic Client Distribution list to propagate to Advocate Aurora / LiveWell, update `EPIC_CLIENT_ID` on VPS/local to `68640`'s Production Client ID, and run `chartbridge-mcp auth epic` with `joeguerrier@gmail.com`.
  4. *(Optional courtesy reply)* Reply to Emily Klein (`open@epic.com`, Dec 30 thread) confirming `/Developer/Create` succeeded and the ticket can be closed.

## Open Dependabot PRs (Not Yet Merged)
- `#3` `actions/checkout` 4 → 7 (CI green)
- `#4` `actions/setup-node` 4 → 7 (CI green)
- `#5` `@types/node` 22 → 26 (CI green)
- `#6` `typescript` 5.9.3 → 7.0.2 (CI **failing** on Node 22 & 24)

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
