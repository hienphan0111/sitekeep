/**
 * SAML 2.0 identity providers (docs/features/SSO.md), stored in system_settings ("auth.saml.providers").
 * Nothing secret is stored: the provider's certificates are public, and SiteKeep neither signs its
 * requests nor asks for encrypted assertions (the response travels over TLS and its assertion must be
 * signed).
 */
import { X509Certificate } from "node:crypto";
import {
  OIDC_ID,
  SAML_DEFAULTS,
  normalizeOidcDomains,
  normalizeSamlCertificates,
  validOidcColor,
  validSamlAttribute,
  type SamlProviderDto,
  type SamlProviderInput,
} from "@sitekeep/shared";
import { getSetting, putSetting } from "../ai/settings.js";
import { badRequest } from "../core/platform/http.js";
import type { Db } from "../db/index.js";
import { msg } from "../i18n/index.js";

export const SAML_SETTINGS_KEY = "auth.saml.providers";
export const SAML_MAX_PROVIDERS = 20;

export type StoredSamlProvider = Omit<SamlProviderDto, "spEntityId" | "acsUrl" | "certificateExpiries" | "spUrlsFromRequest">;

export async function getSamlProviders(db: Db): Promise<StoredSamlProvider[]> {
  const list = await getSetting<StoredSamlProvider[]>(db, SAML_SETTINGS_KEY, []);
  return Array.isArray(list) ? list.map((p) => ({ ...SAML_DEFAULTS, ...p })) : [];
}

export async function getSamlProvider(db: Db, id: string): Promise<StoredSamlProvider | null> {
  return (await getSamlProviders(db)).find((p) => p.id === id) ?? null;
}

export async function putSamlProviders(db: Db, list: StoredSamlProvider[], userId: string | null): Promise<void> {
  await putSetting(db, SAML_SETTINGS_KEY, list, userId);
}

/** This installation's addresses for a provider: entity id (= metadata URL) and Assertion Consumer Service. */
export function samlSpUrls(base: string, id: string): { spEntityId: string; acsUrl: string } {
  const root = `${base.replace(/\/+$/, "")}/api/v1/auth/saml/${id}`;
  return { spEntityId: `${root}/metadata`, acsUrl: `${root}/acs` };
}

/** When a certificate stops being valid (ISO), or null when it cannot be read. */
export function samlCertificateExpiry(pem: string): string | null {
  try {
    return new Date(new X509Certificate(pem).validTo).toISOString();
  } catch {
    return null;
  }
}

/**
 * `fromRequest`: CDE_PUBLIC_URL is not set, so the addresses come from the request's Host header (the
 * administration screen warns: the identity provider must be configured with the public address).
 */
export function toSamlProviderDto(p: StoredSamlProvider, base: string, fromRequest = false): SamlProviderDto {
  return { ...p, ...samlSpUrls(base, p.id), certificateExpiries: p.idpCertificates.map(samlCertificateExpiry), spUrlsFromRequest: fromRequest };
}

/** An https URL (http only on this machine, for development and tests). */
function secureUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
    if (u.username || u.password || u.hash) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Checks and cleans an administrator's input. */
export function cleanSamlInput(input: SamlProviderInput, now = Date.now()): StoredSamlProvider {
  const field = (name: string) => badRequest(msg("auth:errors.samlField", { field: name }));
  if (!OIDC_ID.test(input.id)) throw field("id");
  const idpEntityId = input.idpEntityId.trim();
  if (!idpEntityId || idpEntityId.length > 500) throw field("idpEntityId");
  const idpSsoUrl = secureUrl(input.idpSsoUrl);
  if (!idpSsoUrl) throw field("idpSsoUrl");
  const idpCertificates = normalizeSamlCertificates(input.idpCertificates);
  if (!idpCertificates?.length || idpCertificates.length > 5) throw field("idpCertificates");
  // Each one must be a readable X.509 certificate that has not expired.
  for (const pem of idpCertificates) {
    let cert: X509Certificate;
    try {
      cert = new X509Certificate(pem);
    } catch {
      throw badRequest(msg("auth:errors.samlCertificateInvalid"));
    }
    const until = new Date(cert.validTo);
    if (!(until.getTime() > now)) throw badRequest(msg("auth:errors.samlCertificateExpired", { date: until.toISOString().slice(0, 10) }));
  }
  const allowedDomains = normalizeOidcDomains(input.allowedDomains ?? []);
  // SAML has no "e-mail verified" flag: the provider is trusted for its own domains only, so a list is required.
  if (!allowedDomains?.length) throw badRequest(msg("auth:errors.samlDomainsRequired"));
  for (const a of ["emailAttribute", "nameAttribute", "groupsAttribute"] as const) if (!validSamlAttribute(input[a].trim())) throw field(a);
  if (!validOidcColor(input.buttonColor)) throw field("buttonColor");
  const adminGroup = input.adminGroup?.trim() || null;
  return {
    id: input.id,
    name: input.name.trim().slice(0, 100),
    enabled: input.enabled,
    idpEntityId,
    idpSsoUrl,
    idpCertificates,
    buttonLabel: input.buttonLabel.trim().slice(0, 100),
    buttonColor: input.buttonColor.toLowerCase(),
    allowedDomains,
    createAccounts: input.createAccounts,
    defaultCompanyId: input.defaultCompanyId ?? null,
    emailAttribute: input.emailAttribute.trim(),
    nameAttribute: input.nameAttribute.trim(),
    groupsAttribute: input.groupsAttribute.trim(),
    adminGroup: adminGroup?.slice(0, 200) ?? null,
  };
}
