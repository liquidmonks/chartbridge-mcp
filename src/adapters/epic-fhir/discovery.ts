/**
 * SMART App Launch discovery: `{fhirBaseUrl}/.well-known/smart-configuration`.
 */
import { z } from "zod";
import type { FetchLike } from "../../auth/oauth.js";

export const SmartConfigurationSchema = z
  .object({
    authorization_endpoint: z.url(),
    token_endpoint: z.url(),
    issuer: z.string().optional(),
    jwks_uri: z.string().optional(),
    scopes_supported: z.array(z.string()).optional(),
    response_types_supported: z.array(z.string()).optional(),
    code_challenge_methods_supported: z.array(z.string()).optional(),
    capabilities: z.array(z.string()).optional(),
    revocation_endpoint: z.string().optional(),
  })
  .passthrough();

export type SmartConfiguration = z.infer<typeof SmartConfigurationSchema>;

/** HTTPS is required except for loopback hosts (local mock servers in development). */
export function assertSecureUrl(raw: string, label: string): URL {
  const url = new URL(raw);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) {
    throw new Error(`${label} must use https:// (got ${url.protocol})`);
  }
  return url;
}

export function smartConfigurationUrl(fhirBaseUrl: string): string {
  const base = assertSecureUrl(fhirBaseUrl, "FHIR base URL");
  const path = base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`;
  return new URL(`${path}.well-known/smart-configuration`, base.origin).toString();
}

export async function discoverSmartConfiguration(
  fhirBaseUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<SmartConfiguration> {
  const res = await fetchImpl(smartConfigurationUrl(fhirBaseUrl), {
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (!res.ok) throw new Error(`SMART discovery failed (HTTP ${res.status})`);
  const parsed = SmartConfigurationSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error("SMART discovery document is missing required endpoints");
  const cfg = parsed.data;

  assertSecureUrl(cfg.authorization_endpoint, "authorization_endpoint");
  assertSecureUrl(cfg.token_endpoint, "token_endpoint");

  const methods = cfg.code_challenge_methods_supported;
  if (methods && !methods.includes("S256")) {
    throw new Error("Authorization server does not advertise PKCE S256 support");
  }
  return cfg;
}
