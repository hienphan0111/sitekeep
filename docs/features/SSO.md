# Enterprise single sign-on (SAML 2.0 and e-mail domain rules)

Date: 29.11.2026, review fixes 04.12.2026. Issue #280. Community. This page covers **SAML 2.0** sign-in and the **single
sign-on domain rules** that send an organisation's people to its provider and can make it the only
way in. OpenID Connect providers (Entra ID, Okta, Google Workspace, Keycloak …) are described in
[OpenID Connect sign-in](OIDC_SIGN_IN.md); the domain rules work with both kinds.

Related: [sign-in security](SIGN_IN_SECURITY.md) (two-factor, locks, sessions),
[invitations](INVITATIONS.md), [audit log](AUDIT_LOG.md), [security log](SECURITY_LOG.md).

---

## In short

| | |
|---|---|
| Where | **Administration → Sign-in Security**: *SAML 2.0 Sign-in* (providers) and *Single Sign-on Domains* (rules). Stored in `system_settings` (`auth.saml.providers`, `auth.sso.domains`); no environment variables, no migration |
| SAML flow | SP-initiated only: AuthnRequest by HTTP-Redirect, Response by HTTP-POST to the Assertion Consumer Service (ACS). IdP-initiated responses are refused |
| Checks | Assertion signed by one of the provider's certificates with SHA-256 or stronger (**any SHA-1 `SignatureMethod` or `DigestMethod` is refused**), exactly one assertion (signature wrapping refused), no DOCTYPE in the response, Issuer = the provider's entity id, Audience = SiteKeep's entity id, NotBefore/NotOnOrAfter with 60 s skew, a **bearer SubjectConfirmation whose Recipient = the ACS URL and that has a NotOnOrAfter**, the Response's Destination = the ACS URL when it has one, **InResponseTo = a request this server made in the last 10 minutes**, used once; replayed assertions refused. node-saml 5.x only logs a wrong Recipient or Destination, so SiteKeep checks them itself (`checkResponse`, `checkConfirmation` in `auth/saml.ts`) |
| Browser binding | The request id is also kept in an encrypted, httpOnly cookie (`cde_saml`, path `/api/v1/auth/saml`, 10 min). The ACS (a cross-site POST that carries no SameSite=Lax cookie) validates the response, keeps the result one minute under a random key and redirects (303) to `/finish`, a top-level GET that carries the cookie. Sign-in happens only if the response answered *that browser's* request, so a response cannot be planted in someone else's browser (login CSRF) |
| Who gets in | Same as OpenID Connect ([`auth/federated.ts`](../../apps/server/src/auth/federated.ts)): an active account with the address (just-in-time link), an invited person (the invitation is accepted), a new person only when **Create Accounts at First Sign-in** is on |
| Account pairing | At an account's first SAML sign-in through a provider, the provider's **NameID** is stored on the account (`users.prefs.samlIdentities[<provider id>]`, server-only, not writable through `PATCH /me/prefs`; no migration). Later the same address with another NameID, or that NameID with another address, is refused (`saml_identity_mismatch`). A transient NameID (changes at every sign-in) is refused (`saml_no_name_id`): configure a persistent or e-mail NameID |
| E-mail | From the e-mail attribute (default: Entra ID's `…/claims/emailaddress`) or the NameID when the attribute is empty. Exactly one value: a multi-valued e-mail attribute is refused. **Allowed E-mail Domains are required**: SAML has no "e-mail verified" flag, so a provider is trusted only for its own domains |
| Two-factor | The administrator's two-factor rules apply after SAML as after a password ([sign-in security](SIGN_IN_SECURITY.md)) |
| Domain rules | `contoso.com → saml:contoso` (or `oidc:entra`); subdomains match, the most specific rule wins. The sign-in page asks `GET /auth/sso/route?email=` while the person types and offers the provider |
| SSO required | Per domain. Such addresses cannot use a password, Google, another provider or accept an invitation with a password: `403 sso_required`. **System administrators keep their password only with two-factor set up** (break-glass, `auth.sso_break_glass`). Turning a rule required ends the domain's existing browser sessions (not administrators') |
| Abuse | Unauthenticated `GET /auth/saml/<id>/start` is limited to 30 per client IP in 10 minutes (`saml_rate_limited`); failed responses count against the IP's sign-in failure limit |
| Audit | `auth.saml_login`, `auth.login_failed` (`provider: "saml:<id>"`, `reason`), `auth.sso_break_glass`, `auth.sso_sessions_ended` (domains, users, sessions), `auth.saml_provider_created/updated/deleted`, `auth.sso_domains` (old and new rules), `user.updated` (admin group grant or removal); listed in the security log |
| Library | [`@node-saml/node-saml`](https://github.com/node-saml/node-saml) 5.x (MIT; depends on `xml-crypto`, `@xmldom/xmldom`, `xpath`, `xml2js`, `xmlbuilder`, `xml-encryption`, all MIT). Configuration in [`auth/saml.ts`](../../apps/server/src/auth/saml.ts) |

---

## Settings of a SAML provider

| Field | Meaning |
|---|---|
| Short Id | `contoso-saml`; part of the ACS and metadata URLs; cannot be changed |
| Display Name | Shown in the provider list, the domain rules and the audit log |
| Provider Metadata XML | Optional: paste the IdP's metadata and press **Fill from Metadata** to fill the three fields below. SiteKeep does not download anything: no outbound connection |
| Provider Entity ID (Issuer) | Entra ID: `https://sts.windows.net/<tenant-id>/`; Okta: `http://www.okta.com/<id>`; Google: `https://accounts.google.com/o/saml2?idpid=<id>` |
| Provider Sign-on URL | The HTTP-Redirect SingleSignOnService. `https://` (http only for localhost) |
| Signing Certificates | PEM or bare base64; up to 5 (old and new during a rollover). Public, not secret. Each is read as an X.509 certificate when saved: an unreadable or **expired** certificate is refused. The provider list and the edit dialog show each certificate's expiry date (amber within 30 days, red when expired) |
| Allowed E-mail Domains | Required (see above) |
| Create Accounts / Company of New Accounts | As for OpenID Connect |
| E-mail / Name / Groups Attribute | Defaults are Entra ID's claim URIs; Okta and Google send the names you map (e.g. `email`, `name`, `groups`) |
| System Administrator Group | A group value that grants system administrator at sign-in. For SAML it is symmetric: a later SAML sign-in through the same provider **without** the group takes back the rights that group gave (`user.updated` with `isAdmin: false`). Rights given or confirmed in Administration → Users are never taken back, nor are the last active administrator's. (OpenID Connect still only grants.) |

After saving, the edit dialog shows what to register at the provider:

- **ACS URL (Reply URL)**: `<public address>/api/v1/auth/saml/<id>/acs`
- **SP Entity ID (Identifier)**: `<public address>/api/v1/auth/saml/<id>/metadata`; the same address
  serves SiteKeep's metadata XML (**SP Metadata** button).

The public address is `CDE_PUBLIC_URL` (or `PUBLIC_URL`), else the address the browser used (the Host header; behind a
proxy, with `CDE_TRUST_PROXY`). **Set `CDE_PUBLIC_URL` before going live with SAML.** Without it the
ACS URL, the entity id and the Recipient/Destination SiteKeep expects all follow the Host header of
each request: people reaching SiteKeep under another name, or a proxy that rewrites Host, make
sign-ins fail. SAML still works without it (decision: warn rather than refuse, so that a test
installation can be set up), and the SAML section of the administration shows a warning while it is
unset.

SiteKeep does not sign its AuthnRequests and does not ask for encrypted assertions: the response comes
over TLS and its assertion must be signed. Leave "require signed requests" and "assertion encryption"
off at the provider. Single logout is not offered: signing out of SiteKeep ends the SiteKeep session.

## Who can sign in (SAML)

| Situation | Result (`/login?authError=…`) |
|---|---|
| Active account, address in the allowed domains | Session or the two-factor step; `auth.saml_login` |
| Invited person | Invitation accepted (`invitation.accepted`, provider `saml:<id>`); `auth.saml_login` with `invitation: true` |
| No account, creation off / disabled account | `saml_account_not_allowed` |
| Address outside the allowed domains | `saml_domain_not_allowed` |
| No e-mail attribute (and an empty NameID), or more than one e-mail value | `saml_no_email` (`reason: no_email`, `email_multi_valued`) |
| No NameID, or a transient one | `saml_no_name_id` (`reason: no_name_id`, `name_id_transient`) |
| The account is paired with another NameID, or this NameID with another account | `saml_identity_mismatch` (`reason: identity_mismatch_name_id`, `identity_mismatch_email`). If the person's address really changed, correct it in Administration → Users |
| Signature, issuer, audience, time, unknown or used InResponseTo, unsolicited response, two assertions | `saml_failed` (`reason: saml_invalid`, `saml_in_response_to`, `saml_status`) |
| DOCTYPE in the response, SHA-1 signature or digest, wrong Recipient / no bearer confirmation / no NotOnOrAfter, wrong Destination | `saml_failed` (`reason: saml_doctype`, `saml_weak_signature`, `saml_recipient`, `saml_destination`) |
| More than 30 starts from one IP in 10 minutes | `saml_rate_limited` |
| Response for another browser, cookie missing or expired | `saml_invalid_state` (`reason: saml_browser_mismatch`) |
| Domain requires another provider | `sso_required` |
| Provider turned off | `saml_disabled` |

Failed SAML responses also count against the client IP's failure limit
([sign-in security](SIGN_IN_SECURITY.md#failed-sign-ins-g-1)).

---

## Single sign-on domain rules

Each rule: **domain**, **provider** (`oidc:<id>` or `saml:<id>`), **SSO required** (on/off).

- The provider must exist and its allowed e-mail domains must cover the domain (an OpenID Connect
  provider without a domain list covers any domain). A rule can be **required** only for a provider
  that is turned on.
- While a required rule uses a provider, saving that provider turned off, or without the rule's
  domain in its allowed e-mail domains, is refused with a message naming the rule: make the rule
  optional (or remove it) first.
- Deleting a provider deletes the rules that pointed at it (`domainRulesRemoved` in the audit row), so
  a required rule cannot lock its people out on a provider that is gone.
- A required rule is enforced only while its provider can be used. The administration prevents the
  other cases, so this happens only when the privacy kill switch blocks an OpenID Connect provider's
  connection: then `GET /auth/sso/route` answers `{ provider: null }` and passwords work again until
  the connection is back (no button that cannot work, nobody locked out).
- **Routing:** on the sign-in page, once the typed address has a domain with a rule, a box offers
  "*\<provider button\>*". `GET /auth/sso/route?email=` answers from the domain only, the same for an
  address with or without an account, so it tells nothing about accounts. The invitation page shows the
  same button (`sso` in `POST /invitations/lookup`).
- **Required:** the password field disappears (with a link "I am a system administrator, sign in with
  my password"). On the server:
  - `POST /auth/login` answers `403 sso_required` (`details.provider`, `details.url`) for any password,
    right or wrong, and for unknown addresses, with no difference between them. A wrong password still
    counts as a failure. **Exception (break-glass):** a system administrator with the right password
    may sign in when the provider is down, but only with two-factor set up and passed: without it the
    answer is `403 sso_break_glass_two_factor` (the password was right, so this tells nothing to someone
    without it). The completed sign-in is audited as **`auth.sso_break_glass`**, not `auth.login`. Keep
    at least one administrator account with two-factor on for this;
  - `POST /invitations/accept` (password) answers `403 sso_required`; the invitation is accepted by
    signing in with the provider;
  - Google sign-in for such an address → `/login?authError=sso_required`;
  - an OpenID Connect or SAML sign-in through a *different* provider → `sso_required`;
  - a two-factor step started before the rule became required (password, Google, another provider) is
    refused at the code (`sso_required`).
- **Turning a rule required** (a new required rule, or optional → required) ends the existing browser
  sessions of the people it now covers, except system administrators (so the administrator making the
  change stays signed in): `auth.sso_sessions_ended` with the domains and the numbers of users and
  sessions. Sessions do not record how they started, so a session that began with SSO ends too; those
  people sign in again with the provider.
- **Decision: API access tokens, OAuth tokens (OpenCDE) and MCP keys are not revoked** when a rule
  becomes required, and they keep working: they were issued to a signed-in user for programs, their
  owner can list and revoke them (`GET` / `DELETE /auth/tokens`), and revoking them silently would
  break integrations. An administrator who needs them gone disables the account (that stops every
  token) or asks the person to revoke them.

## Examples

### Microsoft Entra ID (SAML)

1. Entra admin centre → **Enterprise applications → New application → Create your own application**
   → "Integrate any other application you don't find in the gallery".
2. **Single sign-on → SAML**. Basic SAML Configuration: *Identifier (Entity ID)* = SiteKeep's SP Entity
   ID, *Reply URL (ACS)* = SiteKeep's ACS URL.
3. **Attributes & Claims**: keep `emailaddress` (user.mail) and `displayname`; for the admin group
   **Add a group claim** (security groups, group ID).
4. **SAML Certificates → Federation Metadata XML**: download and paste it into SiteKeep, press
   **Fill from Metadata**.
5. Allowed E-mail Domains: the tenant's verified domains. Assign users or groups to the application.

### Okta

Applications → **Create App Integration → SAML 2.0**. *Single sign-on URL* = ACS URL, *Audience URI* =
SP Entity ID, *Name ID format* EmailAddress. Attribute statements `email` → `user.email`, `name` →
`user.displayName`; group attribute statement `groups` (filter as needed). In SiteKeep set the
attributes to `email`, `name`, `groups` and paste the **Identity Provider metadata**.

### Google Workspace

Admin console → **Apps → Web and mobile apps → Add custom SAML app**. Download the IdP metadata, enter
ACS URL and Entity ID, Name ID format EMAIL (Basic information → Primary email). Leave SiteKeep's
e-mail attribute empty (the NameID is used) or map `email`.

---

## Code and tests

- Server: `apps/server/src/auth/saml.ts` (protocol, request cache, metadata),
  `saml-settings.ts`, `saml-routes.ts` (routes, domain rules API), `sso-domains.ts` (rules, routing,
  enforcement), `federated.ts` (accounts, shared with OpenID Connect).
- Shared: `packages/shared/src/platform/sso.ts`.
- Web: `features/admin/pages/AdminSso.tsx`, `features/auth/pages/Login.tsx`,
  `features/auth/pages/AcceptInvitation.tsx`.
- Tests: `apps/server/test/auth/saml.test.ts` with the mock identity provider
  `apps/server/test/helpers/mock-saml.ts` (test-only keys in `test/fixtures/saml`): end-to-end sign-in,
  forged / unsigned / replayed / unsolicited / expired responses, wrong audience, a response planted
  in another browser, account creation and admin group, invitations, two-factor after SAML, metadata,
  the domain rules (routing, required, break-glass, invitations, another provider, provider deletion);
  and the review fixes: Recipient / Destination / bearer confirmation, SHA-1, DOCTYPE, signature
  wrapping (duplicated, moved, copied signature), clock-skew boundaries, provider changes a required
  rule needs, sessions ended when a rule becomes required, NameID pairing, multi-valued e-mail,
  transient NameID, break-glass with two-factor (`auth.sso_break_glass`), admin group removal, the
  `/start` rate limit, certificate parsing and expiry. `apps/server/test/auth/oidc.test.ts` covers the
  same rule checks for an OpenID Connect provider and the kill-switch case.
- End to end: `e2e/sso-domain-route.spec.ts` (sign-in page box for a required domain).

## Limits

- Request ids are kept in the server process's memory, like the sign-in failure counts: enough for
  one on-prem server. With several server processes behind a load balancer, use sticky sessions for
  `/api/v1/auth/saml/*`.
- No IdP-initiated sign-in, no single logout, no signed AuthnRequests, no encrypted assertions.
