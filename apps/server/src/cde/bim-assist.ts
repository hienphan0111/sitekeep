import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { BIM_AI_MAX_CHARS, bimSuggestionPrompt, parseBimSuggestions, type BimAiResponse } from "@sitekeep/shared";
import { resolveProvider, resolveProviderSetup } from "../ai/provider.js";
import { externalAllowed, getAiMode, getProjectAiPolicy } from "../ai/settings.js";
import type { AppDeps } from "../app/deps.js";
import { audit } from "../core/platform/audit.js";
import { badRequest, forbidden, HttpError } from "../core/platform/http.js";
import type { ProjectAccess } from "../core/security/access.js";
import { msg } from "../i18n/index.js";
import { personalCli } from "../modules/documents/cli-access.js";
import { cliProviders } from "../modules/documents/cli.js";
import { outboundCall } from "../privacy/outbound.js";
import { projectPeople } from "../privacy/people.js";
import { Redactor } from "../privacy/redact.js";
import { connectionDisabled, loadPrivacyState } from "../privacy/settings.js";
import { runBimCli } from "./bim-cli.js";

const key = randomBytes(32);
const requestSchema = z.strictObject({
  provider: z.enum(["project","codex","claude"]),
  sections: z.array(z.strictObject({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    title: z.string().max(160).regex(/^[^\0]*$/),
    body: z.string().min(1).max(20000).regex(/^[^\0]+$/),
  })).min(1).max(40),
  confirmation: z.string().max(100).optional(),
}).refine(({sections}) => new Set(sections.map(s=>s.id)).size === sections.length &&
  sections.reduce((n,s) => n+s.title.length+s.body.length,0) <= BIM_AI_MAX_CHARS);

const active = new Set<string>();

/** No uploaded file, filename, user-provided instruction or arbitrary executable is passed to a model. */
export async function analyzeBim(deps: AppDeps, access: ProjectAccess, req: FastifyRequest): Promise<BimAiResponse> {
  const { db, secretKey } = deps;
  const { provider, sections: input, confirmation } = requestSchema.parse(req.body);
  const projectId = access.project.id, userId = access.user.id;
  const denied = () => forbidden(msg("cde:bim.aiDisabled"));
  if (access.user.token?.kind !== "session" || !secretKey) throw denied();
  const privacy = await loadPrivacyState(db);
  const mode = await getAiMode(db), policy = await getProjectAiPolicy(db,projectId);
  if (mode === "off" || !policy.enabled) throw denied();
  const cli = provider === "project" ? null : cliProviders[provider];
  if (cli && (!externalAllowed(mode,policy) || connectionDisabled("ai:"+cli.id))) throw denied();
  const desktop = !!cli && !await personalCli(db,req,access);
  const setup = cli ? null : await resolveProviderSetup(db,secretKey,projectId);
  const model = cli ? null : await resolveProvider(db,secretKey,projectId);
  if (model && connectionDisabled("ai:"+model.id)) throw denied();
  const engine = cli?.name ?? model!.name+" · "+model!.model;
  const external = model?.external ?? true;
  if (external && !externalAllowed(mode,policy)) throw denied();
  const mask = new Redactor(privacy.settings.redactNames ? await projectPeople(db,projectId) : []);
  const sections = input.map(s=>({id:s.id, title:mask.redact(s.title), body:mask.redact(s.body)}));
  // Bind confirmation to the exact destination, content, actor and redactions. Recheck policy before every send.
  const sign = (time:number) => time+"."+createHmac("sha256",key).update(JSON.stringify([
    time, projectId, userId, access.user.token?.id, provider, engine, external, desktop,
    setup?.cfg.id, setup?.cfg.baseUrl, input, sections,
  ])).digest("hex");
  const now = Date.now(), time = Number(confirmation?.split(".")[0]);
  if (!time || time>now || now-time>600000 || sign(time)!==confirmation) {
    return {state:"preview", engine, external, desktop, sections, confirmation:sign(now)};
  }
  if (desktop && provider !== "project") {
    await audit(db,{projectId,userId,action:"bim.cli_export",targetType:"project",targetId:projectId,
      details:{provider,sections:sections.length}});
    return {state:"job",job:{type:"nni-bep/1",provider,sections,id:randomUUID(),expiresAt:now+1800000}};
  }
  if (active.has(userId) || active.size>=4) throw new HttpError(429,"busy",msg("cde:bim.busy"));
  active.add(userId);
  try {
    const raw = provider === "project" ?
      (await model!.chat([{role:"user",content:bimSuggestionPrompt(sections)}],
        { json:true, maxTokens:4096, timeoutMs:90000 })).text :
      await outboundCall("yapay_zeka:nni-"+provider, cli!.url, {
        connection: `ai:${cli!.id}`, external:true, projectId, userId,
        details:{provider,sections:sections.length,redactions:mask.counts},
      },()=>runBimCli(provider,sections));
    const suggestions = parseBimSuggestions(raw,sections)
      .map(s=>({...s,quote:mask.restore(s.quote)}))
      .filter(s=>input.some(c=>c.id===s.sectionId && c.body.includes(s.quote)));
    return {state:"result",suggestions};
  } catch (err) {
    if (err instanceof HttpError && err.status===403) throw err;
    throw badRequest(msg("cde:bim.aiFailed"));
  } finally { active.delete(userId); }
}
