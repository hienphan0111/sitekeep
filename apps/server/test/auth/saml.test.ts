/**
 * Enterprise single sign-on (docs/features/SSO.md): SAML 2.0 sign-in against a local mock identity
 * provider (test/helpers/mock-saml.ts: signed responses, no network) and the e-mail domain rules
 * (routing, "SSO required", the administrators' break-glass password).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { normalizeSamlCertificates, normalizeSsoDomains, ssoRuleFor } from "@sitekeep/shared";
import { buildApp } from "../../src/app/build-app.js";
import { hashPassword, hashToken } from "../../src/core/security/auth.js";
import { encryptSecret } from "../../src/core/platform/secrets.js";
import { openDb, type DbHandle } from "../../src/db/index.js";
import { auditLog, invitations, tokens, users, userTwoFactor } from "../../src/db/schema.js";
import { JobQueue } from "../../src/jobs/queue.js";
import { LocalStorage } from "../../src/core/platform/storage.js";
import { checkConfirmation, forgetSamlRequests } from "../../src/auth/saml.js";
import { SAML_STARTS_PER_IP } from "../../src/auth/saml-routes.js";
import { cleanSamlInput, getSamlProviders, putSamlProviders } from "../../src/auth/saml-settings.js";
import { newTotpSecret, totpCode, totpStep } from "../../src/auth/totp.js";
import { IDP_CERT, IDP_ENTITY, IDP_SSO_URL, OTHER_CERT, OTHER_KEY, idpMetadata, readAuthnRequest, samlResponse } from "../helpers/mock-saml.js";

const PW = "Sifre-1234567";
const HOST = "localhost:5173";
const EMAIL_ATTR = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress";
const NAME_ATTR = "http://schemas.microsoft.com/identity/claims/displayname";
const GROUPS_ATTR = "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups";

let app: FastifyInstance;
let handle: DbHandle;
let dataDir: string;
let admin: string;
const secretKey = randomBytes(32);

async function call(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, opts: { cookie?: string; payload?: unknown } = {}) {
  const res = await app.inject({ method, url: `/api/v1${url}`, payload: opts.payload as never, headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), host: HOST, "accept-language": "en" } });
  let body: any = null;
  try {
    body = res.json();
  } catch {
    body = null;
  }
  return { status: res.statusCode, body, raw: res.body, res };
}

const cookieOf = (res: { cookies: { name: string; value: string }[] }, name: string) => res.cookies.find((c) => c.name === name && c.value)?.value;

const provider = (over: Record<string, unknown> = {}) => ({
  id: "contoso",
  name: "Contoso Entra ID (SAML)",
  idpEntityId: IDP_ENTITY,
  idpSsoUrl: IDP_SSO_URL,
  idpCertificates: [IDP_CERT],
  buttonLabel: "Contoso ile giriş",
  allowedDomains: ["contoso.test"],
  ...over,
});

async function addProvider(over: Record<string, unknown> = {}) {
  const res = await call("POST", "/admin/saml-providers", { cookie: admin, payload: provider(over) });
  expect(res.status, res.raw).toBe(200);
  return res.body.find((p: { id: string }) => p.id === ((over.id as string) ?? "contoso"));
}

interface Flow {
  location: string;
  session?: string;
  challenge?: string;
  acs: { status: number; location: string };
}

/**
 * The browser round trip: start → identity provider → ACS (cross-site POST, no cookies) → finish
 * (with the flow cookie). `respond` builds the response from the request the provider received.
 */
async function signIn(
  id: string,
  respond: (req: { id: string; acs: string; audience: string }) => string,
  opts: { dropCookie?: boolean; cookieFrom?: string } = {},
): Promise<Flow & { samlResponse: string; flowCookie?: string }> {
  const start = await app.inject({ method: "GET", url: `/api/v1/auth/saml/${id}/start`, headers: { host: HOST } });
  expect(start.statusCode, start.body).toBe(302);
  const flowCookie = cookieOf(start, "cde_saml");
  const req = readAuthnRequest(start.headers.location as string);
  const samlResp = respond({ id: req.id, acs: req.acs!, audience: req.issuer! });
  const acs = await app.inject({
    method: "POST",
    url: `/api/v1/auth/saml/${id}/acs`,
    headers: { host: HOST, "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({ SAMLResponse: samlResp, RelayState: "" }).toString(),
  });
  const acsOut = { status: acs.statusCode, location: acs.headers.location as string };
  if (acs.statusCode !== 303) return { location: acsOut.location, acs: acsOut, samlResponse: samlResp, flowCookie };
  const cookie = opts.dropCookie ? undefined : (opts.cookieFrom ?? flowCookie);
  const finish = await app.inject({ method: "GET", url: acsOut.location, headers: { host: HOST, ...(cookie ? { cookie: `cde_saml=${cookie}` } : {}) } });
  return {
    location: finish.headers.location as string,
    session: cookieOf(finish, "cde_session"),
    challenge: cookieOf(finish, "cde_2fa"),
    acs: acsOut,
    samlResponse: samlResp,
    flowCookie,
  };
}

const answer =
  (email: string, extra: Record<string, string | string[]> = {}, over: Record<string, unknown> = {}) =>
  (r: { id: string; acs: string; audience: string }) =>
    samlResponse({ inResponseTo: r.id, acs: r.acs, audience: r.audience, nameId: email, attributes: { [EMAIL_ATTR]: email, [NAME_ATTR]: "Ayşe Yılmaz", ...extra }, ...over });

async function lastAudit(action: string) {
  const [row] = await handle.db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.id)).limit(1);
  return row;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), "7dcde-saml-"));
  handle = await openDb("memory://");
  const storage = new LocalStorage(path.join(dataDir, "storage"));
  app = await buildApp({ db: handle.db, storage, jobs: new JobQueue(handle.db, storage), secretKey });
  await handle.db.insert(users).values([
    { email: "admin@contoso.test", name: "Admin", passwordHash: await hashPassword(PW), isAdmin: true },
    { email: "ayse@contoso.test", name: "Ayşe", passwordHash: await hashPassword(PW) },
    { email: "mehmet@partner.test", name: "Mehmet", passwordHash: await hashPassword(PW) },
  ]);
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "admin@contoso.test", password: PW } });
  admin = `cde_session=${cookieOf(login, "cde_session")}`;
  forgetSamlRequests();
});

afterEach(async () => {
  await app.close();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("shared rules", () => {
  it("certificates and domain rules", () => {
    const body = IDP_CERT.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    expect(normalizeSamlCertificates([body])).toEqual(normalizeSamlCertificates([IDP_CERT]));
    expect(normalizeSamlCertificates(["not a certificate"])).toBeNull();
    const rules = normalizeSsoDomains([
      { domain: "Contoso.test", provider: "saml:contoso" },
      { domain: "eu.contoso.test", provider: "oidc:entra", required: true },
    ])!;
    expect(rules[0]).toEqual({ domain: "contoso.test", provider: "saml:contoso", required: false });
    expect(ssoRuleFor("a@eu.contoso.test", rules)?.provider).toBe("oidc:entra");
    expect(ssoRuleFor("a@x.contoso.test", rules)?.provider).toBe("saml:contoso");
    expect(ssoRuleFor("a@notcontoso.test", rules)).toBeNull();
    expect(normalizeSsoDomains([{ domain: "a.test", provider: "ldap:x" }])).toBeNull();
    expect(normalizeSsoDomains([{ domain: "a.test", provider: "saml:x" }, { domain: "A.test", provider: "saml:y" }])).toBeNull();
  });
});

describe("SAML 2.0 sign-in", () => {
  it("signs in an existing user end to end and audits it; the button is offered", async () => {
    const p = await addProvider();
    expect(p.acsUrl).toBe(`http://${HOST}/api/v1/auth/saml/contoso/acs`);
    expect(p.spEntityId).toBe(`http://${HOST}/api/v1/auth/saml/contoso/metadata`);
    expect((await call("GET", "/auth/methods")).body.saml).toEqual([{ id: "contoso", label: "Contoso ile giriş", color: "#0f766e" }]);

    const flow = await signIn("contoso", answer("Ayse@Contoso.test"));
    expect(flow.acs.status).toBe(303);
    expect(flow.location).toBe("/");
    expect(flow.session).toBeDefined();
    const me = await call("GET", "/auth/me", { cookie: `cde_session=${flow.session}` });
    expect(me.body.email).toBe("ayse@contoso.test");
    expect((await lastAudit("auth.saml_login"))?.details).toMatchObject({ provider: "contoso" });
    expect((await lastAudit("auth.saml_provider_created"))?.details).toMatchObject({ id: "contoso", certificates: 1 });
  });

  it("refuses a response signed by another key, an unsigned one, and a replayed one", async () => {
    await addProvider();
    const forged = await signIn("contoso", answer("ayse@contoso.test", {}, { key: OTHER_KEY, cert: OTHER_CERT }));
    expect(forged.location).toBe("/login?authError=saml_failed");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ provider: "saml:contoso" });

    const unsigned = await signIn("contoso", answer("ayse@contoso.test", {}, { unsigned: true }));
    expect(unsigned.location).toBe("/login?authError=saml_failed");

    const ok = await signIn("contoso", answer("ayse@contoso.test"));
    expect(ok.session).toBeDefined();
    // The same response again: its request was used.
    const replay = await app.inject({
      method: "POST",
      url: "/api/v1/auth/saml/contoso/acs",
      headers: { host: HOST, "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ SAMLResponse: ok.samlResponse }).toString(),
    });
    expect(replay.headers.location).toBe("/login?authError=saml_failed");
  });

  it("refuses unsolicited (IdP-initiated) responses and responses for another browser", async () => {
    await addProvider();
    const unsolicited = await signIn("contoso", (r) => samlResponse({ inResponseTo: null, acs: r.acs, audience: r.audience, nameId: "ayse@contoso.test" }));
    expect(unsolicited.location).toBe("/login?authError=saml_failed");

    // A response obtained by an attacker for their own request, delivered to a victim's browser.
    const victim = await app.inject({ method: "GET", url: "/api/v1/auth/saml/contoso/start", headers: { host: HOST } });
    const planted = await signIn("contoso", answer("ayse@contoso.test"), { cookieFrom: cookieOf(victim, "cde_saml") });
    expect(planted.acs.status).toBe(303);
    expect(planted.location).toBe("/login?authError=saml_invalid_state");
    expect(planted.session).toBeUndefined();

    const noCookie = await signIn("contoso", answer("ayse@contoso.test"), { dropCookie: true });
    expect(noCookie.location).toBe("/login?authError=saml_invalid_state");
  });

  it("refuses a wrong audience, an expired assertion and an address outside the provider's domains", async () => {
    await addProvider();
    const audience = await signIn("contoso", (r) => samlResponse({ inResponseTo: r.id, acs: r.acs, audience: "https://other.example/sp", nameId: "ayse@contoso.test" }));
    expect(audience.location).toBe("/login?authError=saml_failed");
    const old = await signIn("contoso", answer("ayse@contoso.test", {}, { shiftMinutes: -30 }));
    expect(old.location).toBe("/login?authError=saml_failed");
    const outside = await signIn("contoso", answer("mehmet@partner.test"));
    expect(outside.location).toBe("/login?authError=saml_domain_not_allowed");
  });

  it("creates accounts only when allowed, grants the admin group, accepts invitations", async () => {
    await addProvider();
    const none = await signIn("contoso", answer("new@contoso.test"));
    expect(none.location).toBe("/login?authError=saml_account_not_allowed");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "no_account" });

    await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ createAccounts: true, adminGroup: "sitekeep-admins" }) });
    const created = await signIn("contoso", answer("new@contoso.test", { [GROUPS_ATTR]: ["staff", "sitekeep-admins"] }));
    expect(created.session).toBeDefined();
    const [row] = await handle.db.select().from(users).where(eq(users.email, "new@contoso.test"));
    expect(row).toMatchObject({ name: "Ayşe Yılmaz", isAdmin: true });
    expect((await lastAudit("user.created"))?.details).toMatchObject({ provider: "saml:contoso", isAdmin: true });

    const [pending] = await handle.db
      .insert(users)
      .values({ email: "davetli@contoso.test", name: "Davetli", passwordHash: await hashPassword(PW), pending: true, disabled: true })
      .returning();
    await handle.db.insert(invitations).values({ userId: pending!.id, email: pending!.email, tokenHash: hashToken(`7dcde_invite_${"y".repeat(43)}`), language: "tr", expiresAt: new Date(Date.now() + 86_400_000) });
    const invited = await signIn("contoso", answer("davetli@contoso.test"));
    expect(invited.session).toBeDefined();
    expect((await lastAudit("auth.saml_login"))?.details).toMatchObject({ invitation: true });
  });

  it("asks for the two-factor code after the provider", async () => {
    await addProvider();
    const [ayse] = await handle.db.select().from(users).where(eq(users.email, "ayse@contoso.test"));
    await handle.db.insert(userTwoFactor).values({ userId: ayse!.id, secret: encryptSecret(secretKey, newTotpSecret()), enabledAt: new Date(), lastStep: null, recoveryCodes: [] });
    const flow = await signIn("contoso", answer("ayse@contoso.test"));
    expect(flow.location).toBe("/login?twoFactor=1");
    expect(flow.session).toBeUndefined();
    expect(flow.challenge).toBeDefined();
  });

  it("serves SP metadata and reads IdP metadata; validates the settings", async () => {
    await addProvider();
    const meta = await call("GET", "/auth/saml/contoso/metadata");
    expect(meta.status).toBe(200);
    expect(meta.raw).toContain(`entityID="http://${HOST}/api/v1/auth/saml/contoso/metadata"`);
    expect(meta.raw).toContain(`Location="http://${HOST}/api/v1/auth/saml/contoso/acs"`);

    const parsed = await call("POST", "/admin/saml-providers/parse-metadata", { cookie: admin, payload: { xml: idpMetadata() } });
    expect(parsed.body).toEqual({ idpEntityId: IDP_ENTITY, idpSsoUrl: IDP_SSO_URL, idpCertificates: normalizeSamlCertificates([IDP_CERT]) });
    expect((await call("POST", "/admin/saml-providers/parse-metadata", { cookie: admin, payload: { xml: "<x/>" } })).status).toBe(400);

    expect((await call("POST", "/admin/saml-providers", { cookie: admin, payload: provider({ id: "b", allowedDomains: [] }) })).status).toBe(400);
    expect((await call("POST", "/admin/saml-providers", { cookie: admin, payload: provider({ id: "c", idpSsoUrl: "http://idp.example/sso" }) })).status).toBe(400);
    expect((await call("POST", "/admin/saml-providers", { cookie: admin, payload: provider() })).status).toBe(409);
    const member = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "mehmet@partner.test", password: PW } });
    expect((await call("GET", "/admin/saml-providers", { cookie: `cde_session=${cookieOf(member, "cde_session")}` })).status).toBe(403);
  });
});

describe("single sign-on domain rules", () => {
  async function rules(list: unknown) {
    return call("PUT", "/admin/sso-domains", { cookie: admin, payload: list });
  }

  it("validates rules against the providers and routes addresses to them", async () => {
    await addProvider();
    expect((await rules([{ domain: "contoso.test", provider: "saml:nope" }])).status).toBe(400);
    expect((await rules([{ domain: "partner.test", provider: "saml:contoso" }])).status).toBe(400);
    const put = await rules([{ domain: "contoso.test", provider: "saml:contoso", required: false }]);
    expect(put.status, put.raw).toBe(200);
    expect((await lastAudit("auth.sso_domains"))?.details).toMatchObject({ to: [{ domain: "contoso.test", provider: "saml:contoso", required: false }] });

    expect((await call("GET", "/auth/sso/route?email=ayse@contoso.test")).body).toEqual({
      provider: "saml:contoso",
      label: "Contoso ile giriş",
      color: "#0f766e",
      url: "/api/v1/auth/saml/contoso/start",
      required: false,
    });
    expect((await call("GET", "/auth/sso/route?email=mehmet@partner.test")).body).toEqual({ provider: null });
    // Not required: the password still works.
    expect((await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "ayse@contoso.test", password: PW } })).statusCode).toBe(200);
  });

  it("when required: no password (same answer right or wrong), no invitation by password; administrators keep their password", async () => {
    await addProvider();
    await rules([{ domain: "contoso.test", provider: "saml:contoso", required: true }]);
    const right = await call("POST", "/auth/login", { payload: { email: "ayse@contoso.test", password: PW } });
    const wrong = await call("POST", "/auth/login", { payload: { email: "ayse@contoso.test", password: "yanlis-parola-1" } });
    const unknown = await call("POST", "/auth/login", { payload: { email: "nobody@contoso.test", password: PW } });
    expect(right.status).toBe(403);
    expect(right.body).toMatchObject({ error: "sso_required" });
    expect(wrong.body).toEqual(right.body);
    expect(unknown.body).toEqual(right.body);
    expect(cookieOf(right.res, "cde_session")).toBeUndefined();
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "sso_required" });

    // Break-glass: a system administrator of the domain needs two-factor (finding 6, tested below); a wrong password is refused the same way.
    expect((await call("POST", "/auth/login", { payload: { email: "admin@contoso.test", password: PW } })).body.error).toBe("sso_break_glass_two_factor");
    expect((await call("POST", "/auth/login", { payload: { email: "admin@contoso.test", password: "yanlis-parola-1" } })).body).toEqual(right.body);

    // Other domains are not affected; SAML itself works.
    expect((await call("POST", "/auth/login", { payload: { email: "mehmet@partner.test", password: PW } })).status).toBe(200);
    expect((await signIn("contoso", answer("ayse@contoso.test"))).session).toBeDefined();

    // An invitation of such an address cannot be accepted with a password; the lookup offers the provider.
    const [pending] = await handle.db
      .insert(users)
      .values({ email: "davetli@contoso.test", name: "Davetli", passwordHash: await hashPassword(PW), pending: true, disabled: true })
      .returning();
    const token = `7dcde_invite_${"z".repeat(43)}`;
    await handle.db.insert(invitations).values({ userId: pending!.id, email: pending!.email, tokenHash: hashToken(token), language: "tr", expiresAt: new Date(Date.now() + 86_400_000) });
    const lookup = await call("POST", "/invitations/lookup", { payload: { token } });
    expect(lookup.body.sso).toMatchObject({ provider: "saml:contoso", required: true, url: "/api/v1/auth/saml/contoso/start" });
    const accept = await call("POST", "/invitations/accept", { payload: { token, name: "Davetli Kişi", password: "Mavi-Kule-Yapi-71" } });
    expect(accept.status).toBe(403);
    expect(accept.body.error).toBe("sso_required");
  });

  it("refuses another provider for a required domain; deleting the provider removes its rules", async () => {
    await addProvider();
    await addProvider({ id: "other", name: "Other SAML", buttonLabel: "Other" });
    await rules([{ domain: "contoso.test", provider: "saml:contoso", required: true }]);
    const viaOther = await signIn("other", answer("ayse@contoso.test"));
    expect(viaOther.location).toBe("/login?authError=sso_required");

    expect((await call("DELETE", "/admin/saml-providers/contoso", { cookie: admin })).status).toBe(200);
    expect((await call("GET", "/admin/sso-domains", { cookie: admin })).body).toEqual([]);
    expect((await lastAudit("auth.saml_provider_deleted"))?.details).toMatchObject({ domainRulesRemoved: 1 });
    expect((await call("POST", "/auth/login", { payload: { email: "ayse@contoso.test", password: PW } })).status).toBe(200);
  });
});

// ---- Review findings on #286 ---------------------------------------------------------------------

const decode = (b64: string) => Buffer.from(b64, "base64").toString("utf8");
const encode = (xml: string) => Buffer.from(xml).toString("base64");
const ACS = `http://${HOST}/api/v1/auth/saml/contoso/acs`;

async function sessionOf(email: string) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PW } });
  expect(res.statusCode, res.body).toBe(200);
  return `cde_session=${cookieOf(res, "cde_session")}`;
}

describe("SAML response checks (finding 1: Recipient / Destination, finding 2: SHA-1)", () => {
  it("refuses a Recipient other than this ACS, a non-bearer or missing-NotOnOrAfter confirmation, and a wrong Destination", async () => {
    await addProvider();
    const recipient = await signIn("contoso", answer("ayse@contoso.test", {}, { recipient: "https://evil.example/acs" }));
    expect(recipient.location).toBe("/login?authError=saml_failed");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "saml_recipient" });

    const noRecipient = await signIn("contoso", answer("ayse@contoso.test", {}, { recipient: null }));
    expect(noRecipient.location).toBe("/login?authError=saml_failed");

    // (node-saml refuses this one too; checkConfirmation's own refusal is tested below.)
    const noExpiry = await signIn("contoso", answer("ayse@contoso.test", {}, { notOnOrAfterMs: null }));
    expect(noExpiry.location).toBe("/login?authError=saml_failed");

    const holderOfKey = await signIn("contoso", answer("ayse@contoso.test", {}, { confirmationMethod: "urn:oasis:names:tc:SAML:2.0:cm:holder-of-key" }));
    expect(holderOfKey.location).toBe("/login?authError=saml_failed");

    const destination = await signIn("contoso", answer("ayse@contoso.test", {}, { destination: "https://other.example/acs" }));
    expect(destination.location).toBe("/login?authError=saml_failed");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "saml_destination" });

    // No Destination at all is allowed (the assertion's Recipient still names this endpoint).
    const noDestination = await signIn("contoso", answer("ayse@contoso.test", {}, { destination: null }));
    expect(noDestination.session).toBeDefined();
  });

  it("refuses SHA-1 signatures and digests", async () => {
    await addProvider();
    const sha1 = await signIn("contoso", answer("ayse@contoso.test", {}, { sha1: true }));
    expect(decode(sha1.samlResponse)).toContain("rsa-sha1");
    expect(sha1.location).toBe("/login?authError=saml_failed");
    expect(sha1.session).toBeUndefined();
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "saml_weak_signature" });
  });

  it("refuses a DOCTYPE in the SAMLResponse", async () => {
    await addProvider();
    const flow = await signIn("contoso", (r) => {
      const xml = decode(answer("ayse@contoso.test")(r));
      return encode(`<?xml version="1.0"?><!DOCTYPE samlp:Response [<!ENTITY who "ayse@contoso.test">]>${xml}`);
    });
    expect(flow.location).toBe("/login?authError=saml_failed");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "saml_doctype" });
  });

  it("refuses XML signature wrapping: a duplicated assertion, the signed one moved, the signature copied onto a forged one", async () => {
    await addProvider();
    const forge = (assertion: string, keepSignature: boolean) => {
      let forged = assertion.replaceAll("ayse@contoso.test", "admin@contoso.test").replace(/ID="_a[0-9a-f]+"/, keepSignature ? "$&" : 'ID="_forged"');
      if (!keepSignature) forged = forged.replace(/<ds:Signature[\s\S]*<\/ds:Signature>|<Signature[\s\S]*<\/Signature>/, "");
      return forged;
    };
    const variants: Record<string, (xml: string, assertion: string) => string> = {
      // Two assertions: the signed one and a forged one after it.
      duplicated: (xml, a) => xml.replace(a, a + forge(a, false)),
      // The signed assertion hidden in Extensions, a forged one where the assertion belongs.
      moved: (xml, a) => xml.replace(a, `<samlp:Extensions>${a}</samlp:Extensions>${forge(a, false)}`),
      // The forged one carries the original ID and Signature; the original is hidden in Extensions.
      copiedSignature: (xml, a) => xml.replace(a, `<samlp:Extensions>${a}</samlp:Extensions>${forge(a, true)}`),
    };
    for (const [name, wrap] of Object.entries(variants)) {
      const flow = await signIn("contoso", (r) => {
        const xml = decode(answer("ayse@contoso.test")(r));
        const assertion = /<saml:Assertion[\s\S]*<\/saml:Assertion>/.exec(xml)![0];
        return encode(wrap(xml, assertion));
      });
      expect(flow.location, name).toBe("/login?authError=saml_failed");
      expect(flow.session, name).toBeUndefined();
    }
    expect(await lastAudit("auth.saml_login")).toBeUndefined();
  });

  it("clock skew: 60 seconds either side, not more", async () => {
    await addProvider();
    expect((await signIn("contoso", answer("ayse@contoso.test", {}, { notOnOrAfterMs: -30_000 }))).session).toBeDefined();
    expect((await signIn("contoso", answer("ayse@contoso.test", {}, { notOnOrAfterMs: -90_000 }))).location).toBe("/login?authError=saml_failed");
    expect((await signIn("contoso", answer("ayse@contoso.test", {}, { notBeforeMs: 30_000 }))).session).toBeDefined();
    expect((await signIn("contoso", answer("ayse@contoso.test", {}, { notBeforeMs: 90_000 }))).location).toBe("/login?authError=saml_failed");

    // The confirmation check itself, at the exact boundary.
    const at = Date.parse("2026-12-04T10:00:00.000Z");
    const assertion = (attrs: string) =>
      `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"><saml:Subject><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData ${attrs}/></saml:SubjectConfirmation></saml:Subject></saml:Assertion>`;
    const until = assertion(`Recipient="${ACS}" NotOnOrAfter="2026-12-04T10:00:00.000Z"`);
    expect(() => checkConfirmation(until, ACS, at + 59_999)).not.toThrow();
    expect(() => checkConfirmation(until, ACS, at + 60_000)).toThrow();
    const from = assertion(`Recipient="${ACS}" NotBefore="2026-12-04T10:00:00.000Z" NotOnOrAfter="2026-12-04T11:00:00.000Z"`);
    expect(() => checkConfirmation(from, ACS, at - 60_000)).not.toThrow();
    expect(() => checkConfirmation(from, ACS, at - 60_001)).toThrow();
    expect(() => checkConfirmation(until, `${ACS}x`, at)).toThrow();
    // A bearer confirmation for this endpoint but without NotOnOrAfter, or not bearer.
    expect(() => checkConfirmation(assertion(`Recipient="${ACS}"`), ACS, at)).toThrow();
    expect(() => checkConfirmation(until.replace(":cm:bearer", ":cm:sender-vouches"), ACS, at)).toThrow();
  });

  it("shows when the SP addresses come from the Host header (CDE_PUBLIC_URL unset)", async () => {
    const p = await addProvider();
    expect(p.spUrlsFromRequest).toBe(true);
  });
});

describe("domain rules keep a usable provider (finding 3)", () => {
  async function rules(list: unknown) {
    return call("PUT", "/admin/sso-domains", { cookie: admin, payload: list });
  }

  it("refuses turning off a provider, or dropping a domain, that a required rule uses", async () => {
    await addProvider({ allowedDomains: ["contoso.test", "partner.test"] });
    expect((await rules([{ domain: "contoso.test", provider: "saml:contoso", required: true }])).status).toBe(200);

    const off = await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ enabled: false, allowedDomains: ["contoso.test", "partner.test"] }) });
    expect(off.status).toBe(400);
    expect(off.body.message).toContain("contoso.test");
    const dropped = await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ allowedDomains: ["partner.test"] }) });
    expect(dropped.status).toBe(400);
    expect(dropped.body.message).toContain("contoso.test");
    // Unrelated changes still save; with the rule optional the provider can go off.
    expect((await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ allowedDomains: ["contoso.test"] }) })).status).toBe(200);
    expect((await rules([{ domain: "contoso.test", provider: "saml:contoso", required: false }])).status).toBe(200);
    expect((await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ enabled: false }) })).status).toBe(200);
  });

  it("refuses required for a provider that is off", async () => {
    await addProvider({ enabled: false });
    const res = await rules([{ domain: "contoso.test", provider: "saml:contoso", required: true }]);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("contoso.test");
    expect((await rules([{ domain: "contoso.test", provider: "saml:contoso", required: false }])).status).toBe(200);
  });

  it("never answers required without a usable provider, and then does not enforce the rule", async () => {
    await addProvider();
    await rules([{ domain: "contoso.test", provider: "saml:contoso", required: true }]);
    // A provider turned off behind the API's back (an older version, a restore): no dead end.
    await putSamlProviders(handle.db, (await getSamlProviders(handle.db)).map((p) => ({ ...p, enabled: false })), null);
    expect((await call("GET", "/auth/sso/route?email=ayse@contoso.test")).body).toEqual({ provider: null });
    expect((await call("POST", "/auth/login", { payload: { email: "ayse@contoso.test", password: PW } })).status).toBe(200);
  });
});

describe("existing sessions when a rule becomes required (finding 4)", () => {
  it("ends the domain's non-administrator sessions, keeps administrators' and other domains', and audits the count", async () => {
    await addProvider();
    const ayse = await sessionOf("ayse@contoso.test");
    const ayse2 = await sessionOf("ayse@contoso.test");
    const mehmet = await sessionOf("mehmet@partner.test");
    const [ayseRow] = await handle.db.select().from(users).where(eq(users.email, "ayse@contoso.test"));
    await handle.db.insert(tokens).values({ userId: ayseRow!.id, kind: "api", name: "mcp", tokenHash: hashToken("7dcde_api_test") });

    expect((await call("PUT", "/admin/sso-domains", { cookie: admin, payload: [{ domain: "contoso.test", provider: "saml:contoso", required: false }] })).status).toBe(200);
    expect(await lastAudit("auth.sso_sessions_ended")).toBeUndefined();
    expect((await call("GET", "/auth/me", { cookie: ayse })).status).toBe(200);

    expect((await call("PUT", "/admin/sso-domains", { cookie: admin, payload: [{ domain: "contoso.test", provider: "saml:contoso", required: true }] })).status).toBe(200);
    expect((await call("GET", "/auth/me", { cookie: ayse })).status).toBe(401);
    expect((await call("GET", "/auth/me", { cookie: ayse2 })).status).toBe(401);
    expect((await call("GET", "/auth/me", { cookie: admin })).status).toBe(200);
    expect((await call("GET", "/auth/me", { cookie: mehmet })).status).toBe(200);
    expect((await lastAudit("auth.sso_sessions_ended"))?.details).toMatchObject({ domains: ["contoso.test"], users: 1, sessions: 2 });
    // API / MCP tokens are not revoked (documented decision).
    expect(await handle.db.select().from(tokens).where(eq(tokens.kind, "api"))).toHaveLength(1);

    // Saving the same rules again ends nothing more.
    const before = (await handle.db.select().from(auditLog).where(eq(auditLog.action, "auth.sso_sessions_ended"))).length;
    await call("PUT", "/admin/sso-domains", { cookie: admin, payload: [{ domain: "contoso.test", provider: "saml:contoso", required: true }] });
    expect((await handle.db.select().from(auditLog).where(eq(auditLog.action, "auth.sso_sessions_ended"))).length).toBe(before);
  });
});

describe("account pairing by NameID (finding 5)", () => {
  it("pairs the NameID at the first SAML sign-in and refuses a changed NameID or the NameID under another address", async () => {
    await addProvider();
    await handle.db.insert(users).values({ email: "ayse.y@contoso.test", name: "Ayşe Y", passwordHash: await hashPassword(PW) });
    const first = await signIn("contoso", answer("ayse@contoso.test", {}, { nameId: "00u-ayse" }));
    expect(first.session).toBeDefined();
    const [row] = await handle.db.select().from(users).where(eq(users.email, "ayse@contoso.test"));
    expect(row!.prefs.samlIdentities).toEqual({ contoso: "00u-ayse" });
    expect((await signIn("contoso", answer("ayse@contoso.test", {}, { nameId: "00u-ayse" }))).session).toBeDefined();

    // Same address, another NameID of this provider.
    const changed = await signIn("contoso", answer("ayse@contoso.test", {}, { nameId: "00u-someone-else" }));
    expect(changed.location).toBe("/login?authError=saml_identity_mismatch");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ provider: "saml:contoso", reason: "identity_mismatch_name_id" });

    // Same NameID, another address (an existing account, or a new one the provider would create).
    const moved = await signIn("contoso", answer("ayse.y@contoso.test", {}, { nameId: "00u-ayse" }));
    expect(moved.location).toBe("/login?authError=saml_identity_mismatch");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "identity_mismatch_email" });
    await call("PUT", "/admin/saml-providers/contoso", { cookie: admin, payload: provider({ createAccounts: true }) });
    expect((await signIn("contoso", answer("new@contoso.test", {}, { nameId: "00u-ayse" }))).location).toBe("/login?authError=saml_identity_mismatch");
    expect(await handle.db.select().from(users).where(eq(users.email, "new@contoso.test"))).toHaveLength(0);

    // Users cannot write the pairing themselves.
    expect((await call("PATCH", "/me/prefs", { cookie: `cde_session=${first.session}`, payload: { samlIdentities: { contoso: "x" } } })).status).toBe(400);
  });

  it("refuses a multi-valued e-mail attribute and a transient NameID", async () => {
    await addProvider();
    const multi = await signIn("contoso", answer("ayse@contoso.test", { [EMAIL_ATTR]: ["ayse@contoso.test", "admin@contoso.test"] }));
    expect(multi.location).toBe("/login?authError=saml_no_email");
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "email_multi_valued" });
    const transient = await signIn("contoso", answer("ayse@contoso.test", {}, { nameId: "_t123", nameIdFormat: "urn:oasis:names:tc:SAML:2.0:nameid-format:transient" }));
    expect(transient.location).toBe("/login?authError=saml_no_name_id");
  });
});

describe("break-glass and the admin group (finding 6)", () => {
  it("a system administrator of a required domain needs two-factor; the sign-in is audited as auth.sso_break_glass", async () => {
    await addProvider();
    await call("PUT", "/admin/sso-domains", { cookie: admin, payload: [{ domain: "contoso.test", provider: "saml:contoso", required: true }] });
    const none = await call("POST", "/auth/login", { payload: { email: "admin@contoso.test", password: PW } });
    expect(none.status).toBe(403);
    expect(none.body.error).toBe("sso_break_glass_two_factor");
    expect(cookieOf(none.res, "cde_session")).toBeUndefined();
    expect((await lastAudit("auth.login_failed"))?.details).toMatchObject({ reason: "sso_break_glass_no_two_factor" });

    const [adminRow] = await handle.db.select().from(users).where(eq(users.email, "admin@contoso.test"));
    const secret = newTotpSecret();
    await handle.db.insert(userTwoFactor).values({ userId: adminRow!.id, secret: encryptSecret(secretKey, secret), enabledAt: new Date(), lastStep: null, recoveryCodes: [] });
    const first = await call("POST", "/auth/login", { payload: { email: "admin@contoso.test", password: PW } });
    expect(first.body).toEqual({ twoFactor: "verify" });
    expect(cookieOf(first.res, "cde_session")).toBeUndefined();
    const challenge = cookieOf(first.res, "cde_2fa");
    const verify = await call("POST", "/auth/two-factor/challenge/verify", { cookie: `cde_2fa=${challenge}`, payload: { code: totpCode(secret, totpStep()) } });
    expect(verify.status, verify.raw).toBe(200);
    expect(cookieOf(verify.res, "cde_session")).toBeDefined();
    expect(await lastAudit("auth.sso_break_glass")).toMatchObject({ userId: adminRow!.id });
  });

  it("a SAML sign-in without the admin group takes back what the group gave, nothing else", async () => {
    await addProvider({ createAccounts: true, adminGroup: "sitekeep-admins" });
    const granted = await signIn("contoso", answer("new@contoso.test", { [GROUPS_ATTR]: ["sitekeep-admins"] }));
    expect(granted.session).toBeDefined();
    const isAdmin = async (email: string) => (await handle.db.select().from(users).where(eq(users.email, email)))[0]!.isAdmin;
    expect(await isAdmin("new@contoso.test")).toBe(true);

    expect((await signIn("contoso", answer("new@contoso.test", { [GROUPS_ATTR]: ["staff"] }))).session).toBeDefined();
    expect(await isAdmin("new@contoso.test")).toBe(false);
    expect((await lastAudit("user.updated"))?.details).toMatchObject({ isAdmin: false, provider: "saml:contoso", group: "sitekeep-admins" });

    // Granted again by the group, then confirmed by hand in Administration → Users: the group no longer takes it.
    await signIn("contoso", answer("new@contoso.test", { [GROUPS_ATTR]: ["sitekeep-admins"] }));
    const [row] = await handle.db.select().from(users).where(eq(users.email, "new@contoso.test"));
    expect(row!.prefs.samlAdminGrant).toBe("contoso");
    expect((await call("PATCH", `/users/${row!.id}`, { cookie: admin, payload: { isAdmin: true } })).status).toBe(200);
    await signIn("contoso", answer("new@contoso.test", { [GROUPS_ATTR]: [] }));
    expect(await isAdmin("new@contoso.test")).toBe(true);

    // An administrator made by hand is never demoted by SAML.
    await call("PUT", "/admin/sso-domains", { cookie: admin, payload: [] });
    expect((await signIn("contoso", answer("admin@contoso.test"))).session).toBeDefined();
    expect(await isAdmin("admin@contoso.test")).toBe(true);
  });
});

describe("abuse limits and certificates (findings 7, 8)", () => {
  it("rate-limits unauthenticated /start per IP", async () => {
    await addProvider();
    for (let i = 0; i < SAML_STARTS_PER_IP; i++) {
      const res = await app.inject({ method: "GET", url: "/api/v1/auth/saml/contoso/start", headers: { host: HOST } });
      expect(res.headers.location).toMatch(/^https:\/\/idp\.contoso\.test\//);
    }
    const blocked = await app.inject({ method: "GET", url: "/api/v1/auth/saml/contoso/start", headers: { host: HOST } });
    expect(blocked.headers.location).toBe("/login?authError=saml_rate_limited");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(cookieOf(blocked, "cde_saml")).toBeUndefined();
  });

  it("parses certificates on save: refuses unreadable and expired ones, shows the expiry", async () => {
    const p = await addProvider();
    expect(p.certificateExpiries).toHaveLength(1);
    expect(Date.parse(p.certificateExpiries[0])).toBeGreaterThan(Date.now());

    const garbage = `-----BEGIN CERTIFICATE-----\n${"QUJD".repeat(80)}\n-----END CERTIFICATE-----`;
    const bad = await call("POST", "/admin/saml-providers", { cookie: admin, payload: provider({ id: "bad", idpCertificates: [garbage] }) });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/X\.509/);

    // Expired: the same certificate, checked as if it were the year 2200.
    const input = { ...provider(), enabled: true, buttonColor: "#0f766e", createAccounts: false, defaultCompanyId: null, emailAttribute: EMAIL_ATTR, nameAttribute: NAME_ATTR, groupsAttribute: GROUPS_ATTR, adminGroup: null };
    expect(() => cleanSamlInput(input, Date.parse("2200-01-01"))).toThrow(/expired|doldu/);
    expect(() => cleanSamlInput(input)).not.toThrow();
  });
});
