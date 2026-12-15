/**
 * A SAML 2.0 identity provider for tests (no network): reads the AuthnRequest SiteKeep redirects to,
 * and answers with a Response whose Assertion is signed by a test key (test/fixtures/saml, made with
 * `openssl req -x509 -newkey rsa:2048 -nodes -days 36500`; test-only keys, never used anywhere else).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { SignedXml } from "xml-crypto";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "saml");
export const IDP_KEY = readFileSync(path.join(dir, "idp-key.pem"), "utf8");
export const IDP_CERT = readFileSync(path.join(dir, "idp-cert.pem"), "utf8");
export const OTHER_KEY = readFileSync(path.join(dir, "other-key.pem"), "utf8");
export const OTHER_CERT = readFileSync(path.join(dir, "other-cert.pem"), "utf8");

export const IDP_ENTITY = "https://idp.contoso.test/saml";
export const IDP_SSO_URL = "https://idp.contoso.test/saml/sso";

/** The ID and the AssertionConsumerServiceURL of the AuthnRequest in a redirect URL. */
export function readAuthnRequest(location: string): { id: string; acs: string | null; issuer: string | null } {
  const url = new URL(location);
  const xml = inflateRawSync(Buffer.from(url.searchParams.get("SAMLRequest") ?? "", "base64")).toString("utf8");
  return {
    id: /\sID="([^"]+)"/.exec(xml)?.[1] ?? "",
    acs: /AssertionConsumerServiceURL="([^"]+)"/.exec(xml)?.[1] ?? null,
    issuer: /<saml:Issuer[^>]*>([^<]+)</.exec(xml)?.[1] ?? null,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface ResponseInput {
  inResponseTo: string | null;
  acs: string;
  audience: string;
  nameId: string;
  attributes?: Record<string, string | string[]>;
  issuer?: string;
  key?: string;
  cert?: string;
  /** Minutes added to "now" for all the times (negative: an old response). */
  shiftMinutes?: number;
  /** Leave the assertion unsigned. */
  unsigned?: boolean;
  /** Sign with RSA-SHA1 and SHA-1 digests (refused by SiteKeep). */
  sha1?: boolean;
  /** The Response's Destination; null: none (default: the ACS URL). */
  destination?: string | null;
  /** The SubjectConfirmationData's Recipient; null: none (default: the ACS URL). */
  recipient?: string | null;
  /** The SubjectConfirmation's Method (default: bearer). */
  confirmationMethod?: string;
  /** NotOnOrAfter of the SubjectConfirmationData and the Conditions, ms from "now"; null: none on the confirmation (default: 5 minutes). */
  notOnOrAfterMs?: number | null;
  /** NotBefore of the Conditions, ms from "now" (default: -1 minute). */
  notBeforeMs?: number;
  /** The NameID's Format (default: emailAddress). */
  nameIdFormat?: string;
}

/** A base64 SAMLResponse with a signed assertion. */
export function samlResponse(r: ResponseInput): string {
  const now = Date.now() + (r.shiftMinutes ?? 0) * 60_000;
  const t = (ms: number) => new Date(now + ms).toISOString();
  const issuer = r.issuer ?? IDP_ENTITY;
  const irt = r.inResponseTo ? ` InResponseTo="${esc(r.inResponseTo)}"` : "";
  const attrs = Object.entries(r.attributes ?? {})
    .map(
      ([name, v]) =>
        `<saml:Attribute Name="${esc(name)}">${(Array.isArray(v) ? v : [v]).map((x) => `<saml:AttributeValue>${esc(x)}</saml:AttributeValue>`).join("")}</saml:Attribute>`,
    )
    .join("");
  const assertionId = `_a${randomBytes(12).toString("hex")}`;
  const destination = r.destination === undefined ? r.acs : r.destination;
  const recipient = r.recipient === undefined ? r.acs : r.recipient;
  const notOnOrAfter = r.notOnOrAfterMs === undefined ? 5 * 60_000 : r.notOnOrAfterMs;
  const confirmationTimes = `${notOnOrAfter === null ? "" : ` NotOnOrAfter="${t(notOnOrAfter)}"`}${recipient === null ? "" : ` Recipient="${esc(recipient)}"`}`;
  const xml =
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${randomBytes(12).toString("hex")}" Version="2.0" IssueInstant="${t(0)}"${destination === null ? "" : ` Destination="${esc(destination)}"`}${irt}>` +
    `<saml:Issuer>${esc(issuer)}</saml:Issuer>` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    `<saml:Assertion ID="${assertionId}" Version="2.0" IssueInstant="${t(0)}">` +
    `<saml:Issuer>${esc(issuer)}</saml:Issuer>` +
    `<saml:Subject><saml:NameID Format="${esc(r.nameIdFormat ?? "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress")}">${esc(r.nameId)}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="${esc(r.confirmationMethod ?? "urn:oasis:names:tc:SAML:2.0:cm:bearer")}"><saml:SubjectConfirmationData${irt}${confirmationTimes}/></saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotBefore="${t(r.notBeforeMs ?? -60_000)}" NotOnOrAfter="${t(notOnOrAfter ?? 5 * 60_000)}"><saml:AudienceRestriction><saml:Audience>${esc(r.audience)}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
    `<saml:AuthnStatement AuthnInstant="${t(0)}" SessionIndex="_s1"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
    (attrs ? `<saml:AttributeStatement>${attrs}</saml:AttributeStatement>` : "") +
    `</saml:Assertion></samlp:Response>`;
  if (r.unsigned) return Buffer.from(xml).toString("base64");
  const sig = new SignedXml({
    privateKey: r.key ?? IDP_KEY,
    publicCert: r.cert ?? IDP_CERT,
    signatureAlgorithm: r.sha1 ? "http://www.w3.org/2000/09/xmldsig#rsa-sha1" : "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  sig.addReference({
    xpath: "//*[local-name(.)='Assertion']",
    digestAlgorithm: r.sha1 ? "http://www.w3.org/2000/09/xmldsig#sha1" : "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
  });
  sig.computeSignature(xml, { location: { reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']", action: "after" } });
  return Buffer.from(sig.getSignedXml()).toString("base64");
}

/** Identity provider metadata as Entra / Okta publish it. */
export function idpMetadata(cert = IDP_CERT): string {
  const body = cert.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${IDP_ENTITY}">` +
    `<IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">` +
    `<KeyDescriptor use="signing"><KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${body}</X509Certificate></X509Data></KeyInfo></KeyDescriptor>` +
    `<SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${IDP_SSO_URL}/post"/>` +
    `<SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${IDP_SSO_URL}"/>` +
    `</IDPSSODescriptor></EntityDescriptor>`
  );
}
