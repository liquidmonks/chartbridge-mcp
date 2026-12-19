# Security Policy

ChartBridge MCP handles people's own health records on their own machines. We take that seriously.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

- Use GitHub's **private vulnerability reporting** on this repository (Security → *Report a vulnerability*).
- Include steps to reproduce, affected version/commit, and impact. **Never include real patient data, real tokens, or real credentials** in a report; use synthetic data.
- We aim to acknowledge reports within **5 business days** and to share a remediation plan within **30 days**.
- We support coordinated disclosure and will credit reporters who wish to be named.

## Supported versions

| Version | Supported |
| :--- | :--- |
| `0.x` (pre-1.0, `main`) | ✅ latest release only |

## Scope & threat model (v1)

ChartBridge MCP is a **local process** started by the user's AI client. Liquid Monks operates **no servers** that receive, process, or store health records.

**Assets:** OAuth access/refresh tokens, the patient FHIR ID, cached normalized health records, the local vault key.

**In scope**

- Leakage of tokens, authorization codes, PKCE verifiers, or PHI via logs, stdout, error messages, or MCP tool output.
- Weaknesses in the PKCE / state handling or the loopback OAuth redirect listener (CSRF, code injection, open redirect).
- Weaknesses in the AES-256-GCM token vault or encrypted cache (key handling, nonce reuse, tamper detection, file permissions).
- The optional HTTP transport becoming reachable beyond loopback, or DNS-rebinding / cross-origin access to it.
- Any outbound network request to a host other than the user-configured FHIR server and Google Health / Google OAuth endpoints (zero-telemetry violations).
- Any code path that writes, deletes, or mutates data at Epic or Google (v1 is strictly read-only).
- Supply-chain issues in our direct dependencies.

**Out of scope**

- Vulnerabilities in Epic, MyChart, a health system's FHIR server, Google Health API, or Google OAuth themselves — report those to the vendor.
- Attacks requiring an already-compromised user account or OS (malware running as the same user can read the user's files and memory).
- Prompt-injection behavior of third-party AI clients/models, except where ChartBridge output makes it materially worse.
- Issues in forks or modified builds.

## Built-in protections

- OAuth 2.0 Authorization Code + PKCE (`S256` only), fresh `state` per login with constant-time comparison, loopback-only one-shot redirect listener with timeout.
- Minimal, read-only scopes; granted scopes are verified and ungranted resources are skipped.
- Tokens sealed with AES-256-GCM (provider-bound AAD) in a `0600` file inside a `0700` directory; optional scrypt-derived passphrase key.
- Cached records sealed per row with AES-256-GCM by default; no plaintext full-text index or clinical dates on disk; TTL pruning and `secure_delete`.
- stdout reserved for MCP JSON-RPC; diagnostics are redacted JSON lines on stderr; tool arguments/results are never logged.
- HTTP transport binds to `127.0.0.1` and refuses other interfaces unless `--allow-non-loopback` is passed (with a warning); Host/Origin validation; JSON body size cap.
- A static test audits `src/` for any non-allowlisted hostnames.
