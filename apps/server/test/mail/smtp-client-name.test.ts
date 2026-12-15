import { describe, expect, it } from "vitest";
import { smtpClientName } from "../../src/works/letter.js";

// Google's relay refuses a bare container id in EHLO ("421 4.7.0 Try again later"): SiteKeep greets with a dotted name.
describe("SMTP greeting name", () => {
  const from = '"SiteKeep" <noreply@sitekeep.org>';

  it("prefers CDE_SMTP_HELO, then the public URL's host", () => {
    expect(smtpClientName(from, { CDE_SMTP_HELO: "mail.firma.local" }, "edc269f50290")).toBe("mail.firma.local");
    expect(smtpClientName(from, { CDE_PUBLIC_URL: "https://app.sitekeep.org/" }, "edc269f50290")).toBe("app.sitekeep.org");
  });

  it("uses a dotted host name, else the sender's domain instead of a container id", () => {
    expect(smtpClientName(from, {}, "cde.firma.local")).toBe("cde.firma.local");
    expect(smtpClientName(from, {}, "edc269f50290")).toBe("sitekeep.org");
    expect(smtpClientName("noreply@sitekeep.org", {}, "edc269f50290")).toBe("sitekeep.org");
  });

  it("leaves nodemailer's default when nothing usable is known", () => {
    expect(smtpClientName("", { CDE_PUBLIC_URL: "not a url" }, "localhost")).toBeUndefined();
  });
});
