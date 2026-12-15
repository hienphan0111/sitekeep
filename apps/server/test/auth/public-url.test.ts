/** The public root address: CDE_PUBLIC_URL, else PUBLIC_URL (the hosted server's name), else none (request host). */
import { describe, expect, it } from "vitest";
import { resolveOAuthOptions } from "../../src/oauth/config.js";

describe("public address", () => {
  it("prefers CDE_PUBLIC_URL, falls back to PUBLIC_URL, else none", () => {
    expect(resolveOAuthOptions({}, { CDE_PUBLIC_URL: "https://a.example/", PUBLIC_URL: "https://b.example" }).publicUrl).toBe("https://a.example");
    expect(resolveOAuthOptions({}, { PUBLIC_URL: "https://b.example/" }).publicUrl).toBe("https://b.example");
    expect(resolveOAuthOptions({}, {}).publicUrl).toBeNull();
    expect(resolveOAuthOptions({}, { PUBLIC_URL: "not a url" }).publicUrl).toBeNull();
  });
});
