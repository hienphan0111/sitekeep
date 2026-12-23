import {
  BIM_RULE_KEYS, BIM_RULE_STAGES, bimTemplate, validateBimPolicy, validateBimRules,
  type BimDocumentDto, type BimDraftInput, type BimKind, type BimRule, type BimRuleKey, type BimStage,
} from "@sitekeep/shared";

export type Decision = "submit" | "approve" | "reject";

export function registerFor(documents: BimDocumentDto[], kind: BimKind, version: string | null) {
  const versions = documents.filter(doc => doc.kind === kind).sort((a, b) => b.version - a.version);
  const active = versions.find(doc => doc.status === "approved");
  const open = versions.find(doc => doc.status === "review" || doc.status === "draft");
  const selected = version === null ? active ?? open ?? versions[0] : versions.find(d => String(d.version) === version);
  return { versions, active, open, selected };
}

export function draftOf(source: BimDraftInput, next: boolean): BimDraftInput {
  return {
    id: next ? null : source.id, revision: next ? 0 : source.revision,
    kind: source.kind, title: source.title,
    sections: source.sections.map(s => ({ ...s })), rules: source.rules.map(r => ({ ...r })),
  };
}

export function reorderSection(draft: BimDraftInput, index: number, step: -1 | 1): BimDraftInput {
  const sections = [...draft.sections];
  if (!sections[index] || !sections[index + step]) return draft;
  [sections[index + step], sections[index]] = [sections[index], sections[index + step]];
  return { ...draft, sections };
}

export function removeSection(draft: BimDraftInput, id: string): BimDraftInput {
  if (draft.sections.length === 1 || draft.rules.some(rule => rule.sectionId === id)) return draft;
  return { ...draft, sections: draft.sections.filter(section => section.id !== id) };
}

export function hasTemplateText(doc: BimDraftInput): boolean {
  const prompts = new Set(bimTemplate(doc.kind).sections.map(s => s.body));
  return doc.sections.some(s => prompts.has(s.body.trim()));
}

export function issuesOf(doc: BimDraftInput, submit: boolean) {
  if (!doc.title.trim() || doc.title.length > 200) return "invalidTitle";
  if (!doc.sections.length || doc.sections.length > 40 || doc.sections.some(s =>
    !s.title.trim() || s.title.length > 160 || !/^[a-zA-Z0-9_-]{1,64}$/.test(s.id)
    || s.body.length > 20_000 || (submit && !s.body.trim()))) return "invalidSection";
  if (doc.rules.length > 64 || !validateBimRules(doc.sections, doc.rules)) return "invalidRules";
  return null;
}

/** The old active revision of this kind is replaced, not merged with the proposed revision. */
export function conflictsWithActive(doc: BimDraftInput, documents: BimDocumentDto[]) {
  return !validateBimPolicy([...documents.filter(d => d.status === "approved" && d.kind !== doc.kind), doc]);
}

export function reviewAllowed(doc: BimDocumentDto, action: Decision, comment: string): boolean {
  if (comment.length > 1000) return false;
  if (action === "submit") return doc.canEdit && doc.status === "draft" && !issuesOf(doc, true);
  if (doc.status !== "review") return false;
  return action === "reject" ? doc.canReject && !!comment.trim() : doc.canApprove;
}

export function permittedStages(key: BimRuleKey, others: BimRule[]) {
  return BIM_RULE_STAGES[key].filter(stage => !others.some(r => r.stage === stage && r.key === key));
}

/** Prefer the current stage but never suggest a duplicate or a disallowed rule. */
export function nextRule(sectionId: string, others: BimRule[], key?: BimRuleKey, stage?: BimStage): BimRule | undefined {
  const available = key ?? BIM_RULE_KEYS.find(k => permittedStages(k, others).length);
  if (!available) return;
  const stages = permittedStages(available, others);
  if (!stages.length) return;
  return { sectionId, key: available, stage: stage && stages.includes(stage) ? stage : stages[0], value: "" };
}
