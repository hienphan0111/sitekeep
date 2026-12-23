import { BIM_KINDS, type BimReference } from "@sitekeep/shared";

export const BIM_CLAUSE_EVENT = "nni:bim-clause";

/** Only validated local links to the same project, never arbitrary server-provided URLs. */
export function clauseLink(projectId: string, ref: unknown): string | null {
  const value = ref as BimReference | null;
  if (!value || value.projectId !== projectId || !/^[\w-]+$/.test(projectId) || !BIM_KINDS.includes(value.kind) ||
      !Number.isSafeInteger(value.version) || value.version < 1 ||
      typeof value.sectionId !== "string" || !/^[\w-]{1,64}$/.test(value.sectionId)) return null;
  const q = new URLSearchParams({ kind: value.kind, version: String(value.version), section: value.sectionId });
  return "/projects/" + projectId + "/bep?" + q;
}

export function announceClause(url: string, body: unknown) {
  const ref = (body as { details?: { bim?: BimReference } } | null)?.details?.bim;
  const project = /^\/projects\/([\w-]+)\//.exec(url)?.[1];
  if (typeof window !== "undefined" && project && ref && clauseLink(project, ref)) {
    const { projectId, kind, version, sectionId } = ref;
    window.dispatchEvent(new CustomEvent(BIM_CLAUSE_EVENT, { detail: { projectId, kind, version, sectionId } }));
  }
}
