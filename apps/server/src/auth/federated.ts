/**
 * The account side of a sign-in through an organisation's identity provider, shared by OpenID Connect
 * (oidc-routes.ts) and SAML (saml-routes.ts), docs/features/SSO.md:
 *
 * - an active account with the address signs in (just-in-time link by the provider's address);
 * - an invited (pending) person's newest open invitation is accepted;
 * - a new person gets an account only when the provider creates accounts;
 * - a domain rule requiring another provider refuses (`sso_required`);
 * - SAML: the account is paired with the provider's NameID at its first SAML sign-in
 *   (users.prefs.samlIdentities); later the same address with another NameID, or the same NameID with
 *   another address, is refused (`saml_identity_mismatch`);
 * - the provider's admin group grants system administrator; for SAML a sign-in without the group takes
 *   back what that group granted (never rights given in Administration → Users, never the last
 *   administrator); OpenID Connect never takes it away here;
 * - then the privacy notice and the two-factor step, as after a password.
 */
import type { FastifyReply } from "fastify";
import { and, eq, ne, sql } from "drizzle-orm";
import type { SsoProviderRef, UserPrefs } from "@sitekeep/shared";
import type { ResolvedDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { hashPassword, newToken } from "../core/security/auth.js";
import type { Db } from "../db/index.js";
import { companies, users } from "../db/schema.js";
import { refreshSeats } from "../license/state.js";
import { checkPrivacyNotice, recordPrivacyNotice } from "../privacy/notice.js";
import { googleDisplayName } from "./google-settings.js";
import { acceptInvitationOfUser } from "./invitations.js";
import { afterFirstFactor } from "./session.js";
import { ssoBlocks } from "./sso-domains.js";

export interface FederatedIdentity {
  kind: "oidc" | "saml";
  /** The provider's short id ("entra"). */
  providerId: string;
  /** The address, lower case, already checked against the provider's rules (verified, allowed domains). */
  email: string;
  /** SAML: the NameID, the provider's own id of the person (paired with the account). */
  subject?: string | null;
  name: string;
  /** The provider's groups contain its admin group. */
  adminByGroup: boolean;
  adminGroup: string | null;
  createAccounts: boolean;
  defaultCompanyId: string | null;
  /** A provider the administrator trusts asserted a multi-factor sign-in: no SiteKeep second step. */
  providerMfa?: boolean;
}

/** Where to send the browser: the app, the second step, or the sign-in page with an error code and audit reason. */
export type FederatedResult = { redirect: string } | { refused: { code: string; reason: string } };

export async function federatedSignIn(
  deps: ResolvedDeps,
  reply: FastifyReply,
  id: FederatedIdentity,
  noticeAck: number | null | undefined,
): Promise<FederatedResult> {
  const { db } = deps;
  const idp: SsoProviderRef = `${id.kind}:${id.providerId}`;
  const notAllowed = (reason: string): FederatedResult => ({ refused: { code: `${id.kind}_account_not_allowed`, reason } });

  // Single sign-on required for this domain through another provider.
  if (await ssoBlocks(db, id.email, idp)) return { refused: { code: "sso_required", reason: "sso_required_other_provider" } };

  const [existing] = await db.select().from(users).where(eq(users.email, id.email));
  if (id.kind === "saml" && id.subject) {
    const mismatch = await samlSubjectMismatch(db, id.providerId, id.subject, existing ?? null);
    if (mismatch) return { refused: { code: "saml_identity_mismatch", reason: mismatch } };
  }
  let user = existing ?? null;
  let created = false;
  let invitation = false;
  // Privacy notice (privacy/notice.ts): an existing or invited account before anything changes, a new one once created.
  let notice = existing ? await checkPrivacyNotice(db, existing.id, noticeAck) : null;
  if (notice && !notice.ok) return { redirect: "/login?authError=privacy_notice_required" };
  if (existing?.pending) {
    // Invited: the provider confirmed the invited address, as the invitation link would.
    user = await acceptInvitationOfUser(db, existing.id, { name: id.name || null, provider: idp });
    if (!user) return notAllowed("no_open_invitation");
    invitation = true;
  } else if (existing?.disabled) {
    return notAllowed("account_disabled");
  } else if (!existing) {
    if (!id.createAccounts) return notAllowed("no_account");
    user = await createFederatedAccount(db, idp, id.defaultCompanyId, id.email, id.name, id.adminByGroup, id.kind === "saml" ? id.providerId : null);
    if (!user) return notAllowed("no_account");
    created = true;
  }
  if (!user) return notAllowed("no_account");
  if (id.kind === "saml" && id.subject && !user.prefs?.samlIdentities?.[id.providerId]) {
    const [linked] = await db
      .update(users)
      .set({
        prefs: sql`jsonb_set(coalesce(${users.prefs}, '{}'::jsonb), '{samlIdentities}', coalesce(${users.prefs} -> 'samlIdentities', '{}'::jsonb) || jsonb_build_object(${id.providerId}::text, ${id.subject}::text))`,
      })
      .where(eq(users.id, user.id))
      .returning();
    if (linked) user = linked;
  }
  if (id.adminByGroup && !user.isAdmin) {
    // Group → system administrator, granted at sign-in. SAML remembers which provider granted it.
    const [promoted] = await db
      .update(users)
      .set({ isAdmin: true, ...(id.kind === "saml" && { prefs: { ...(user.prefs ?? {}), samlAdminGrant: id.providerId } }) })
      .where(eq(users.id, user.id))
      .returning();
    if (promoted) user = promoted;
    await audit(db, { userId: user.id, action: "user.updated", targetType: "user", targetId: user.id, details: { isAdmin: true, provider: idp, group: id.adminGroup } });
  } else if (id.kind === "saml" && !id.adminByGroup && user.isAdmin && user.prefs?.samlAdminGrant === id.providerId && (await anotherAdmin(db, user.id))) {
    // Symmetric for SAML: no longer in the group → the rights that group gave go (never the last administrator).
    const { samlAdminGrant: _granted, ...prefs } = user.prefs;
    const [demoted] = await db.update(users).set({ isAdmin: false, prefs }).where(eq(users.id, user.id)).returning();
    if (demoted) user = demoted;
    await audit(db, { userId: user.id, action: "user.updated", targetType: "user", targetId: user.id, details: { isAdmin: false, provider: idp, group: id.adminGroup } });
  }

  notice ??= await checkPrivacyNotice(db, user.id, noticeAck);
  if (!notice.ok) return { redirect: "/login?authError=privacy_notice_required" };
  await recordPrivacyNotice(db, user.id, notice.accept, invitation ? `invitation_${id.kind}` : id.kind);

  const providerMfa = !!id.providerMfa;
  const challenge = await afterFirstFactor(deps, user, reply, { provider: id.kind, idp: id.providerId, ...(invitation && { invitation: true }) }, { providerMfa });
  if (challenge) return { redirect: "/login?twoFactor=1" };
  deps.signInSecurity.succeed(id.email);
  await audit(db, {
    userId: user.id,
    action: `auth.${id.kind}_login`,
    details: { provider: id.providerId, ...(created && { provisioned: true }), ...(invitation && { invitation: true }), ...(providerMfa && { providerMfa: true }) },
  });
  return { redirect: "/" };
}

/**
 * SAML account pairing: why this sign-in is refused, or null. The address's account is paired with
 * another NameID of this provider ("name_id_changed"), or this NameID is paired with another account
 * ("email_changed"; an administrator corrects the address in Administration → Users first).
 */
async function samlSubjectMismatch(db: Db, providerId: string, subject: string, existing: { id: string; prefs: UserPrefs | null } | null): Promise<string | null> {
  const paired = existing?.prefs?.samlIdentities?.[providerId];
  if (paired && paired !== subject) return "identity_mismatch_name_id";
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`${users.prefs} -> 'samlIdentities' ->> ${providerId}::text = ${subject}::text`, existing ? ne(users.id, existing.id) : undefined))
    .limit(1);
  return other ? "identity_mismatch_email" : null;
}

/** Another active system administrator exists. */
async function anotherAdmin(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.disabled, false), ne(users.id, userId)))
    .limit(1);
  return !!row;
}

/** A new, non-administrator account (administrator when the provider's admin group says so). */
async function createFederatedAccount(
  db: Db,
  idp: SsoProviderRef,
  defaultCompanyId: string | null,
  email: string,
  name: string,
  isAdmin: boolean,
  samlProviderId: string | null,
) {
  let companyId = defaultCompanyId;
  if (companyId) {
    const [c] = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
    if (!c) companyId = null;
  }
  try {
    const [created] = await db
      .insert(users)
      .values({
        email,
        name: googleDisplayName(email, name),
        passwordHash: await hashPassword(newToken("secret")),
        isAdmin,
        companyId,
        ...(isAdmin && samlProviderId && { prefs: { samlAdminGrant: samlProviderId } }),
      })
      .returning();
    if (!created) return null;
    await refreshSeats(db);
    await audit(db, {
      userId: created.id,
      action: "user.created",
      targetType: "user",
      targetId: created.id,
      details: { provider: idp, domain: email.slice(email.lastIndexOf("@") + 1), ...(isAdmin && { isAdmin: true }) },
    });
    return created;
  } catch {
    // Created by a parallel sign-in a moment ago.
    const [again] = await db.select().from(users).where(eq(users.email, email));
    return again && !again.disabled && !again.pending ? again : null;
  }
}
