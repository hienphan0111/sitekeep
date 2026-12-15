/**
 * SAML 2.0 service provider (docs/features/SSO.md): SP-initiated sign-in with the HTTP-Redirect binding
 * for the request and HTTP-POST for the response. Signature, audience, issuer, time and InResponseTo
 * checks are done by `@node-saml/node-saml` (MIT); this file configures it strictly:
 *
 * - the assertion must be signed with one of the provider's certificates (wantAssertionsSigned);
 * - every response must answer a request this server made in the last 10 minutes (InResponseTo,
 *   validateInResponseTo "always"): IdP-initiated sign-in is refused, and a response is accepted once;
 * - a replayed assertion is refused (rejectReplayedAssertions);
 * - 60 seconds of clock skew, the provider's entity id as Issuer, this provider's entity id as Audience.
 *
 * And checks of its own, which node-saml 5.x only logs (checkResponse, checkConfirmation):
 * - the response has no DOCTYPE (no entity tricks) and no SHA-1 signature or digest;
 * - a Destination on the Response, when present, is this provider's Assertion Consumer Service URL;
 * - the signed assertion has a bearer SubjectConfirmation whose Recipient is that URL, with a
 *   NotOnOrAfter that has not passed (60 seconds of skew).
 *
 * The request ids live in this process's memory, like the sign-in failure counts: enough for one
 * on-prem server (a restart in the middle of a sign-in asks the person to start again).
 */
import { randomBytes } from "node:crypto";
import { SAML, ValidateInResponseTo, type CacheItem, type CacheProvider, type Profile } from "@node-saml/node-saml";
import { DOMParser } from "@xmldom/xmldom";
import xpath from "xpath";
import { normalizeSamlCertificates, type SamlIdpMetadataDto } from "@sitekeep/shared";
import type { StoredSamlProvider } from "./saml-settings.js";
import { samlSpUrls } from "./saml-settings.js";

export const SAML_FLOW_COOKIE = "cde_saml";
export const SAML_FLOW_PATH = "/api/v1/auth/saml";
export const SAML_FLOW_SECONDS = 10 * 60;
export const CLOCK_SKEW_MS = 60_000;
const BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";
const SAML_ASSERTION_NS = "urn:oasis:names:tc:SAML:2.0:assertion";
const MAX_ENTRIES = 20_000;

export class SamlError extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

/**
 * Request ids (and seen assertion ids) with an expiry, in memory. `consumeAsync` removes and returns in
 * one step, so of two copies of one response only one is accepted.
 */
class MemoryCache implements CacheProvider {
  private readonly items = new Map<string, { value: string; createdAt: number }>();
  constructor(private readonly ttlMs: number) {}

  private sweep(): void {
    const now = Date.now();
    for (const [k, v] of this.items) if (now - v.createdAt > this.ttlMs) this.items.delete(k);
    if (this.items.size > MAX_ENTRIES) for (const k of [...this.items.keys()].slice(0, 1000)) this.items.delete(k);
  }

  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    this.sweep();
    if (this.items.has(key)) return null;
    const item = { value, createdAt: Date.now() };
    this.items.set(key, item);
    return item;
  }

  async saveIfAbsentAsync(key: string, value: string, expiresAtMs?: number): Promise<boolean> {
    this.sweep();
    if (this.items.has(key)) return false;
    // An assertion id is kept until the assertion would expire anyway (at least the request lifetime).
    const createdAt = expiresAtMs ? Math.max(Date.now(), expiresAtMs - this.ttlMs) : Date.now();
    this.items.set(key, { value, createdAt });
    return true;
  }

  async getAsync(key: string): Promise<string | null> {
    this.sweep();
    return this.items.get(key)?.value ?? null;
  }

  async removeAsync(key: string | null): Promise<string | null> {
    if (key === null) return null;
    const hit = this.items.get(key);
    this.items.delete(key);
    return hit?.value ?? null;
  }

  async consumeAsync(key: string): Promise<string | null> {
    this.sweep();
    return this.removeAsync(key);
  }

  clear(): void {
    this.items.clear();
  }
}

const requests = new MemoryCache(SAML_FLOW_SECONDS * 1000);

/** Tests: forget every pending request. */
export function forgetSamlRequests(): void {
  requests.clear();
}

/**
 * The cache one SAML instance uses: the shared store, keys prefixed with the provider id, and the
 * request id that this validation consumed remembered (it is the response's InResponseTo).
 */
class ProviderCache implements CacheProvider {
  consumed: string | null = null;
  constructor(private readonly providerId: string) {}
  private k(key: string) {
    return `${this.providerId}|${key}`;
  }
  saveAsync(key: string, value: string) {
    return requests.saveAsync(this.k(key), value);
  }
  saveIfAbsentAsync(key: string, value: string, expiresAtMs?: number) {
    return requests.saveIfAbsentAsync(this.k(`assertion:${key}`), value, expiresAtMs);
  }
  getAsync(key: string) {
    return requests.getAsync(this.k(key));
  }
  removeAsync(key: string | null) {
    return requests.removeAsync(key === null ? null : this.k(key));
  }
  async consumeAsync(key: string) {
    const v = await requests.consumeAsync(this.k(key));
    if (v !== null) this.consumed = key;
    return v;
  }
}

function samlFor(p: StoredSamlProvider, base: string, cache: CacheProvider, requestId?: string): SAML {
  const { spEntityId, acsUrl } = samlSpUrls(base, p.id);
  return new SAML({
    entryPoint: p.idpSsoUrl,
    issuer: spEntityId,
    audience: spEntityId,
    callbackUrl: acsUrl,
    idpCert: p.idpCertificates,
    idpIssuer: p.idpEntityId,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    requestIdExpirationPeriodMs: SAML_FLOW_SECONDS * 1000,
    acceptedClockSkewMs: CLOCK_SKEW_MS,
    cacheProvider: cache,
    // Let the provider choose the NameID format; the e-mail usually comes as an attribute.
    identifierFormat: null,
    disableRequestedAuthnContext: true,
    signatureAlgorithm: "sha256",
    digestAlgorithm: "sha256",
    ...(requestId && { generateUniqueId: () => requestId }),
  });
}

/** A new request: its id (kept in the browser's flow cookie) and the provider URL to send the browser to. */
export async function startSamlFlow(p: StoredSamlProvider, base: string): Promise<{ url: string; requestId: string }> {
  // An XML id must not start with a digit.
  const requestId = `_${randomBytes(20).toString("hex")}`;
  const url = await samlFor(p, base, new ProviderCache(p.id), requestId).getAuthorizeUrlAsync("", undefined, {});
  return { url, requestId };
}

export interface SamlResult {
  /** The request this response answered (InResponseTo). */
  inResponseTo: string;
  profile: Profile;
}

const quietParser = () => new DOMParser({ errorHandler: { warning: () => undefined, error: () => undefined, fatalError: () => undefined } });

/**
 * Before validation: no DTD (entity expansion, external entities), no SHA-1 in any signature or
 * digest, and a Destination (when there is one) naming this endpoint.
 */
function checkResponse(xml: string, acsUrl: string): void {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new SamlError("doctype");
  let doc: Document;
  try {
    doc = quietParser().parseFromString(xml, "text/xml") as unknown as Document;
  } catch {
    throw new SamlError("invalid");
  }
  if (!doc?.documentElement) throw new SamlError("invalid");
  const algorithms = xpath.select(
    "//*[local-name()='SignatureMethod' or local-name()='DigestMethod']/@Algorithm",
    doc as unknown as Node,
  ) as Attr[];
  if (algorithms.some((a) => /sha1\b|sha-1/i.test(a.value))) throw new SamlError("weak_signature");
  const root = doc.documentElement;
  const destination = root.getAttribute("Destination");
  if (root.hasAttribute("Destination") && destination !== acsUrl) throw new SamlError("destination");
}

/**
 * After validation, on the assertion node-saml verified: a bearer SubjectConfirmation for this
 * endpoint (Recipient), with a NotOnOrAfter still in the future and a NotBefore (if any) passed.
 */
export function checkConfirmation(assertionXml: string, acsUrl: string, now = Date.now()): void {
  const doc = quietParser().parseFromString(assertionXml, "text/xml") as unknown as Document;
  const select = xpath.useNamespaces({ saml: SAML_ASSERTION_NS });
  const confirmations = select("/saml:Assertion/saml:Subject/saml:SubjectConfirmation", doc as unknown as Node) as Element[];
  const ok = confirmations.some((sc) => {
    if (sc.getAttribute("Method") !== BEARER) return false;
    const data = select("saml:SubjectConfirmationData", sc as unknown as Node) as Element[];
    return data.some((d) => {
      if (d.getAttribute("Recipient") !== acsUrl) return false;
      const notOnOrAfter = Date.parse(d.getAttribute("NotOnOrAfter") ?? "");
      if (!Number.isFinite(notOnOrAfter) || now >= notOnOrAfter + CLOCK_SKEW_MS) return false;
      const notBefore = d.hasAttribute("NotBefore") ? Date.parse(d.getAttribute("NotBefore") ?? "") : null;
      return notBefore === null || (Number.isFinite(notBefore) && now + CLOCK_SKEW_MS >= notBefore);
    });
  });
  if (!ok) throw new SamlError("recipient");
}

/** Validates a SAMLResponse posted to the Assertion Consumer Service. */
export async function finishSamlFlow(p: StoredSamlProvider, base: string, samlResponse: string): Promise<SamlResult> {
  const { acsUrl } = samlSpUrls(base, p.id);
  checkResponse(Buffer.from(samlResponse, "base64").toString("utf8"), acsUrl);
  const cache = new ProviderCache(p.id);
  let result;
  try {
    result = await samlFor(p, base, cache).validatePostResponseAsync({ SAMLResponse: samlResponse });
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    throw new SamlError(/InResponseTo/i.test(message) ? "in_response_to" : /status/i.test(message) ? "status" : "invalid", message);
  }
  if (result.loggedOut || !result.profile) throw new SamlError("not_a_sign_in");
  if (!cache.consumed) throw new SamlError("in_response_to");
  checkConfirmation(result.profile.getAssertionXml?.() ?? "", acsUrl);
  return { inResponseTo: cache.consumed, profile: result.profile };
}

/** The service provider metadata to give the identity provider's administrator. */
export function samlMetadata(p: StoredSamlProvider, base: string): string {
  return samlFor(p, base, new ProviderCache(p.id)).generateServiceProviderMetadata(null, null);
}

/** An attribute as text (first value), or the NameID when no attribute name is given. */
export function samlText(profile: Profile, attribute: string): string | null {
  const v = attribute ? profile[attribute] : profile.nameID;
  const first = Array.isArray(v) ? v[0] : v;
  return typeof first === "string" && first.trim() ? first.trim() : null;
}

/** An attribute with more than one value (an e-mail attribute must have exactly one). */
export function samlMultiValued(profile: Profile, attribute: string): boolean {
  if (!attribute) return false;
  const v = profile[attribute];
  return Array.isArray(v) && v.filter((x) => typeof x === "string" && x.trim()).length > 1;
}

/** The NameID's format says it changes at every sign-in (it cannot identify the person). */
export function samlTransientNameId(profile: Profile): boolean {
  return profile.nameIDFormat === "urn:oasis:names:tc:SAML:2.0:nameid-format:transient";
}

export function samlList(profile: Profile, attribute: string): string[] {
  if (!attribute) return [];
  const v = profile[attribute];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  return typeof v === "string" ? [v] : [];
}

/**
 * Reads an identity provider's metadata (pasted by the administrator: Entra "Federation Metadata XML",
 * Okta "Identity Provider metadata", Google "IdP metadata"): entity id, HTTP-Redirect SSO URL and the
 * signing certificates.
 */
export function parseIdpMetadata(xml: string): SamlIdpMetadataDto {
  if (xml.length > 500_000 || /<!DOCTYPE/i.test(xml)) throw new SamlError("metadata_invalid");
  let doc: Document;
  try {
    doc = quietParser().parseFromString(xml, "text/xml") as unknown as Document;
  } catch {
    throw new SamlError("metadata_invalid");
  }
  const select = xpath.useNamespaces({ md: "urn:oasis:names:tc:SAML:2.0:metadata", ds: "http://www.w3.org/2000/09/xmldsig#" });
  const entity = select("string(//md:EntityDescriptor[md:IDPSSODescriptor][1]/@entityID)", doc as unknown as Node) as string;
  const idp = "//md:EntityDescriptor[md:IDPSSODescriptor][1]/md:IDPSSODescriptor";
  const sso = select(`string(${idp}/md:SingleSignOnService[@Binding='urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect'][1]/@Location)`, doc as unknown as Node) as string;
  const certNodes = select(
    `${idp}/md:KeyDescriptor[not(@use) or @use='signing']/ds:KeyInfo/ds:X509Data/ds:X509Certificate`,
    doc as unknown as Node,
  ) as Node[];
  const certs = normalizeSamlCertificates(certNodes.map((n) => n.textContent ?? ""));
  if (!entity || !sso || !certs?.length) throw new SamlError("metadata_incomplete");
  return { idpEntityId: entity.trim(), idpSsoUrl: sso.trim(), idpCertificates: certs };
}
