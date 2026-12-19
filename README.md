# chartbridge-mcp

Open-source, local-first [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server connecting AI agents (Claude, ChatGPT, Gemini, Antigravity) to **Epic MyChart / LiveWell** medical records (SMART on FHIR R4) and **Google Health API v4** data. BYO OAuth, zero cloud PHI storage. By **Liquid Monks**.

> **Important Disclaimer:** `chartbridge-mcp` is an open-source, local-first software project—**not** a medical device, clinical decision-support tool, or HIPAA-covered cloud service. Liquid Monks does not operate servers that receive, process, or store your health records in v1. Always verify clinical decisions with a licensed healthcare professional.

---

## Why chartbridge-mcp?

Modern AI assistants can help you understand lab trends, summarize visit notes, and organize health questions—but only if they can safely read your records. Most integrations push Protected Health Information (PHI) through third-party cloud relays. **chartbridge-mcp** flips the model:

- **100% Local-First:** Runs directly on your machine over `stdio` or loopback-only HTTP (`127.0.0.1`).
- **Bring Your Own OAuth (BYO):** You register your own Epic Developer App and Google Cloud OAuth Client ID. Tokens and cached records stay encrypted locally on disk.
- **Strictly Read-Only (v1):** Zero write, delete, or message-sending tools in v1.
- **Zero Telemetry:** No analytics, crash reporting, or outbound calls to any non-configured host.

---

## Product Phasing

### Phase 1 — Local-First v1 (Current)
- **Epic MyChart / LiveWell:** Patient-facing Standalone Launch via SMART on FHIR R4 (Authorization Code + PKCE `S256`).
- **Google Health API v4:** Wearable & wellness vitals via REST (`health.googleapis.com/v4/`).
- **7 Read-Only MCP Tools:** `get_patient_summary`, `list_medications`, `list_conditions`, `list_immunizations`, `list_recent_vitals`, `get_visit_notes`, and `search_health_records`.
- **Encrypted Local Storage:** OS keychain (with AES-256-GCM fallback) for OAuth tokens + SQLite local cache with TTL pruning.
- **Phase 2 Interface Stub:** Typed `PharmacyAdapter` contract with zero live pharmacy scraping or credentials.

### Phase 2 — Expansion (Planned)
- **Retail Pharmacy Adapters:** CVS, Walgreens, and Express Scripts integrations implementing the v1 `PharmacyAdapter` interface.
- **Optional Hosted Companion:** Web/mobile companion app—deferred until formal HIPAA Business Associate Agreement (BAA), security rule, audit logging, and compliance review requirements are met.

---

## Architecture Summary

```text
Desktop AI Client (Antigravity / Claude / ChatGPT / Codex)
        │  stdio (default)  or  loopback HTTP/SSE (127.0.0.1)
        ▼
┌──────────────────────────────────────────────────────────┐
│                 chartbridge-mcp (Local)                  │
│  ┌─────────────┐  ┌──────────────────┐  ┌─────────────┐  │
│  │  MCP Tools  │  │  PKCE OAuth &    │  │   SQLite    │  │
│  │ (Zod, RO)   │  │  Token Vault     │  │ Local Cache │  │
│  └──────┬──────┘  └────────┬─────────┘  └──────┬──────┘  │
│         │                  │                   │         │
│         ▼                  ▼                   ▼         │
│  Epic SMART on FHIR R4     Google Health API v4  Stub    │
│  (MyChart / LiveWell)      (Vitals & Dailies)  (Phase 2) │
└──────────────────────────────────────────────────────────┘
```

---

## Documentation

- **[BLUEPRINT.md](./BLUEPRINT.md)** — Full v1 technical architecture, TypeScript repository layout, Epic SMART on FHIR R4 integration steps, Google Health API v4 notes, complete MCP tool surface, and pre-launch checklist.
- **[PROMPT.md](./PROMPT.md)** — Standalone copy-and-paste starter prompt ready for Google Antigravity Desktop/Cloud, Claude (Code/Desktop), or ChatGPT/Codex.

---

## Security & Privacy Stance

- **Zero PHI on Liquid Monks servers:** All OAuth exchanges and FHIR/Health API fetches happen directly between your machine and your chosen providers.
- **Minimal read-only scopes:** Requests only necessary read scopes (`patient/Patient.read`, `patient/Condition.read`, `patient/MedicationRequest.read`, `patient/Observation.read`, `patient/AllergyIntolerance.read`, `patient/Immunization.read`, `patient/DocumentReference.read`).
- **Redacted logging:** Diagnostics route strictly to redacted `stderr` logs; tokens, authorization codes, and raw FHIR payloads are never printed.
- **Loopback enforcement:** `--http` refuses to bind to non-loopback interfaces unless explicitly overridden.

---

## License

Planned open-source license: **Apache-2.0** or **MIT** (see pre-launch checklist in [BLUEPRINT.md](./BLUEPRINT.md)).
