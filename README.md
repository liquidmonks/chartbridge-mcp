# ChartBridge MCP

[![CI](https://github.com/liquidmonks/chartbridge-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/liquidmonks/chartbridge-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Open-source, local-first [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that connects AI assistants (Claude, ChatGPT/Codex, Gemini/Antigravity) to **your own** **Epic MyChart / LiveWell** records (SMART on FHIR R4) and **Google Health API v4** data. You bring your own OAuth app, nothing goes to a cloud relay, and every tool is read-only. By **Liquid Monks**.

> [!IMPORTANT]
> **ChartBridge MCP is not a medical device, not a clinical decision-support tool, and not a HIPAA-covered cloud service.** It's open-source software that runs entirely on your own computer. Liquid Monks runs no servers that receive, process, or store your health records. AI output based on your records can be wrong. Always check health decisions with a licensed healthcare professional.

---

## Why ChartBridge MCP?

- **100% local-first.** Runs on your machine over `stdio`, or over loopback-only HTTP on `127.0.0.1`.
- **Bring your own OAuth.** You register your own Epic app and your own Google Cloud OAuth client. ChartBridge ships no credentials.
- **Encrypted at rest.** OAuth tokens and the cached records are encrypted with AES-256-GCM on disk.
- **Strictly read-only (v1).** It has no write, delete, or message-sending tools.
- **Zero telemetry.** No analytics, crash reporting, or calls to any host you didn't configure. A test in CI enforces this.

---

## Requirements

- Node.js **22.12+**
- An Epic on FHIR developer account (free), for the sandbox or a real health system's patient-access endpoint
- Optional: a Google Cloud project with the Google Health API enabled

## Quick start

```bash
git clone https://github.com/liquidmonks/chartbridge-mcp.git
cd chartbridge-mcp
npm ci
npm run build
cp .env.example .env        # fill in YOUR client IDs; never commit .env
```

```bash
node dist/index.js auth epic      # OAuth 2.0 + PKCE in your browser (URL printed to the terminal)
node dist/index.js auth google    # optional
node dist/index.js sync           # fetch & cache records locally (encrypted)
node dist/index.js status         # what's connected, how access renews, last sync
node dist/index.js renew epic     # renew access now (checks lasting access works)
node dist/index.js serve          # MCP over stdio (what AI clients launch)
```

Then add ChartBridge to your AI client. See **[docs/client-config.md](./docs/client-config.md)** for Claude, Codex, and Antigravity snippets.

### Try it with the Epic on FHIR sandbox (synthetic patients)

1. At [fhir.epic.com → Build Apps](https://fhir.epic.com/Developer/Apps), create a **patient-facing** app. Make it a **public client**, tick **Can Register Dynamic Clients** (JWT Bearer) so access lasts without hourly sign-ins, select **R4**, and click **Save & Ready for Sandbox**.
2. Enable the R4 read/search APIs for `Patient`, `Condition`, `MedicationRequest`, `Observation`, `AllergyIntolerance`, `Immunization`, and `DocumentReference`.
3. Set the redirect URI to `http://127.0.0.1:4123/callback`.
4. In `.env`, set:
   - `EPIC_FHIR_BASE_URL=https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4`
   - `EPIC_CLIENT_ID=<your Non-Production Client ID>`
5. Run `node dist/index.js auth epic`, open the printed URL, and sign in as one of the **sandbox test patients** that Epic publishes in its [documentation](https://fhir.epic.com/Documentation). These are fictional people.
6. Run `node dist/index.js sync`, then ask your AI client: *"Summarize my record"* or *"What medications am I on?"*

The full walkthrough and troubleshooting are in **[docs/epic-sandbox.md](./docs/epic-sandbox.md)**. Google setup is in **[docs/google-health-setup.md](./docs/google-health-setup.md)**.

---

## MCP tools (read-only)

Every tool validates its input with Zod and reads **only from the local encrypted cache**. Tools make no network calls. Each returns structured JSON with source attribution (`epic-fhir` / `google-health`, resource reference, fetch time) and last-sync timestamps.

| Tool | Inputs | Returns |
| :--- | :--- | :--- |
| `get_patient_summary` | `includeSources?` | Demographics, allergies, active condition/medication counts, last sync times |
| `list_medications` | `status?: active \| stopped \| all` | Name, dose, frequency, route, prescriber, status, FHIR reference |
| `list_conditions` | `clinicalStatus?` | Display text, ICD-10/SNOMED codes, onset date, verification status |
| `list_immunizations` | `sinceDate?: YYYY-MM-DD` | Vaccine, CVX code, date, status, lot metadata |
| `list_recent_vitals` | `type?`, `days?`, `limit?` | Epic vital signs merged with Google Health vitals (HR, BP, SpO2, weight, sleep, steps) |
| `get_visit_notes` | `documentId?`, `limit?` | Note titles, dates, authors, and sanitized text from `DocumentReference` |
| `search_health_records` | `query`, `category?`, `limit?` | Ranked local matches across conditions, meds, allergies, immunizations, vitals, notes |

All tools are annotated `readOnlyHint: true` and `destructiveHint: false`.

---

## Architecture

```text
Desktop AI Client (Antigravity / Claude / ChatGPT / Codex)
        │  stdio (default)  or  loopback Streamable HTTP (127.0.0.1)
        ▼
┌───────────────────────────────────────────────────────────────┐
│                    chartbridge-mcp (local)                    │
│  MCP tools (Zod, read-only) ──► SQLite cache (AES-256-GCM)    │
│                                      ▲                        │
│  `sync` / `auth` CLI ── PKCE OAuth ──┤── token vault (AES-GCM)│
│        │                             │                        │
│        ▼                             │                        │
│  Epic SMART on FHIR R4   Google Health API v4   Pharmacy stub │
│  (MyChart / LiveWell)    (vitals & sleep)       (Phase 2)     │
└───────────────────────────────────────────────────────────────┘
```

```text
src/
├── index.ts                     CLI: serve | auth | sync | status | renew | logout
├── config.ts                    Zod-validated env config (BYO credentials)
├── logger.ts                    Redacted, stderr-only JSON logger
├── security/                    AES-256-GCM helpers, local vault key
├── auth/                        PKCE, OAuth primitives, loopback callback, token vault, login flows,
│                                Epic dynamic client registration (device key + JWT bearer)
├── adapters/
│   ├── types.ts                 Normalized records + source attribution
│   ├── epic-fhir/               SMART discovery, GET-only FHIR client, US Core mappers
│   ├── google-health/           v4 REST client (rollup-aware), mappers
│   └── pharmacy-placeholder/    Phase 2 PharmacyAdapter interface (no network, no scraping)
├── storage/                     SQLite cache (encrypted rows, TTL), in-memory search
├── sync/                        Adapter orchestration → cache
└── mcp/                         Server wiring, tools, sanitization, loopback HTTP guard
fixtures/                        Synthetic FHIR R4 & Google Health JSON only
tests/                           Vitest suites (offline; mock fetch fails on unexpected hosts)
```

More detail lives in **[BLUEPRINT.md](./BLUEPRINT.md)**. The original starter prompt is in **[PROMPT.md](./PROMPT.md)**.

---

## Security & privacy

- **Zero PHI on Liquid Monks servers.** OAuth and FHIR/Health API calls go directly from your machine to the providers you configure.
- **Minimal read-only scopes.** These are `launch/patient` plus `patient/{Patient,Condition,MedicationRequest,Observation,AllergyIntolerance,Immunization,DocumentReference}.read`, and the Google `googlehealth.*.readonly` scopes. ChartBridge checks which scopes were actually granted and skips any resource you didn't approve.
- **PKCE `S256` only.** Each login gets a fresh `state`, compared in constant time. The one-shot redirect listener only accepts loopback connections.
- **Encrypted storage.** Tokens and each cached record are sealed with AES-256-GCM, inside a `0700` data directory with `0600` files. The key comes from a random local key file or from your `CHARTBRIDGE_VAULT_KEY` passphrase (scrypt). An OS keychain backend is planned.
- **Redacted logging.** stdout carries MCP traffic only. Diagnostics go to stderr, and tokens, codes, and tool arguments/results are never logged.
- **Loopback enforcement.** `--http` won't bind to a non-loopback interface unless you pass `--allow-non-loopback`, and it checks `Host`/`Origin` headers.

See **[SECURITY.md](./SECURITY.md)** for the threat model and how to report a vulnerability.

---

## Development

```bash
npm run typecheck   # tsc --noEmit (strict)
npm run lint        # eslint (no-console enforced)
npm test            # vitest, synthetic fixtures only, fully offline
npm run build       # emit dist/
npm run check       # typecheck + lint + test
```

CI runs typecheck, lint, tests, and build on every pull request (Node 22 & 24). Please read **[CONTRIBUTING.md](./CONTRIBUTING.md)** first. Rule #1: **never commit real patient data or real credentials.**

## Roadmap

- **Phase 1 (this release):** Epic SMART on FHIR R4 + Google Health v4, 7 read-only tools, encrypted local storage, Phase 2 pharmacy interface stub.
- **Phase 2 (planned):** retail pharmacy adapters (CVS, Walgreens, Express Scripts) built on the `PharmacyAdapter` interface using official APIs, plus an OS keychain token backend. A hosted companion app is deferred until HIPAA BAA, Security Rule, audit-logging, and formal security review requirements are met.

## License

[MIT](./LICENSE) © 2026 Liquid Monks. Provided "as is", without warranty of any kind. See the license for the full disclaimer.
