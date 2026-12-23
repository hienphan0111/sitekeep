import type { BimAiRequest, BimAiResponse, BimComplianceDto, BimDocumentDto, BimDraftInput, BimImport, BimRegisterDto } from "@sitekeep/shared";
import { get, post, put } from "../../shared/api/client";
import type { Decision } from "./documents";

const path = (projectId: string) => "/projects/" + projectId + "/bep";
export const bepApi = {
  load: (projectId: string) => get<BimRegisterDto>(path(projectId)),
  compliance: (projectId: string) => get<BimComplianceDto>(path(projectId) + "/compliance"),
  allowExternal: (projectId: string, allowExternal: boolean) =>
    put<void>(path(projectId) + "/ai-settings", { allowExternal }),
  extract: (projectId: string, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return post<BimImport>(path(projectId) + "/import", body);
  },
  suggest: (projectId: string, request: BimAiRequest) =>
    post<BimAiResponse>(path(projectId) + "/suggest", request),
  save: (projectId: string, input: BimDraftInput) => post<BimDocumentDto>(path(projectId), input),
  decide: (projectId: string, doc: BimDocumentDto, action: Decision, comment: string) =>
    post<BimDocumentDto>(path(projectId) + "/" + doc.id + "/" + action, { revision: doc.revision, comment: comment.trim() }),
};
