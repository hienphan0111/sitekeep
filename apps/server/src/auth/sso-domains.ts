/**
 * Single sign-on domain rules (docs/features/SSO.md), stored in system_settings ("auth.sso.domains"):
 * an e-mail domain → its organisation's provider (OpenID Connect or SAML), optionally required.
 *
 * Routing: the sign-in page asks GET /auth/sso/route with the typed address and offers the provider.
 * Required: for such addresses every other way in is refused with 403 `sso_required`: the password
 * (POST /auth/login), an invitation accepted with a password, Google, and any other provider. System
 * administrators keep their password with two-factor, as the documented break-glass way in when the
 * provider is down (auth.sso_break_glass).
 *
 * A required rule is enforced only while its provider can be used (exists, is on and, for OpenID
 * Connect, may be reached): the administration refuses to turn such a provider off or to drop the
 * rule's domain from it, so this only happens when the privacy kill switch blocks an OpenID Connect
 * provider. Then nobody is offered a button that cannot work and nobody is locked out.
 */
import { and, eq, like, or } from "drizzle-orm";
import { emailAllowedForOidc, normalizeSsoDomains, ssoRuleFor, ssoStartUrl, type SsoDomainDto, type SsoProviderRef, type SsoRouteDto } from "@sitekeep/shared";
import { HttpError, badRequest } from "../core/platform/http.js";
import { getSetting, putSetting } from "../ai/settings.js";
import type { Db } from "../db/index.js";
import { users } from "../db/schema.js";
import { endSessions } from "./sign-in-security.js";
import { msg } from "../i18n/index.js";
import { getOidcProviders } from "./oidc-settings.js";
import { oidcRefusal } from "./oidc.js";
import { getSamlProviders } from "./saml-settings.js";

export const SSO_DOMAINS_KEY = "auth.sso.domains";
const CACHE_MS = 10_000;
let cache: { at: number; db: Db; value: SsoDomainDto[] } | null = null;

export async function getSsoDomains(db: Db): Promise<SsoDomainDto[]> {
  if (cache && cache.db === db && Date.now() - cache.at < CACHE_MS) return cache.value;
  const stored = await getSetting<SsoDomainDto[]>(db, SSO_DOMAINS_KEY, []);
  const value = (Array.isArray(stored) ? normalizeSsoDomains(stored) : null) ?? [];
  cache = { at: Date.now(), db, value };
  return value;
}

export async function putSsoDomains(db: Db, list: SsoDomainDto[], userId: string | null): Promise<void> {
  await putSetting(db, SSO_DOMAINS_KEY, list, userId);
  cache = { at: Date.now(), db, value: list };
}

/** The rule covering an address, or null. */
export async function ssoRule(db: Db, email: string): Promise<SsoDomainDto | null> {
  return ssoRuleFor(email.toLowerCase(), await getSsoDomains(db));
}

/** A provider reference as a button: its label and colour, or null when it does not exist or is turned off. */
export async function ssoProviderButton(db: Db, ref: SsoProviderRef): Promise<{ label: string; color: string; name: string; allowedDomains: string[] } | null> {
  const [kind, id] = ref.split(":") as ["oidc" | "saml", string];
  if (kind === "oidc") {
    const p = (await getOidcProviders(db)).find((x) => x.id === id);
    if (!p || !p.enabled || (await oidcRefusal(db, p))) return null;
    return { label: p.buttonLabel, color: p.buttonColor, name: p.name, allowedDomains: p.allowedDomains };
  }
  const p = (await getSamlProviders(db)).find((x) => x.id === id);
  if (!p || !p.enabled) return null;
  return { label: p.buttonLabel, color: p.buttonColor, name: p.name, allowedDomains: p.allowedDomains };
}

/** Where the sign-in page should send an address (GET /auth/sso/route). */
export async function ssoRoute(db: Db, email: string): Promise<SsoRouteDto> {
  const rule = await ssoRule(db, email);
  if (!rule) return { provider: null };
  const button = await ssoProviderButton(db, rule.provider);
  // A provider that cannot be used: nothing to offer, and the rule is not enforced (ssoBlocks).
  if (!button) return { provider: null };
  return { provider: rule.provider, label: button.label, color: button.color, url: ssoStartUrl(rule.provider), required: rule.required };
}

export function ssoRequiredError(provider: SsoProviderRef): HttpError {
  return new HttpError(403, "sso_required", msg("auth:errors.ssoRequired"), { provider, url: ssoStartUrl(provider) });
}

/**
 * The rule requiring single sign-on for this address through a provider other than `via` (null: any
 * other way in, a password or Google), or null when this way in is allowed.
 */
export async function ssoBlocks(db: Db, email: string, via: SsoProviderRef | null): Promise<SsoDomainDto | null> {
  const rule = await ssoRule(db, email);
  if (!rule?.required) return null;
  if (rule.provider === via) return null;
  return (await ssoProviderButton(db, rule.provider)) ? rule : null;
}

/**
 * A provider about to change (`next`, or null when it goes): the required domain rule it would leave
 * without a usable provider, as a 400 naming the rule, else nothing.
 */
export async function assertRequiredRulesKept(db: Db, ref: SsoProviderRef, next: { enabled: boolean; allowedDomains: string[] } | null): Promise<void> {
  for (const r of await getSsoDomains(db)) {
    if (!r.required || r.provider !== ref) continue;
    if (!next || !next.enabled) throw badRequest(msg("auth:errors.ssoRuleNeedsProvider", { domain: r.domain }));
    if (!emailAllowedForOidc(`x@${r.domain}`, next.allowedDomains)) throw badRequest(msg("auth:errors.ssoRuleNeedsDomain", { domain: r.domain }));
  }
}

/**
 * Rules just made required: the browser sessions of the people they now cover (their rule was not
 * required before) end, so a password session does not outlive the rule. System administrators keep
 * theirs (the administrator making the change stays signed in). Sessions do not record how they
 * started, so an SSO session of such a person ends too; they sign in again with the provider. API,
 * OAuth and MCP tokens are not touched (docs/features/SSO.md).
 */
export async function endSessionsOfNewlyRequired(db: Db, before: SsoDomainDto[], next: SsoDomainDto[]): Promise<{ domains: string[]; users: number; sessions: number }> {
  const domains = next.filter((r) => r.required && !before.some((b) => b.domain === r.domain && b.required)).map((r) => r.domain);
  const out = { domains, users: 0, sessions: 0 };
  if (!domains.length) return out;
  const candidates = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(eq(users.isAdmin, false), or(...domains.flatMap((d) => [like(users.email, `%@${d}`), like(users.email, `%.${d}`)]))));
  for (const u of candidates) {
    const email = u.email.toLowerCase();
    if (!ssoRuleFor(email, next)?.required || ssoRuleFor(email, before)?.required) continue;
    const ended = await endSessions(db, u.id);
    out.users += 1;
    out.sessions += ended;
  }
  return out;
}
