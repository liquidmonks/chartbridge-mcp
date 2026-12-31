# Testing with the Epic on FHIR sandbox

The Epic on FHIR sandbox is a public test environment populated with **synthetic test patients**. Use it to try ChartBridge MCP end to end without touching anyone's real records.

> [!IMPORTANT]
> Only use Epic's published sandbox test patients here. Never sign in with a real MyChart account against the sandbox, and never paste real records into issues or tests.

## 1. Register a patient-facing app

1. Sign in at [Epic on FHIR → Build Apps](https://fhir.epic.com/Developer/Apps) and create a new app.
2. **Application audience:** Patients.
3. **Incoming APIs:** pick the **R4** *read* / *search* APIs for:
   `Patient`, `Condition`, `MedicationRequest`, `Observation`, `AllergyIntolerance`, `Immunization`, `DocumentReference`.
   Don't add any create/update APIs; ChartBridge v1 is read-only.
4. **Redirect URI:** `http://127.0.0.1:4123/callback` (it must exactly match `EPIC_REDIRECT_URI`).
5. Register it as a **public client**. ChartBridge uses PKCE and never needs a client secret for Epic.
6. Tick **Can Register Dynamic Clients** and choose the **JWT Bearer** grant type. This is how ChartBridge keeps access without you signing in every hour (see [Lasting access](#lasting-access) below). Epic doesn't allow this together with **Is Confidential Client**, so leave that unticked.
7. Select **SMART on FHIR version R4**, then click **Save & Ready for Sandbox**. Copy the **Non-Production Client ID**.

Saving alone isn't enough: until the app is marked **Ready for Sandbox**, Epic rejects sign-in. Changes can then take up to about an hour to reach the sandbox. If login fails with an unknown-client or "something went wrong" error, wait and try again.

## 2. Configure ChartBridge

```bash
cp .env.example .env
```

Set the following in `.env`:

```ini
EPIC_FHIR_BASE_URL=https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4
EPIC_CLIENT_ID=<your non-production client id>
EPIC_REDIRECT_URI=http://127.0.0.1:4123/callback
```

## 3. Sign in and sync

```bash
npm run build
node dist/index.js auth epic
```

1. ChartBridge reads `…/.well-known/smart-configuration` to find the authorize and token endpoints.
2. It prints an authorization URL to the terminal (stderr). Open it in your browser.
3. Sign in as one of the **sandbox test patients** listed on Epic's [Documentation → Launching your app / test data](https://fhir.epic.com/Documentation) pages. Their usernames and passwords are published there and are **not** real people.
4. Approve the requested read-only access. The browser redirects to `127.0.0.1:4123`, and ChartBridge exchanges the code using the PKCE verifier.
5. The terminal reports any scopes that were **not** granted. Tools for those resource types will simply return fewer records.

```bash
node dist/index.js sync     # pull & cache records (encrypted at rest)
node dist/index.js status   # see what is connected, how access renews, and when it last synced
```

### Lasting access

Epic doesn't give refresh tokens to public (PKCE) apps. Instead, when the app has **Can Register Dynamic Clients** ticked, the sign-in returns a one-time token with the `system/DynamicClient.register` scope. ChartBridge then, automatically:

1. Generates an RSA key pair on this machine. The private key never leaves it and is stored inside the encrypted token vault.
2. Registers the public key with Epic as a *dynamic client* for this install.
3. Gets new access tokens with the JWT bearer grant (a short-lived RS384 assertion signed by that key) whenever the current one expires.

This keeps working for the access period the patient chose on Epic's approval screen. When that period ends, ChartBridge asks you to run `auth epic` again. To check renewal right now:

```bash
node dist/index.js renew epic
```

## 4. Query from an MCP client

Point your AI client at `node /absolute/path/to/chartbridge-mcp/dist/index.js serve` (see [client-config.md](./client-config.md)) and try:

- "Summarize my patient record" → `get_patient_summary`
- "What medications am I on?" → `list_medications`
- "Show my vitals from the last 90 days" → `list_recent_vitals` with `days: 90`

## 5. Clean up

```bash
node dist/index.js logout all   # deletes stored tokens and the local cache
```

## Troubleshooting

| Symptom | Likely cause |
| :--- | :--- |
| `SMART discovery failed (HTTP 404)` | `EPIC_FHIR_BASE_URL` is wrong. It must be the FHIR **R4** base. |
| `State mismatch` | You opened an old login URL. Re-run `auth epic`. |
| `did not include a patient context` | The app isn't patient-facing, or `launch/patient` wasn't granted. |
| `dynamic client registration is not enabled` | Tick **Can Register Dynamic Clients** (JWT Bearer) on the app, click **Save & Ready for Sandbox**, wait up to an hour, then run `logout epic` and `auth epic` again. Until then, re-run `auth epic` when the token expires. |
| `Could not set up lasting access` | Epic refused the registration. Check the app is not marked confidential and that the change has reached the sandbox, then sign in again. |
| `session has expired. Run: chartbridge-mcp auth epic` | The access period the patient approved has ended (or the dynamic client was revoked). Sign in again. |
| `Skipped <Resource>: scope not granted` | That API isn't enabled on your app, or the patient declined it. |
