# chartbridge-mcp — Open-Source v1 Technical Blueprint

Local-first architecture, repository layout, SMART on FHIR R4 specification, MCP tool surface, starter prompt, and pre-launch checklist for Liquid Monks' public GitHub project bridging **Epic MyChart / LiveWell** and **Google Health API v4**.

| Metric | Target |
| :--- | :--- |
| PHI stored on Liquid Monks servers | **0** |
| Read-only MCP tools (v1) | **7** |
| Minimal FHIR R4 read scopes | **7** |
| Data bridges + Phase 2 stub | **2 + 1** |

---

## 1. Executive Overview & Product Phasing

Shipping v1 as a bring-your-own-credentials (BYO) local process lets developers query clinical and wearable records directly from desktop AI clients without turning Liquid Monks into a HIPAA-covered cloud custodian.

### Phase 1 · Local-First v1
- **Epic MyChart / LiveWell** (SMART on FHIR R4) and **Google Health API v4** run locally via `stdio` or loopback HTTP (`127.0.0.1`).
- Users supply their own OAuth Client IDs and store encrypted tokens and cached records on disk.
- Includes a typed `PharmacyAdapter` interface stub with zero live pharmacy scraping or credentials.

### Phase 2 · Expansion
- **Retail pharmacy adapters** (CVS, Walgreens, Express Scripts) built against the v1 adapter contract.
- Optional hosted web/mobile companion.
- Moving data off-device triggers Business Associate Agreement (BAA), HIPAA security rule, audit logging, and formal security review requirements before launch.

---

## 2. Recommended Repository Structure

Use a single TypeScript/Node.js package first (split into a monorepo only when Phase 2 adds a web client). Core domain logic stays decoupled from MCP transport and vendor APIs.

```text
chartbridge-mcp/
├── src/
│   ├── index.ts                      # CLI entrypoint (--stdio | --http)
│   ├── auth/
│   │   ├── pkce.ts                   # S256 verifier/challenge + state
│   │   ├── oauth-callback.ts         # Ephemeral 127.0.0.1 redirect listener
│   │   └── token-store.ts            # OS keychain / AES-256-GCM vault
│   ├── adapters/
│   │   ├── types.ts                  # Shared normalized health record interfaces
│   │   ├── epic-fhir/
│   │   │   ├── discovery.ts          # .well-known/smart-configuration loader
│   │   │   ├── client.ts             # FHIR R4 HTTP client + pagination
│   │   │   └── mapper.ts             # US Core R4 -> normalized records
│   │   ├── google-health/
│   │   │   ├── client.ts             # health.googleapis.com/v4 REST client
│   │   │   └── mapper.ts             # Intervals, samples, dailies -> vitals
│   │   └── pharmacy-placeholder/
│   │       └── interface.ts          # Phase 2 PharmacyAdapter contract & stub
│   ├── storage/
│   │   ├── db.ts                     # SQLite encrypted cache + TTL pruning
│   │   └── schema.sql                # Normalized local cache tables
│   └── mcp/
│       ├── server.ts                 # @modelcontextprotocol/server wiring
│       ├── tools.ts                  # Zod schemas + read-only tool handlers
│       └── sanitize.ts               # Error redaction (never log PHI/tokens)
├── fixtures/                         # Synthetic FHIR R4 & Health API JSON
├── tests/                            # Unit + contract tests against fixtures
├── docs/                             # Epic & Google Cloud setup walkthroughs
├── LICENSE                           # Apache-2.0 or MIT
└── SECURITY.md                       # Threat model + local-only boundaries
```

---

## 3. Epic SMART on FHIR R4 Integration Blueprint

Epic patient-facing integrations use a **Standalone Launch** with Authorization Code + PKCE (`S256`) against FHIR R4.

1. **Register the app.** Create a patient-facing app at [Epic Developer Apps](https://fhir.epic.com/Developer/Apps). Set launch type to Standalone, configure a loopback redirect URI (e.g., `http://127.0.0.1:4123/callback`), and select FHIR R4.
2. **Discover endpoints dynamically.** Fetch `{fhirBaseUrl}/.well-known/smart-configuration` at runtime to resolve `authorization_endpoint` and `token_endpoint` for any Epic health system (including LiveWell).
3. **Run Authorization Code + PKCE.** Generate a fresh random `state` and `code_verifier` per login, send the SHA-256 `code_challenge` with `code_challenge_method=S256`, and request `launch/patient` plus the narrow read scopes below.
4. **Request minimal read scopes only.** Request:
   - `patient/Patient.read`
   - `patient/Condition.read`
   - `patient/MedicationRequest.read`
   - `patient/Observation.read`
   - `patient/AllergyIntolerance.read`
   - `patient/Immunization.read`
   - `patient/DocumentReference.read`
   
   Verify granted scopes in the token response rather than assuming all were approved.
5. **Encrypt tokens locally.** Store access/refresh tokens and the returned `patient` FHIR ID via the OS keychain (with an AES-256-GCM encrypted file fallback keyed by a user-local secret). Bind refresh logic cleanly and surface re-auth prompts when `offline_access` is unavailable or expired.

### Google Health API v4 Notes
- Target `health.googleapis.com/v4/` with explicit `googlehealth.*.readonly` scopes.
- Omit `include_granted_scopes=true` so legacy Google Fit scopes do not trigger data-plane `403` errors.
- Handle the six rollup-only data types (`floors`, `total-calories`, `active-minutes`, `calories-in-heart-rate-zone`, `time-in-heart-rate-zone`, `daily-heart-rate-zones`) cleanly without calling `:list`.

---

## 4. Core MCP Tool Surface (Read-Only in v1)

Every v1 tool validates arguments with Zod, enforces read-only queries against normalized Epic R4 and Google Health v4 records, and returns structured JSON with source attribution and timestamps. No write, delete, or message-send tools exist in v1.

| Tool name | Inputs | Output |
| :--- | :--- | :--- |
| `get_patient_summary` | `includeSources?: string[]` | Demographics, allergies, active condition/medication counts, last sync timestamps. |
| `list_medications` | `status?: "active" \| "stopped" \| "all"` | Medication name, dose, frequency, prescriber, status, and FHIR reference ID. |
| `list_conditions` | `clinicalStatus?: string` | Condition display text, ICD-10/SNOMED codes, onset date, and verification status. |
| `list_immunizations` | `sinceDate?: string` | Vaccine name, CVX code, administration date, status, and lot metadata if present. |
| `list_recent_vitals` | `type?: string, days?: number` | Merged Epic observations and Google Health v4 vitals (HR, BP, SpO2, weight, sleep). |
| `get_visit_notes` | `documentId?: string, limit?: number` | Clinical note titles, dates, authors, and sanitized text extracted from `DocumentReference`. |
| `search_health_records` | `query: string, category?: string` | Ranked local full-text matches across cached conditions, meds, labs, vitals, and notes. |

---

## 5. Starter Prompt

See **[PROMPT.md](./PROMPT.md)** for the full copy-and-paste starter prompt designed to work directly in Google Antigravity Desktop/Cloud, Claude (Code/Desktop), or ChatGPT/Codex.

---

## 6. Pre-Launch Checklist for Public GitHub

> **Boundary Statement Required in README:** State plainly that `chartbridge-mcp` is an open-source local software tool—**not** a medical device, clinical decision-support tool, or HIPAA-covered cloud service. Liquid Monks does not operate servers that receive, process, or store user health records in v1.

- [ ] **LICENSE file committed** (Apache-2.0 or MIT) — includes standard liability and warranty disclaimers matching README wording.
- [ ] **SECURITY.md published** — defines responsible disclosure contact, local threat model, and out-of-scope third-party EHR issues.
- [ ] **Zero telemetry verified** — audit dependencies and code to confirm outbound traffic hits only user-configured FHIR and Google Health endpoints.
- [ ] **Synthetic mock FHIR fixtures only** — verify `fixtures/` and `tests/` use fabricated data (e.g., Synthea-style bundles) with zero real PHI or tokens.
- [ ] **Client config & secret hygiene** — add `.env.example`, strict `.gitignore` for `*.db`/`*.sqlite`/tokens, and setup docs for Antigravity, Claude, and Codex.

---

## Sources

1. [Epic on FHIR Documentation](https://fhir.epic.com/Documentation) — SMART on FHIR R4 standalone launch, PKCE, and patient-facing registration.
2. [Google Health API Setup & OAuth](https://developers.google.com/health/setup) — Google Cloud project setup, OAuth consent, and read scopes.
3. [Google Health API v4 RPC Reference](https://developers.google.com/health/reference/rpc/google.devicesandservices.health.v4) — Package `google.devicesandservices.health.v4` methods and scopes.
4. [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) — Official v2 (`@modelcontextprotocol/server`) and v1.x packages.
