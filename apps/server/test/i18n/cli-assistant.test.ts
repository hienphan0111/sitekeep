import { describe, expect, it } from "vitest";
import { buildPrompt, parseAnswer, subscription, childEnv, cliArgs } from "../../src/modules/documents/cli.js";

const evidence = [{ref: 2, snippet: "Cao độ +3.60"}];

describe("subscription CLIs", () => {
  it("requires positive subscription auth, rejecting API keys and malformed responses", () => {
    expect(subscription("codex", "Logged in using ChatGPT\n")).toBe(true);
    expect(subscription("codex", "Logged in using an API key")).toBe(false);
    expect(subscription("claude", JSON.stringify({loggedIn:true,authMethod:"claude.ai",apiProvider:"firstParty",subscriptionType:"max"}))).toBe(true);
    expect(subscription("claude", '{"loggedIn":true,"authMethod":"apiKey"}')).toBe(false);
    expect(subscription("claude", "unrecognized")).toBe(false);
  });

  it("keeps prompts off the command line and secrets out of the environment", () => {
    const env = childEnv({PATH:"system", ANTHROPIC_API_KEY:"private", OPENAI_API_KEY:"private", ADMIN_PASSWORD:"private", CODEX_API_KEY:"private"});
    expect(JSON.stringify(env)).not.toContain("private");
    const prompt = buildPrompt("dầm & $(who)", evidence);
    expect(prompt).toContain("dầm & $(who)");
    expect(cliArgs("codex")).toContain("read-only");
    expect(cliArgs("claude")).toContain("--strict-mcp-config");
    expect(cliArgs("claude")).not.toContain(prompt);
    expect(cliArgs("codex")).not.toContain(prompt);
  });

  it("accepts only references to shared excerpts and never renders generated assertions", () => {
    expect(parseAnswer('{"ref":2,"extra":"unverified"}',evidence)).toBe("Cao độ +3.60 [2]");
    expect(parseAnswer('{"ref":1}',evidence)).toBeUndefined();
    expect(parseAnswer('{"ref":0}',evidence)).toBeNull();
    expect(parseAnswer("not JSON",evidence)).toBeUndefined();
  });
});
