import { bimExtensions, type BimReference, type BimRule, type CdeState } from "@sitekeep/shared";
import { HttpError } from "../core/platform/http.js";
import type { Db } from "../db/index.js";
import { msg, type Msg } from "../i18n/index.js";
import { loadApprovedBimRules } from "./bim-documents.js";

export type BimPolicy = Readonly<Awaited<ReturnType<typeof loadApprovedBimRules>>>;
type FileStage = "upload" | "review" | Exclude<CdeState, "wip">;
interface BimFile {
  name: string;
  documentCode?: string | null;
  revisionCode?: string | null;
  suitabilityCode?: string | null;
  /** Omitted only on name preflight. The write paths supply the actual stored bytes. */
  size?: number;
  viaReview?: boolean;
}

/** Read the current approved set on each operation, including inside existing write transactions. */
export async function loadBimPolicy(db: Db, projectId: string): Promise<BimPolicy> {
  return loadApprovedBimRules(db, projectId);
}

/** Cite the immutable version and clause, never the free text of a restricted document. */
function violation(doc: BimPolicy[number], rule: BimRule): HttpError {
  const { kind, version, projectId } = doc;
  const section = 1 + doc.sections.findIndex(s => s.id === rule.sectionId);
  const bim: BimReference = { kind, version, projectId, sectionId: rule.sectionId };
  const reason: Msg = msg(`coordination:bimRule.${rule.key}`, { value: rule.value });
  return new HttpError(400, "bim_policy", msg("coordination:bimRule.reference", { kind, version, section, reason }), { bim });
}

export function violatesBimFile(rule: BimRule, file: BimFile): boolean {
  switch (rule.key) {
    case "documentCode": return !file.documentCode?.trim();
    case "revision": return !file.revisionCode?.trim();
    case "suitability": return !file.suitabilityCode?.trim();
    case "allowedExtensions": {
      const pos = file.name.lastIndexOf(".");
      return pos <= 0 || !bimExtensions(rule.value).includes(file.name.slice(pos + 1).toLowerCase());
    }
    case "maxSizeMb": return file.size !== undefined && file.size > Number(rule.value) * 1024 * 1024;
    case "reviewOnly": return !file.viaReview;
    default: return false; // IFC quality, workflow and register checks have their own inputs.
  }
}

function* fileViolations(policy: BimPolicy, stage: FileStage, file: BimFile) {
  for (const doc of policy) for (const rule of doc.rules) {
    if (rule.stage === stage && violatesBimFile(rule, file)) yield violation(doc, rule);
  }
}

export function assertBimFile(policy: BimPolicy, stage: FileStage, file: BimFile): void {
  for (const error of fileViolations(policy, stage, file)) throw error;
}

export function bimFileProblems(policy: BimPolicy, stage: FileStage, file: BimFile, lang: string): string[] {
  return Array.from(fileViolations(policy, stage, file), e => e.messageIn(lang));
}

export function assertBimCondition(policy: BimPolicy, key: "independentApproval" | "noOpenReviews" | "linkedTasks" | "pricedLines", ok: boolean): void {
  if (ok) return;
  for (const doc of policy) for (const rule of doc.rules) if (rule.key === key) throw violation(doc, rule);
}

function strictestScore(policy: BimPolicy) {
  let found: { doc: BimPolicy[number]; rule: BimRule } | undefined;
  for (const doc of policy) for (const rule of doc.rules) {
    if (rule.key === "ifcScore" && (!found || Number(rule.value) > Number(found.rule.value))) found = { doc, rule };
  }
  return found;
}

export function bimMinimum(policy: BimPolicy, configured: number): number {
  return Math.max(configured, Number(strictestScore(policy)?.rule.value ?? 0));
}

export function bimScoreProblem(policy: BimPolicy, score: number, lang: string): string | null {
  const limit = strictestScore(policy);
  return limit && score < Number(limit.rule.value) ? violation(limit.doc, limit.rule).messageIn(lang) : null;
}
