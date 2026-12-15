import type {
  FeedbackCategory,
  FeedbackDetailDto,
  FeedbackListDto,
  FeedbackStatus,
  NewFeedbackRequest,
  NewFeedbackResult,
} from "@sitekeep/shared";
import { del, get, patch, post } from "./client";

/** In-app feedback (docs/features/FEEDBACK.md): collected only, the sender sends and is done. */
export const feedbackApi = {
  send: (body: NewFeedbackRequest) => post<NewFeedbackResult>("/feedback", body),
};

/** Yönetim → Geri Bildirim (system administrators). */
export const feedbackAdminApi = {
  list: (query: string) => get<FeedbackListDto>(`/admin/feedback${query}`),
  one: (id: string) => get<FeedbackDetailDto>(`/admin/feedback/${id}`),
  update: (id: string, body: { status?: FeedbackStatus; category?: FeedbackCategory; internalNote?: string | null; githubUrl?: string | null }) =>
    patch<FeedbackDetailDto>(`/admin/feedback/${id}`, body),
  remove: (id: string) => del<{ ok: true }>(`/admin/feedback/${id}`),
  exportUrl: (query: string) => `/api/v1/admin/feedback/export${query}`,
};
