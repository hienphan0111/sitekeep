import type { BimKind, BimRule } from "./bim.js";

/** Each row measures the current population for one approved clause.
 * "event" is enforced at transition time only. Missing evidence is never counted as a pass.
 */
export interface BimComplianceRow extends BimRule {
  kind: BimKind;
  version: number;
  sectionNumber: number;
  status: "pass" | "fail" | "empty" | "unknown" | "event";
  passed: number;
  failed: number;
  unknown: number;
  /** Up to five failures, or missing evidence when there are no failures. */
  samples: string[];
}

export interface BimComplianceDto {
  projectId: string;
  checkedAt: string;
  rows: BimComplianceRow[];
}
