/**
 * Sign-in with SAML 2.0 and the single sign-on domain rules (docs/features/SSO.md):
 *   public                 GET /auth/saml/:id/start, POST /auth/saml/:id/acs, GET /auth/saml/:id/finish,
 *                          GET /auth/saml/:id/metadata, GET /auth/sso/route
 *   system administrators  GET/POST /admin/saml-providers, PUT/DELETE /admin/saml-providers/:id,
 *                          POST /admin/saml-providers/parse-metadata, GET/PUT /admin/sso-domains
 *
 * The response is posted by the identity provider's page (a cross-site POST), which carries no
 * SameSite=Lax cookie. So the Assertion Consumer Service only validates it, keeps the result for one
 * minute under a random key and redirects (303) to /finish: a top-level GET that does carry the flow
 * cookie set at /start. /finish signs in only when the response answered the request of that same
 * browser (its InResponseTo is the request id in the cookie), so a response cannot be planted in
 * someone else's browser.
 */
import { hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  SAML_DEFAULTS,
  SSO_MAX_DOMAINS,
  emailAllowedForOidc,
  normalizeSsoDomains,
  type OidcButtonDto,
  type SamlProviderDto,
  type SamlProviderInput,
} from "@sitekeep/shared";
import type { ResolvedDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { HttpError, badRequest, forbidden, notFound } from "../core/platform/http.js";
import { decryptSecret, encryptSecret } from "../core/platform/secrets.js";
import type { Db } from "../db/index.js";
import { companies, users } from "../db/schema.js";
import { msg } from "../i18n/index.js";
import { publicBaseUrl } from "../oauth/config.js";
import { setNoticeCookie, takeNoticeCookie } from "../privacy/notice.js";
import { FailureLimiter } from "../oauth/rate-limit.js";
import { federatedSignIn } from "./federated.js";
import {
  SAML_FLOW_COOKIE,
  SAML_FLOW_PATH,
  SAML_FLOW_SECONDS,
  SamlError,
  finishSamlFlow,
  parseIdpMetadata,
  samlList,
  samlMetadata,
  samlMultiValued,
  samlText,
  samlTransientNameId,
  startSamlFlow,
} from "./saml.js";
import { SAML_MAX_PROVIDERS, cleanSamlInput, getSamlProvider, getSamlProviders, putSamlProviders, toSamlProviderDto, type StoredSamlProvider } from "./saml-settings.js";
import { getOidcProvider, getOidcProviders } from "./oidc-settings.js";
import { assertRequiredRulesKept, endSessionsOfNewlyRequired, getSsoDomains, putSsoDomains, ssoRoute } from "./sso-domains.js";

const providerInput = z.object({
  id: z.string().trim().toLowerCase().min(1).max(32),
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(SAML_DEFAULTS.enabled),
  idpEntityId: z.string().trim().min(1).max(500),
  idpSsoUrl: z.string().trim().min(1).max(2000),
  idpCertificates: z.array(z.string().max(30_000)).min(1).max(5),
  buttonLabel: z.string().trim().min(1).max(100),
  buttonColor: z.string().trim().default(SAML_DEFAULTS.buttonColor),
  allowedDomains: z.array(z.string().max(253)).max(50).default([]),
  createAccounts: z.boolean().default(SAML_DEFAULTS.createAccounts),
  defaultCompanyId: z.string().uuid().nullable().default(null),
  emailAttribute: z.string().max(300).default(SAML_DEFAULTS.emailAttribute),
  nameAttribute: z.string().max(300).default(SAML_DEFAULTS.nameAttribute),
  groupsAttribute: z.string().max(300).default(SAML_DEFAULTS.groupsAttribute),
  adminGroup: z.string().max(200).nullable().default(null),
});

/** The browser's flow (encrypted cookie): provider, request id, expiry. */
interface SamlFlow {
  p: string;
  r: string;
  exp: number;
}

/** Validated responses waiting for /finish (one minute, one use). */
const pending = new Map<
  string,
  { at: number; providerId: string; inResponseTo: string; email: string | null; emailMultiValued: boolean; nameId: string | null; nameIdTransient: boolean; name: string; groups: string[] }
>();
const PENDING_MS = 60_000;
/** Unauthenticated /start per client IP: each one stores a request id for ten minutes. */
export const SAML_STARTS_PER_IP = 30;
const SAML_STARTS_WINDOW_MS = 10 * 60_000;

function sweepPending(): void {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > PENDING_MS) pending.delete(k);
  if (pending.size > 5000) for (const k of [...pending.keys()].slice(0, 500)) pending.delete(k);
}

function flowKey(secretKey: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", secretKey, Buffer.alloc(0), "sitekeep.auth.saml-flow.v1", 32));
}

function sealFlow(secretKey: Buffer, flow: SamlFlow): string {
  return Buffer.from(encryptSecret(flowKey(secretKey), JSON.stringify(flow))).toString("base64url");
}

function openFlow(secretKey: Buffer, sealed: string | undefined): SamlFlow | null {
  if (!sealed || sealed.length > 2000) return null;
  try {
    const f = JSON.parse(decryptSecret(flowKey(secretKey), Buffer.from(sealed, "base64url").toString("utf8"))) as SamlFlow;
    return typeof f.p === "string" && typeof f.r === "string" && typeof f.exp === "number" && f.exp > Date.now() ? f : null;
  } catch {
    return null;
  }
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function requireAdmin(req: FastifyRequest) {
  if (!req.user?.isAdmin) throw forbidden(msg("admin:errors.adminOnly"));
}

/** The sign-in page's SAML buttons: enabled providers. */
export async function samlButtons(db: Db): Promise<OidcButtonDto[]> {
  return (await getSamlProviders(db)).filter((p) => p.enabled).map((p) => ({ id: p.id, label: p.buttonLabel, color: p.buttonColor }));
}

export async function samlRoutes(api: FastifyInstance, deps: ResolvedDeps) {
  const { db, secretKey } = deps;
  const base = (req: FastifyRequest) => publicBaseUrl(deps.oauth, req);
  const startLimiter = new FailureLimiter(SAML_STARTS_PER_IP, SAML_STARTS_WINDOW_MS);
  const toLogin = (reply: FastifyReply, code: string) => reply.redirect(`/login?authError=${code}`);
  const providerOf = async (req: FastifyRequest) => {
    const p = await getSamlProvider(db, (req.params as { id: string }).id);
    if (!p) throw notFound(msg("auth:entities.samlProvider"));
    return p;
  };
  const failed = async (providerId: string, reason: string, email?: string | null) => {
    const [known] = email ? await db.select({ id: users.id }).from(users).where(eq(users.email, email)) : [];
    await audit(db, { userId: known?.id ?? null, action: "auth.login_failed", details: { ...(email && { email }), provider: `saml:${providerId}`, reason } });
  };

  // ---- The flow (public) ------------------------------------------------------------------------

  api.get("/auth/saml/:id/start", { config: { public: true } }, async (req, reply) => {
    const p = await providerOf(req);
    if (!p.enabled) return toLogin(reply, "saml_disabled");
    // A flood of starts would fill the request store: a few per minute and IP are plenty for people.
    const wait = startLimiter.retryAfter(req.ip);
    if (wait) {
      reply.header("retry-after", String(wait));
      return toLogin(reply, "saml_rate_limited");
    }
    startLimiter.fail(req.ip);
    try {
      const { url, requestId } = await startSamlFlow(p, base(req));
      const notice = z.object({ notice: z.coerce.number().int().min(1).optional() }).safeParse(req.query);
      setNoticeCookie(reply, notice.success ? notice.data.notice : null, !!deps.secureCookies, SAML_FLOW_PATH);
      reply.setCookie(SAML_FLOW_COOKIE, sealFlow(secretKey, { p: p.id, r: requestId, exp: Date.now() + SAML_FLOW_SECONDS * 1000 }), {
        path: SAML_FLOW_PATH,
        httpOnly: true,
        sameSite: "lax",
        secure: !!deps.secureCookies,
        maxAge: SAML_FLOW_SECONDS,
      });
      return reply.redirect(url);
    } catch (error) {
      api.log.warn({ err: error, provider: p.id }, "SAML sign-in could not start");
      return toLogin(reply, "saml_failed");
    }
  });

  // Form bodies only for the Assertion Consumer Service: the rest of the API keeps refusing them.
  await api.register(async (scope) => {
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 512 * 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    });

    scope.post("/auth/saml/:id/acs", { config: { public: true } }, async (req, reply) => {
      const p = await providerOf(req);
      if (!p.enabled) return toLogin(reply, "saml_disabled");
      const body = z.object({ SAMLResponse: z.string().min(1).max(500_000) }).safeParse(req.body);
      if (!body.success) return toLogin(reply, "saml_failed");
      let result;
      try {
        result = await finishSamlFlow(p, base(req), body.data.SAMLResponse);
      } catch (error) {
        api.log.warn({ err: error, provider: p.id }, "SAML sign-in failed");
        await failed(p.id, error instanceof SamlError ? `saml_${error.code}` : "error");
        await deps.signInSecurity.fail(req, { kind: "saml" });
        return toLogin(reply, "saml_failed");
      }
      sweepPending();
      const key = randomBytes(24).toString("base64url");
      pending.set(key, {
        at: Date.now(),
        providerId: p.id,
        inResponseTo: result.inResponseTo,
        email: samlText(result.profile, p.emailAttribute)?.toLowerCase() ?? null,
        emailMultiValued: samlMultiValued(result.profile, p.emailAttribute),
        nameId: samlText(result.profile, ""),
        nameIdTransient: samlTransientNameId(result.profile),
        name: samlText(result.profile, p.nameAttribute) ?? "",
        groups: samlList(result.profile, p.groupsAttribute),
      });
      return reply.redirect(`${SAML_FLOW_PATH}/${encodeURIComponent(p.id)}/finish?k=${key}`, 303);
    });
  });

  api.get("/auth/saml/:id/finish", { config: { public: true } }, async (req, reply) => {
    const p = await providerOf(req);
    const flow = openFlow(secretKey, req.cookies[SAML_FLOW_COOKIE]);
    reply.clearCookie(SAML_FLOW_COOKIE, { path: SAML_FLOW_PATH });
    const noticeAck = takeNoticeCookie(req, reply, SAML_FLOW_PATH);
    const { k } = z.object({ k: z.string().max(100).default("") }).parse(req.query);
    sweepPending();
    const got = pending.get(k);
    pending.delete(k);
    if (!p.enabled) return toLogin(reply, "saml_disabled");
    if (!got || got.providerId !== p.id || !flow || flow.p !== p.id || !sameText(flow.r, got.inResponseTo)) {
      await failed(p.id, "saml_browser_mismatch");
      return toLogin(reply, "saml_invalid_state");
    }
    const refuse = async (code: string, reason: string, email?: string | null) => {
      await failed(p.id, reason, email);
      return toLogin(reply, code);
    };
    const email = got.email;
    // One person, one address: a list of addresses could pick someone else's account.
    if (got.emailMultiValued) return refuse("saml_no_email", "email_multi_valued");
    if (!email || !z.string().email().safeParse(email).success) return refuse("saml_no_email", "no_email");
    // The NameID ties the account to the provider's person (federated.ts): it must not change at every sign-in.
    if (!got.nameId || got.nameIdTransient) return refuse("saml_no_name_id", got.nameId ? "name_id_transient" : "no_name_id", email);
    if (!emailAllowedForOidc(email, p.allowedDomains)) return refuse("saml_domain_not_allowed", "domain_not_allowed", email);
    const result = await federatedSignIn(
      deps,
      reply,
      {
        kind: "saml",
        providerId: p.id,
        email,
        subject: got.nameId,
        name: got.name,
        adminByGroup: !!p.adminGroup && got.groups.includes(p.adminGroup),
        adminGroup: p.adminGroup,
        createAccounts: p.createAccounts,
        defaultCompanyId: p.defaultCompanyId,
      },
      noticeAck,
    );
    if ("refused" in result) return refuse(result.refused.code, result.refused.reason, email);
    return reply.redirect(result.redirect);
  });

  api.get("/auth/saml/:id/metadata", { config: { public: true } }, async (req, reply) => {
    const p = await providerOf(req);
    return reply.type("application/samlmetadata+xml; charset=utf-8").send(samlMetadata(p, base(req)));
  });

  /** Where the sign-in page sends a typed address (only the domain matters: nothing about accounts). */
  api.get("/auth/sso/route", { config: { public: true } }, async (req) => {
    const { email } = z.object({ email: z.string().trim().max(320).default("") }).parse(req.query);
    return ssoRoute(db, email);
  });

  // ---- Administration: SAML providers -----------------------------------------------------------

  const list = async (req: FastifyRequest): Promise<SamlProviderDto[]> => (await getSamlProviders(db)).map((p) => toSamlProviderDto(p, base(req), !deps.oauth.publicUrl));

  async function checked(body: SamlProviderInput): Promise<StoredSamlProvider> {
    const next = cleanSamlInput(body);
    if (next.defaultCompanyId) {
      const [c] = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, next.defaultCompanyId));
      if (!c) throw badRequest(msg("errors:notFound", { what: msg("auth:entities.company") }));
    }
    return next;
  }

  const summary = (p: StoredSamlProvider) => ({
    id: p.id,
    name: p.name,
    idpEntityId: p.idpEntityId,
    idpSsoUrl: p.idpSsoUrl,
    enabled: p.enabled,
    createAccounts: p.createAccounts,
    allowedDomains: p.allowedDomains,
    certificates: p.idpCertificates.length,
    adminGroup: p.adminGroup,
  });

  api.get("/admin/saml-providers", async (req) => {
    requireAdmin(req);
    return list(req);
  });

  api.post("/admin/saml-providers", async (req) => {
    requireAdmin(req);
    const body = providerInput.parse(req.body) as SamlProviderInput;
    const all = await getSamlProviders(db);
    if (all.some((p) => p.id === body.id)) throw new HttpError(409, "saml_provider_exists", msg("auth:errors.samlProviderExists", { id: body.id }));
    if (all.length >= SAML_MAX_PROVIDERS) throw badRequest(msg("auth:errors.samlTooMany", { max: SAML_MAX_PROVIDERS }));
    const next = await checked(body);
    await putSamlProviders(db, [...all, next], req.user!.id);
    await audit(db, { userId: req.user!.id, action: "auth.saml_provider_created", details: summary(next) });
    return list(req);
  });

  api.put<{ Params: { id: string } }>("/admin/saml-providers/:id", async (req) => {
    requireAdmin(req);
    const all = await getSamlProviders(db);
    const previous = all.find((p) => p.id === req.params.id);
    if (!previous) throw notFound(msg("auth:entities.samlProvider"));
    const body = providerInput.parse({ ...(req.body as object), id: previous.id }) as SamlProviderInput;
    const next = await checked(body);
    // A required domain rule must keep a provider that can sign its people in.
    await assertRequiredRulesKept(db, `saml:${previous.id}`, next);
    await putSamlProviders(db, all.map((p) => (p.id === previous.id ? next : p)), req.user!.id);
    await audit(db, {
      userId: req.user!.id,
      action: "auth.saml_provider_updated",
      details: { ...summary(next), ...(JSON.stringify(previous.idpCertificates) !== JSON.stringify(next.idpCertificates) && { certificatesChanged: true }) },
    });
    return list(req);
  });

  api.delete<{ Params: { id: string } }>("/admin/saml-providers/:id", async (req) => {
    requireAdmin(req);
    const all = await getSamlProviders(db);
    const gone = all.find((p) => p.id === req.params.id);
    if (!gone) throw notFound(msg("auth:entities.samlProvider"));
    await putSamlProviders(db, all.filter((p) => p.id !== gone.id), req.user!.id);
    // Domain rules that pointed at it go too (a required rule would otherwise lock its people out).
    const rules = await getSsoDomains(db);
    const kept = rules.filter((r) => r.provider !== `saml:${gone.id}`);
    if (kept.length !== rules.length) await putSsoDomains(db, kept, req.user!.id);
    await audit(db, {
      userId: req.user!.id,
      action: "auth.saml_provider_deleted",
      details: { id: gone.id, name: gone.name, idpEntityId: gone.idpEntityId, ...(kept.length !== rules.length && { domainRulesRemoved: rules.length - kept.length }) },
    });
    return list(req);
  });

  /** Reads pasted identity provider metadata (no network): entity id, sign-on URL, certificates. */
  api.post("/admin/saml-providers/parse-metadata", async (req) => {
    requireAdmin(req);
    const { xml } = z.object({ xml: z.string().min(1).max(500_000) }).parse(req.body);
    try {
      return parseIdpMetadata(xml);
    } catch {
      throw badRequest(msg("auth:errors.samlMetadataInvalid"));
    }
  });

  // ---- Administration: single sign-on domain rules -----------------------------------------------

  api.get("/admin/sso-domains", async (req) => {
    requireAdmin(req);
    return getSsoDomains(db);
  });

  api.put("/admin/sso-domains", async (req) => {
    requireAdmin(req);
    const body = z
      .array(z.object({ domain: z.string().max(253), provider: z.string().max(40), required: z.boolean().default(false) }))
      .max(SSO_MAX_DOMAINS)
      .parse(req.body);
    const next = normalizeSsoDomains(body);
    if (!next) throw badRequest(msg("auth:errors.ssoDomainInvalid"));
    for (const r of next) {
      // The provider must exist and accept the domain's addresses (its own allowed domains).
      const [kind, id] = r.provider.split(":") as ["oidc" | "saml", string];
      const provider = kind === "saml" ? await getSamlProvider(db, id) : await getOidcProvider(db, id);
      if (!provider) throw badRequest(msg("auth:errors.ssoDomainProvider", { provider: r.provider, domain: r.domain }));
      if (!emailAllowedForOidc(`x@${r.domain}`, provider.allowedDomains))
        throw badRequest(msg("auth:errors.ssoDomainNotAllowed", { provider: r.provider, domain: r.domain }));
      // Required needs a provider that can sign people in.
      if (r.required && !provider.enabled) throw badRequest(msg("auth:errors.ssoDomainProviderOff", { provider: r.provider, domain: r.domain }));
    }
    const before = await getSsoDomains(db);
    await putSsoDomains(db, next, req.user!.id);
    if (JSON.stringify(before) !== JSON.stringify(next)) await audit(db, { userId: req.user!.id, action: "auth.sso_domains", details: { from: before, to: next } });
    // Newly required: the covered people's existing sessions end (system administrators keep theirs).
    const ended = await endSessionsOfNewlyRequired(db, before, next);
    if (ended.domains.length)
      await audit(db, { userId: req.user!.id, action: "auth.sso_sessions_ended", details: { domains: ended.domains, users: ended.users, sessions: ended.sessions } });
    return next;
  });

  /** The admin screen's provider list for the domain rules: OpenID Connect and SAML, with their labels. */
  api.get("/admin/sso-providers", async (req) => {
    requireAdmin(req);
    const out: { ref: string; name: string; enabled: boolean; allowedDomains: string[] }[] = [];
    for (const p of await getOidcProviders(db)) out.push({ ref: `oidc:${p.id}`, name: p.name, enabled: p.enabled, allowedDomains: p.allowedDomains });
    for (const p of await getSamlProviders(db)) out.push({ ref: `saml:${p.id}`, name: p.name, enabled: p.enabled, allowedDomains: p.allowedDomains });
    return out;
  });
}
