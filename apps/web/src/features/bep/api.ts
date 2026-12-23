import type { BimDocumentDto, BimDraftInput, BimRegisterDto } from "@sitekeep/shared";
import { get, post } from "../../shared/api/client";
import type { Decision } from "./documents";

const path = (projectId: string) => "/projects/" + projectId + "/bep";
export const bepApi = {
  load: (projectId: string) => get<BimRegisterDto>(path(projectId)),
  save: (projectId: string, input: BimDraftInput) => post<BimDocumentDto>(path(projectId), input),
  decide: (projectId: string, doc: BimDocumentDto, action: Decision, comment: string) =>
    post<BimDocumentDto>(path(projectId) + "/" + doc.id + "/" + action, { revision: doc.revision, comment: comment.trim() }),
};
