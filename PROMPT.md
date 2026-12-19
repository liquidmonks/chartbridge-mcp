# chartbridge-mcp Starter Prompt

Copy and paste the prompt below into **Google Antigravity (Desktop/Cloud)**, **Claude (Code/Desktop)**, or **ChatGPT / Codex** to scaffold the v1 repository. No tool-specific lock-in is assumed.

---

```text
You are building `chartbridge-mcp`, an open-source, local-first Model Context Protocol (MCP) server in TypeScript and Node.js. It bridges patient-authorized Epic MyChart / LiveWell records (SMART on FHIR R4) and Google Health API v4 into a single read-only tool surface, plus a Phase 2 `PharmacyAdapter` interface stub.

### Tech Stack
- Runtime: Node.js 22+ & TypeScript (strict mode, ESM)
- MCP SDK: `@modelcontextprotocol/server` (v2) or `@modelcontextprotocol/sdk` (v1.x fallback if needed) with `zod` validation
- Transports: `stdio` (default) + optional loopback-only Streamable HTTP/SSE (`--http`, strictly bound to `127.0.0.1`)
- Local cache: SQLite (`better-sqlite3`) with configurable encryption-at-rest and TTL pruning
- Auth: OAuth 2.0 Authorization Code + PKCE (`S256`) with ephemeral `127.0.0.1` callback listener and OS keychain / AES-256-GCM token vault

### Required Module Layout
- `src/auth/`: `pkce.ts`, `oauth-callback.ts`, `token-store.ts`
- `src/adapters/epic-fhir/`: `discovery.ts`, `client.ts`, `mapper.ts`
- `src/adapters/google-health/`: `client.ts`, `mapper.ts`
- `src/adapters/pharmacy-placeholder/`: `interface.ts` (typed stub, zero network calls)
- `src/storage/`: `db.ts`, `schema.sql`
- `src/mcp/`: `server.ts`, `tools.ts`, `sanitize.ts`
- `fixtures/` (synthetic FHIR R4 & Google Health JSON only), `tests/`, `docs/`

### Integration Rules
- Epic SMART on FHIR R4: discover endpoints via `.well-known/smart-configuration`; patient-facing standalone launch with `launch/patient` + read-only scopes (`patient/Patient.read`, `patient/Condition.read`, `patient/MedicationRequest.read`, `patient/Observation.read`, `patient/AllergyIntolerance.read`, `patient/Immunization.read`, `patient/DocumentReference.read`). Check granted scopes in the token response.
- Google Health API v4: target `health.googleapis.com/v4/` with explicit `googlehealth.*.readonly` scopes; do NOT set `include_granted_scopes=true`. Handle rollup-only data types cleanly without calling `:list`.
- Implement these 7 read-only MCP tools with Zod schemas: `get_patient_summary`, `list_medications`, `list_conditions`, `list_immunizations`, `list_recent_vitals`, `get_visit_notes`, `search_health_records`.

### Security & PHI Guardrails (Strict)
1. Zero telemetry, analytics, crash reporting, or outbound requests to any non-configured host.
2. Never log PHI, OAuth tokens, authorization codes, or raw FHIR payloads to stdout/stderr. On `stdio` transport, route all diagnostics strictly to redacted stderr logs.
3. Refuse to bind `--http` to non-loopback interfaces unless explicitly overridden with a warning.
4. No write/delete/mutate MCP tools in v1.
5. Never commit real credentials, tokens, `.env` files, or real patient data; generate synthetic fixtures only.

Start by scaffolding `package.json`, `tsconfig.json`, `src/adapters/types.ts`, `src/auth/pkce.ts`, `src/mcp/tools.ts`, and one unit test suite using synthetic FHIR R4 fixtures. Ask before installing external packages beyond the core stack above.
```
