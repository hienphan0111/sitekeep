/**
 * Enterprise single sign-on (docs/features/SSO.md): SAML 2.0 identity providers and the e-mail domain
 * rules that send people to their organisation's provider (OpenID Connect or SAML) and can make it
 * the only way in.
 */
import { emailMatchesGoogleDomains, normalizeGoogleDomain } from "./google-auth.js";

/** A SAML 2.0 identity provider as the administrator sees it. */
export interface SamlProviderDto {
  /** Short id in the URLs ("entra-saml" → /api/v1/auth/saml/entra-saml/start). */
  id: string;
  /** Shown in the provider list and the audit log ("Contoso Entra ID (SAML)"). */
  name: string;
  enabled: boolean;
  /** The identity provider's entity id (Issuer of its responses). */
  idpEntityId: string;
  /** The identity provider's single sign-on URL (HTTP-Redirect binding). */
  idpSsoUrl: string;
  /** Its signing certificates, PEM (more than one during a certificate rollover). */
  idpCertificates: string[];
  /** Text of the sign-in button. */
  buttonLabel: string;
  /** Colour of the button's icon, #rrggbb. */
  buttonColor: string;
  /** Only addresses in these domains (and their subdomains) may sign in. Required: at least one. */
  allowedDomains: string[];
  /** Create an account at the first sign-in (off: only existing and invited users). */
  createAccounts: boolean;
  /** Company of accounts created at sign-in. */
  defaultCompanyId: string | null;
  /** Attribute with the e-mail address; empty = the NameID. */
  emailAttribute: string;
  /** Attribute with the display name; empty = none. */
  nameAttribute: string;
  /** Attribute with the user's groups; empty = none. */
  groupsAttribute: string;
  /** Members of this group become system administrators at sign-in; null = off (default). */
  adminGroup: string | null;
  /** Computed: this installation's entity id (also the metadata address). */
  spEntityId: string;
  /** Computed: the Assertion Consumer Service URL to register at the provider. */
  acsUrl: string;
  /** Computed: when each of `idpCertificates` expires (ISO), null when one cannot be read. */
  certificateExpiries: (string | null)[];
  /**
   * Computed: CDE_PUBLIC_URL is not set, so spEntityId and acsUrl come from the address the request
   * used (the Host header). The administration screen warns: set CDE_PUBLIC_URL before going live.
   */
  spUrlsFromRequest: boolean;
}

/** POST / PUT body. */
export type SamlProviderInput = Omit<SamlProviderDto, "spEntityId" | "acsUrl" | "certificateExpiries" | "spUrlsFromRequest">;

/** What an identity provider's metadata XML gives (POST /admin/saml-providers/parse-metadata). */
export interface SamlIdpMetadataDto {
  idpEntityId: string;
  idpSsoUrl: string;
  idpCertificates: string[];
}

export const SAML_DEFAULTS = {
  enabled: true,
  buttonColor: "#0f766e",
  createAccounts: false,
  defaultCompanyId: null as string | null,
  /** Entra ID's e-mail claim; Okta and Google send what the administrator maps, often "email". */
  emailAttribute: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  nameAttribute: "http://schemas.microsoft.com/identity/claims/displayname",
  groupsAttribute: "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups",
  adminGroup: null as string | null,
};

const ATTRIBUTE = /^[A-Za-z0-9_:./#-]{0,300}$/;

export function validSamlAttribute(name: string): boolean {
  return ATTRIBUTE.test(name);
}

/** The PEM blocks of a text (or a bare base64 certificate) as PEM certificates; null when one is not. */
export function normalizeSamlCertificates(list: readonly string[]): string[] | null {
  const out: string[] = [];
  for (const raw of list) {
    const text = raw.trim();
    if (!text) continue;
    const blocks = text.includes("-----BEGIN") ? [...text.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)].map((m) => m[1]!) : [text];
    if (!blocks.length) return null;
    for (const b of blocks) {
      const body = b.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body) || body.length < 200 || body.length > 20000) return null;
      const pem = `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----`;
      if (!out.includes(pem)) out.push(pem);
    }
  }
  return out;
}

/** A provider reference of a domain rule: "oidc:<id>" or "saml:<id>". */
export type SsoProviderRef = `oidc:${string}` | `saml:${string}`;

/** One e-mail domain rule (Administration → Sign-in Security → Single Sign-on Domains). */
export interface SsoDomainDto {
  /** "contoso.com"; also matches subdomains ("eu.contoso.com"). */
  domain: string;
  provider: SsoProviderRef;
  /**
   * Single sign-on is the only way in for these addresses: no password, no Google, no other provider,
   * no invitation accepted with a password. System administrators keep their password (break-glass).
   */
  required: boolean;
}

export const SSO_MAX_DOMAINS = 200;

/** GET /auth/sso/route?email=… : where to send this address, or nothing. */
export interface SsoRouteDto {
  provider: SsoProviderRef | null;
  label?: string;
  color?: string;
  /** Start of the provider's flow (append ?notice=<version> like the buttons). */
  url?: string;
  required?: boolean;
}

export function isSsoProviderRef(v: string): v is SsoProviderRef {
  return /^(oidc|saml):[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(v);
}

/** The start URL of a provider. */
export function ssoStartUrl(ref: SsoProviderRef): string {
  const [kind, id] = ref.split(":") as ["oidc" | "saml", string];
  return `/api/v1/auth/${kind}/${encodeURIComponent(id)}/start`;
}

/** Rules cleaned: domains in lower case, unique; null when one is not a domain or a provider reference. */
export function normalizeSsoDomains(list: readonly { domain: string; provider: string; required?: boolean }[]): SsoDomainDto[] | null {
  const out: SsoDomainDto[] = [];
  for (const r of list) {
    const domain = normalizeGoogleDomain(r.domain);
    if (!domain || !isSsoProviderRef(r.provider)) return null;
    if (out.some((o) => o.domain === domain)) return null;
    out.push({ domain, provider: r.provider, required: !!r.required });
  }
  return out.slice(0, SSO_MAX_DOMAINS);
}

/** The rule of an address: the most specific matching domain ("eu.contoso.com" before "contoso.com"). */
export function ssoRuleFor(email: string, rules: readonly SsoDomainDto[]): SsoDomainDto | null {
  let best: SsoDomainDto | null = null;
  for (const r of rules) if (emailMatchesGoogleDomains(email, [r.domain]) && (!best || r.domain.length > best.domain.length)) best = r;
  return best;
}
