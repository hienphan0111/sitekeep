/**
 * What the About page shows: the version this installation runs, where
 * its source is (AGPL-3.0 §13) and the third-party notices. Public: the login page links to it too.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildLabel, sourceCodeUrl } from "@sitekeep/shared";
import { HttpError } from "../core/platform/http.js";
import { msg } from "../i18n/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NOTICES_FILE = "THIRD_PARTY_NOTICES.md";
/** Where the image keeps THIRD_PARTY_NOTICES.md, LICENSE and LIBREDWG-COPYING (Dockerfile). */
export const LEGAL_DIR = "/usr/share/sitekeep";

/** The version this build was made as (SITEKEEP_VERSION, set by the release build); null for any other build. */
export function appVersion(env: string | undefined = process.env.SITEKEEP_VERSION): string | null {
  const v = env?.trim();
  return v ? v.replace(/^v(?=\d)/, "") : null;
}

/** Commit the image was built from (SITEKEEP_SOURCE_COMMIT, Dockerfile SOURCE_COMMIT), short; null when unknown. */
export function sourceCommit(env: string | undefined = process.env.SITEKEEP_SOURCE_COMMIT): string | null {
  const v = env?.trim();
  return v && /^[0-9a-f]{7,40}$/i.test(v) ? v.slice(0, 7).toLowerCase() : null;
}

/** Day the image was built (SITEKEEP_BUILD_DATE, Dockerfile BUILD_DATE), YYYY-MM-DD; null when unknown. */
export function buildDate(env: string | undefined = process.env.SITEKEEP_BUILD_DATE): string | null {
  const v = env?.trim();
  return v && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10))) ? v.slice(0, 10) : null;
}

/**
 * The build's name everywhere it is shown (@sitekeep/shared buildLabel): "1.0.1" for a release,
 * "1.0.1+9a4c553 (2026-12-09)" for a build of main (deploy/deploy.sh passes the git describe as SITEKEEP_VERSION),
 * null for a build without a version (npm run dev).
 */
export function versionLabel(env: NodeJS.ProcessEnv = process.env): string | null {
  return buildLabel({ version: appVersion(env.SITEKEEP_VERSION), commit: sourceCommit(env.SITEKEEP_SOURCE_COMMIT), date: buildDate(env.SITEKEEP_BUILD_DATE) });
}

/** Build details of GET /api/v1/app-info: `version` as built (kept for older clients) and the label to show. */
export function buildInfo(env: NodeJS.ProcessEnv = process.env): { version: string | null; label: string | null; commit: string | null; buildDate: string | null; sourceUrl: string } {
  return { ...sourceInfo(env.SITEKEEP_VERSION), label: versionLabel(env), commit: sourceCommit(env.SITEKEEP_SOURCE_COMMIT), buildDate: buildDate(env.SITEKEEP_BUILD_DATE) };
}

/** Version and source link of GET /api/v1/app-info. */
export function sourceInfo(env: string | undefined = process.env.SITEKEEP_VERSION): { version: string | null; sourceUrl: string } {
  const version = appVersion(env);
  return { version, sourceUrl: sourceCodeUrl(version) };
}

/**
 * THIRD_PARTY_NOTICES.md: SITEKEEP_NOTICES_FILE, else the repository root above this file (development),
 * else the image's /usr/share/sitekeep.
 */
export function noticesPath(env: string | undefined = process.env.SITEKEEP_NOTICES_FILE): string | null {
  if (env) return existsSync(env) ? env : null;
  for (let dir = HERE; ; dir = path.dirname(dir)) {
    const f = path.join(dir, NOTICES_FILE);
    if (existsSync(f)) return f;
    if (path.dirname(dir) === dir) break;
  }
  const image = path.join(LEGAL_DIR, NOTICES_FILE);
  return existsSync(image) ? image : null;
}

export async function aboutRoutes(api: FastifyInstance): Promise<void> {
  let cached: string | null = null;
  api.get("/legal/notices", { config: { public: true } }, async (_req, reply) => {
    if (cached === null) {
      const file = noticesPath();
      if (!file) throw new HttpError(404, "not_found", msg("errors:routeNotFound"));
      cached = readFileSync(file, "utf8");
    }
    return reply.type("text/markdown; charset=utf-8").header("cache-control", "public, max-age=3600").send(cached);
  });
}
