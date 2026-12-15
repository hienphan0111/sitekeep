/**
 * "+ Yeni": from the sentence the user typed to a record type, a title and a company.
 *
 * Phase 1 (now): keyword rules in packages/shared/src/intent.ts, instant and offline.
 * Phase 2 hook: replace the body of `draftFromSentence` with a call to the project's AI draft
 * endpoint (e.g. POST /projects/:pid/ai/new-record {text}) that returns the same NewRecordGuess
 * plus field values; fall back to the keyword guess when the AI is off or slow. The dialog only
 * calls this function, so it does not change.
 */
import { guessNewRecord, renderWorkNumber, workTokenValues, type IntentCompany, type NewRecordGuess, type WorkFieldDef, type WorkFieldValues } from "@sitekeep/shared";

export interface DraftContext {
  projectId: string;
  companies: IntentCompany[];
}

/** Instant keyword guess (used while typing). */
export function quickGuess(text: string, ctx: DraftContext): NewRecordGuess {
  return guessNewRecord(text, ctx.companies);
}

/** Guess used when the user presses "Devam" / Enter. Phase 2: AI draft here. */
export async function draftFromSentence(text: string, ctx: DraftContext): Promise<NewRecordGuess> {
  return quickGuess(text, ctx);
}

/**
 * A type's numbering pattern as an example for a choice card, filled like a real number:
 * "{Proje}-{Gönderen}-{YYYY}-{0000}" → "PKF-ABC-2026-0001". Sender and recipient get sample codes,
 * a list field its first option's code; a token without a value shows as "X" (as in a real number),
 * so no raw token names (in the creator's language) appear.
 */
export function numberExample(
  type: { key: string; numberingPattern: string; fields?: readonly WorkFieldDef[] },
  projectCode: string,
  now = new Date(),
): string {
  const sample: WorkFieldValues = {};
  for (const f of type.fields ?? []) if (f.type === "list" && f.options?.length) sample[f.key] = f.options[0]!;
  const values = workTokenValues(type.fields ?? [], sample);
  const filled = renderWorkNumber(
    type.numberingPattern,
    { projectCode: projectCode || "PRJ", typeKey: type.key, fromCode: "ABC", toCode: "XYZ", date: now, values, subject: null },
    1,
  );
  return filled.replace(/\{[^{}]+\}/g, "X");
}
