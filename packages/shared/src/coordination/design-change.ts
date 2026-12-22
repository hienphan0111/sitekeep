import type { IfcDiscipline } from "./coordination.js";

export interface DesignPerson {
  id: string;
  name: string;
  company: string | null;
}
export interface DesignDrawing {
  fileId: string;
  versionId: string;
  fileName: string;
  version: number;
  folderPath: string;
  folderId: string;
}
export interface DesignChangeOptions {
  admin: boolean;
  userId: string;
  revision: number;
  members: DesignPerson[];
  approvers: DesignPerson[];
  drawings: DesignDrawing[];
}
export interface DesignChangeInput {
  from: string;
  to: string;
  revision: number;
  title: string;
  justification: string;
  disciplines: IfcDiscipline[];
  drawingVersionIds: string[];
  ownerId: string;
  dueDate: string;
  costVnd: number | null;
  days: number | null;
  impact: string;
  guids: string[];
}
export interface DesignTarget {
  guid: string;
  kind: "added" | "removed" | "changed";
  name: string | null;
  ifcClass: string;
  storey: string | null;
  discipline: IfcDiscipline;
  geometry: boolean;
  placement: boolean;
  properties: boolean;
}
export interface DesignProposal extends Omit<DesignChangeInput,"guids"|"revision"|"drawingVersionIds"|"ownerId"> {
  policyRevision: number;
  creator: DesignPerson;
  owner: DesignPerson;
  approvers: DesignPerson[];
  targets: DesignTarget[];
  drawings: DesignDrawing[];
  fileName: string;
  fromVersion: number;
  toVersion: number;
}
export type DesignStatus = "review" | "approved" | "rejected" | "closed" | "withdrawn";
export type DesignAction = "approve" | "reject" | "withdraw" | "verify" | "close";
export interface DesignVerification {
  versionId: string;
  version: number;
  results: {
    guid: string;
    result: "matched" | "different" | "uncertain";
    reason: "retained" | "removed" | "modified" | "returned" | "missing" | "ambiguous" | "incomplete";
  }[];
}
export interface DesignEvent {
  at: string;
  actor: DesignPerson;
  action: DesignAction | "submitted";
  note: string;
  step: number;
  verification: DesignVerification | null;
}
export interface DesignChangeSummary extends Omit<DesignProposal,"targets"|"drawings"|"justification"|"impact"> {
  id: string;
  number: number;
  fileId: string;
  revision: number;
  step: number;
  status: DesignStatus;
  createdAt: string;
  targetCount: number;
  drawingCount: number;
  currentVersion: number;
  verifiedVersion: number | null;
  matched: boolean;
}
export interface DesignChangeDetail extends DesignChangeSummary, DesignProposal {
  events: DesignEvent[];
  verification: DesignVerification | null;
  latestId: string | null;
  actions: DesignAction[];
}
