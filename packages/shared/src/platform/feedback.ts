/**
 * In-app feedback ("Geri bildirim", docs/features/FEEDBACK.md): what a signed-in person sends from the
 * button on the right edge (a problem report or a suggestion) and what system administrators read
 * under Yönetim → Geri Bildirimler. Feedback is collected only: the sender gets no list and no replies.
 * Kinds, categories and statuses are stored as these stable keys; the interface translates them.
 */

/** The two starting choices: "Sorun bildir" and "Öneri / geri bildirim". */
export const FEEDBACK_KINDS = ["problem", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Hata, Öneri, Soru, Kullanım/Tasarım, Diğer. */
export const FEEDBACK_CATEGORIES = ["bug", "idea", "question", "ux", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

/** Yeni, İnceleniyor, Planlandı, Tamamlandı, Kapatıldı / Yapılmayacak. */
export const FEEDBACK_STATUSES = ["new", "reviewing", "planned", "done", "closed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** The category a kind starts with (the person can change it). */
export function defaultFeedbackCategory(kind: FeedbackKind): FeedbackCategory {
  return kind === "problem" ? "bug" : "idea";
}

/** "GB-0042": the number administrators refer to a record by. */
export function feedbackRef(number: number): string {
  return `GB-${String(number).padStart(4, "0")}`;
}

/**
 * Attachments: one image per record for now (a picked or pasted image, or the page screenshot; one
 * replaces the other), at most this size.
 */
export const FEEDBACK_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const FEEDBACK_MAX_ATTACHMENTS = 1;
export const FEEDBACK_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** All attachments of one record together. */
export const FEEDBACK_MAX_TOTAL_BYTES = FEEDBACK_MAX_ATTACHMENTS * FEEDBACK_MAX_ATTACHMENT_BYTES;
export const FEEDBACK_MAX_MESSAGE = 4000;
export const FEEDBACK_MAX_TITLE = 160;
export const FEEDBACK_MAX_NOTE = 8000;

/**
 * Context captured in the browser and shown to the person before sending. Never cookies, tokens or
 * form contents: the page address without its query, the project, the browser and the screen.
 */
export interface FeedbackContext {
  /** Path of the page without query or hash ("/projects/…/issues"). */
  path?: string;
  /** "Chrome 142", "Safari 18". */
  browser?: string;
  /** "macOS", "Windows", "Android", "iOS". */
  os?: string;
  /** Interface language ("tr", "en"). */
  language?: string;
  /** Screen and window size: "1920×1080 · 1280×720". */
  screen?: string;
  /** The app version the browser runs (the server records its own too). */
  appVersion?: string;
}

export interface FeedbackAttachmentDto {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** "Bu sayfanın ekran görüntüsü" rather than a picked or pasted image. */
  screenshot: boolean;
  /** Address of the image (system administrators). */
  url: string;
}

/** One item of the list under Yönetim → Geri Bildirim. */
export interface FeedbackListItemDto {
  id: string;
  ref: string;
  kind: FeedbackKind;
  category: FeedbackCategory;
  title: string | null;
  message: string;
  status: FeedbackStatus;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  companyName: string | null;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  attachments: number;
  /** An internal note of the team is written. */
  hasNote: boolean;
  githubUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One record with its images and context (system administrators). */
export interface FeedbackDetailDto extends FeedbackListItemDto {
  /** Page pattern ("projects/:id/issues"). */
  page: string;
  context: FeedbackContext & { serverVersion?: string | null };
  /** Older messages: "Chrome 142 · 1280×720". */
  client: string | null;
  attachmentList: FeedbackAttachmentDto[];
  /** The team's internal note (never shown to the sender). */
  internalNote: string | null;
}

export interface FeedbackListDto {
  items: FeedbackListItemDto[];
  /** Filter choices: projects and companies that appear in the feedback. */
  projects: { id: string; code: string; name: string }[];
  companies: { id: string; name: string }[];
  counts: Record<FeedbackStatus, number>;
  truncated: boolean;
}

/** One attachment of a new message: a data URL (png, jpeg, webp). */
export interface NewFeedbackAttachment {
  name: string;
  dataUrl: string;
  screenshot?: boolean;
}

export interface NewFeedbackRequest {
  kind: FeedbackKind;
  category: FeedbackCategory;
  title?: string | null;
  message: string;
  /** Page pattern ("projects/:id/issues"). */
  page: string;
  projectId?: string | null;
  context: FeedbackContext;
  attachments?: NewFeedbackAttachment[];
}

export interface NewFeedbackResult {
  id: string;
}
