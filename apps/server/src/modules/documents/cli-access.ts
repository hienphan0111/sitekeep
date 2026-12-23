import { createHmac, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import type { SearchHitDto } from "@sitekeep/shared";
import { getSetting } from "../../ai/settings.js";
import { FolderTree, type ProjectAccess } from "../../core/security/access.js";
import type { Db } from "../../db/index.js";
import { projectAiSettings } from "../../db/schema.js";
import { outboundCall } from "../../privacy/outbound.js";
import { projectPeople } from "../../privacy/people.js";
import { Redactor } from "../../privacy/redact.js";
import { connectionDisabled, loadPrivacyState, privacyState } from "../../privacy/settings.js";
import type { Context } from "./synthesis.js";
import { cliAnswer, cliStatus, cliProviders, type Cli } from "./cli.js";

const previewKey = randomBytes(32);
const connection = (provider: Cli) => "ai:" + cliProviders[provider].id;

// The launch option is a per-process opt-in on a personal workstation. A stored
// system or project restriction always wins. Do not lend CLI credentials to API clients.
export async function personalCli(db: Db, req: FastifyRequest, access: ProjectAccess) {
  const email = process.env.NNI_CLI_EMAIL?.trim().toLowerCase();
  const { host, origin, forwarded } = req.headers;
  if (!email || process.env.HOST !== "127.0.0.1" || !access.isProjectAdmin ||
    access.user.token?.kind !== "session" || access.user.email.toLowerCase() !== email ||
    !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.raw.socket.remoteAddress ?? "") ||
    forwarded || req.headers["x-forwarded-for"] || req.headers["x-forwarded-host"] ||
    !host || !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host) ||
    (origin && origin !== "http://" + host)) return false;
  const state = await loadPrivacyState(db);
  if (state.killSwitch.on || await getSetting(db, "ai.mode", "allow_external") !== "allow_external") return false;
  const [policy] = await db.select().from(projectAiSettings).where(eq(projectAiSettings.projectId, access.project.id));
  return !policy || (policy.enabled && policy.allowExternal);
}

export async function providerStatus(provider: Cli, allowed: boolean) {
  return allowed && !connectionDisabled(connection(provider)) ? cliStatus(provider) : "blocked";
}

export async function consultCli(db: Db, req: FastifyRequest, access: ProjectAccess, provider: Cli,
  question: string, hits: (Pick<SearchHitDto, "id" | "currentVersion" | "folderId" | "snippet"> & { securityClass?: string | null })[], confirmation?: string, options?: Context, requireAll=false) {
  if (!await personalCli(db, req, access) || connectionDisabled(connection(provider))) return { state: "blocked" };
  const projectId = access.project.id;
  const tree = await FolderTree.load(db, projectId);
  const mask = new Redactor(privacyState().settings.redactNames ? await projectPeople(db, projectId) : []);
  const prompt = mask.redact(question);
  const context = options && { task: options.task, previous: options.previous.map(q=>mask.redact(q)) };
  const evidence = hits.flatMap((hit, i) => {
    const { folderId, snippet } = hit;
    if (!snippet?.trim() || !tree.byId.has(folderId) ||
      tree.fileClass({ folderId, securityClass: hit.securityClass ?? null }).restrictOutbound) return [];
    return [{ ref: i + 1, snippet: mask.redact(snippet) }];
  });
  if (!evidence.length || (requireAll && evidence.length!==hits.length)) return { state: "noEvidence" };
  // Recompute against current access, contents and redactions on every request.
  const sign = (time: number) => time + "." + createHmac("sha256", previewKey)
    .update(JSON.stringify([time, projectId, access.user.token?.id, provider, question, prompt, evidence, context, hits.map(h=>[h.id,h.currentVersion])])).digest("hex");
  const time = Number(confirmation?.split(".")[0]);
  const now = Date.now();
  if (!time || time > now || now - time > 600000 || confirmation !== sign(time)) {
    return { state: "preview", confirmation: sign(now), preview: { question: prompt, evidence, previous:context?.previous } };
  }
  try {
    const answer = await outboundCall("yapay_zeka:nni-" + provider, cliProviders[provider].url, {
      connection: `ai:${cliProviders[provider].id}`, external: true, projectId, userId: access.user.id,
      details: { provider, excerpts: evidence.length, redactions: mask.counts },
    }, () => context ? cliAnswer(provider,prompt,evidence,context) : cliAnswer(provider, prompt, evidence));
    return { state: answer ? "answered" : "noMatch", answer };
  } catch {
    return { state: "failed" };
  }
}
