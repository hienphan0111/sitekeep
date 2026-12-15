/**
 * The single sign-on domain box on the sign-in page (docs/features/SSO.md). No identity provider is
 * contacted: the spec only needs a SAML provider's settings (a test certificate) and a domain rule.
 * A required domain shows the organisation's button instead of the password; a password sent anyway
 * is refused with `sso_required`; an optional rule offers the button and keeps the password. The
 * interface is Turkish.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { E2E_BASE_URL, signedOutState } from "../support/signed-out";

test.use({ storageState: signedOutState(E2E_BASE_URL) });

const ADMIN_STATE = path.resolve(__dirname, "../.auth/admin.json");
const CERT = readFileSync(path.resolve(__dirname, "../../apps/server/test/fixtures/saml/idp-cert.pem"), "utf8");
const PASSWORD = "Mavi-Kule-Yapi-71";
const BUTTON = "Kurum hesabıyla giriş";
const suffix = randomUUID().slice(0, 6);
const ID = `e2e-saml-${suffix}`;
const DOMAIN = `sso-${suffix}.test`;
const email = `kisi@${DOMAIN}`;

let admin: APIRequestContext;

async function setRule(required: boolean) {
  const current = (await (await admin.get("/api/v1/admin/sso-domains")).json()) as { domain: string; provider: string; required: boolean }[];
  const next = [...current.filter((r) => r.domain !== DOMAIN), { domain: DOMAIN, provider: `saml:${ID}`, required }];
  const res = await admin.put("/api/v1/admin/sso-domains", { data: next });
  if (!res.ok()) throw new Error(`domain rule failed (${res.status()}): ${await res.text()}`);
}

test.beforeAll(async ({ playwright }) => {
  admin = await playwright.request.newContext({ baseURL: E2E_BASE_URL, storageState: ADMIN_STATE });
  const user = await admin.post("/api/v1/users", { data: { email, name: "SSO Kişisi", password: PASSWORD } });
  if (!user.ok()) throw new Error(`user creation failed (${user.status()}): ${await user.text()}`);
  const provider = await admin.post("/api/v1/admin/saml-providers", {
    data: {
      id: ID,
      name: "E2E SAML",
      idpEntityId: "https://idp.example.test/saml",
      idpSsoUrl: "https://idp.example.test/saml/sso",
      idpCertificates: [CERT],
      buttonLabel: BUTTON,
      allowedDomains: [DOMAIN],
    },
  });
  if (!provider.ok()) throw new Error(`provider creation failed (${provider.status()}): ${await provider.text()}`);
});

test.afterAll(async () => {
  // Deleting the provider removes its domain rule too.
  await admin.delete(`/api/v1/admin/saml-providers/${ID}`);
  await admin.dispose();
});

test("a required domain shows the organisation's button instead of the password, and a password is refused", async ({ page, allowApiFailure }) => {
  allowApiFailure(401, "/api/v1/auth/me");
  allowApiFailure(403, "/api/v1/auth/login");
  await setRule(true);

  await page.goto("/login");
  await expect(page.locator("#password")).toBeVisible();
  await page.locator("#email").fill(email);
  const box = page.getByTestId("login-sso");
  await expect(box).toContainText("tek oturum açmayı zorunlu tutuyor");
  const button = box.getByRole("link", { name: BUTTON });
  await expect(button).toHaveAttribute("href", `/api/v1/auth/saml/${ID}/start`);
  await expect(page.locator("#password")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Giriş yap" })).toHaveCount(0);

  // Another domain: back to the password.
  await page.locator("#email").fill("baska@example.test");
  await expect(box).toHaveCount(0);
  await expect(page.locator("#password")).toBeVisible();

  // The administrators' link shows the password field; for this person the server still refuses it.
  await page.locator("#email").fill(email);
  await box.getByRole("button", { name: "Sistem yöneticisiyim, şifreyle gireceğim" }).click();
  await page.locator("#password").fill(PASSWORD);
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/auth/login");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  const res = await answer;
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toBe("sso_required");
  await expect(page.getByRole("alert")).toContainText("tek oturum açmayı (SSO) zorunlu tutuyor");
  await expect(page).toHaveURL(/\/login$/);

  // The API answers the same without the page.
  const direct = await page.request.post("/api/v1/auth/login", { data: { email, password: PASSWORD } });
  expect(direct.status()).toBe(403);
});

test("an optional rule offers the button and keeps the password", async ({ page, allowApiFailure }) => {
  allowApiFailure(401, "/api/v1/auth/me");
  await setRule(false);
  await page.goto("/login");
  await page.locator("#email").fill(email);
  const box = page.getByTestId("login-sso");
  await expect(box).toContainText("kurumunuzun girişi kullanılıyor");
  await expect(box.getByRole("link", { name: BUTTON })).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page).not.toHaveURL(/\/login/);
});
