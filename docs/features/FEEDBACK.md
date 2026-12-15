# In-app feedback ("Geri bildirim")

People who use SiteKeep tell the team what is broken or what they would like, without leaving the app.
Feedback is **collected only**: it is kept in the database and the team improves the product from it.
The sender gets a thank-you; there is no list of their feedback, no replies and no e-mail. GitHub issues
stay the technical team's own tool. Part of the core (Community): no external service, no licence check.

## For the person

- **Where:** a slim "Geri bildirim" button on the right edge of every signed-in page (below drawers and
  dialogs; hidden when printing). On the model viewer it sits lower and moves to the left of the viewer's
  right panels, so it never covers them. On phones (≤ 760 px) there is no button: the account menu has
  the entry. Also: the Help panel and the `B` key (when no field has focus and no dialog is open).
- **Panel:** slides in from the right over a light veil (a click on the veil or Esc closes it; the draft
  is kept until it is sent); on phones it fills the screen below the top bar.
- **Content:** **Sorun bildir** or **Öneri / geri bildirim**, a category (Hata, Öneri, Soru, Kullanım /
  tasarım, Diğer; stored as `bug`, `idea`, `question`, `ux`, `other`), an optional title and a required
  description.
- **Image:** one per record for now ("1 görsel"): PNG, JPEG or WebP up to 5 MB, picked, dragged in or
  pasted (Ctrl+V), or "Bu sayfanın ekran görüntüsünü ekle"; a new one replaces the previous one (the
  screenshot counts as the image). The screenshot is a picture of the page
  (`apps/web/src/shared/lib/screenshot.ts`): the panel is left out; password, one-time-code and card
  fields and anything marked `data-private` are blanked. The image is previewed and can be removed.
- **Context, shown before sending:** page path (no query or hash), project (only when the person can
  open it), app version, browser and system, interface language, screen and window size. Never cookies,
  tokens or form contents. The server adds its own version.
- **After sending:** "Teşekkürler, geri bildiriminiz alındı." and the panel closes.

## For the team (system administrators)

Yönetim → Geri Bildirimler (admins only):

- Counts per status (Yeni, İnceleniyor, Planlandı, Tamamlandı, Kapatıldı / yapılmayacak), filters by
  type, category, status, project, company (the sender's) and dates, search (number `GB-0042`, title,
  text, sender, GitHub link), CSV and Excel export of the filtered list.
- The detail opens in a side panel: sender, images, context, status, category, an **internal note** and
  an optional **GitHub issue URL** (only a link: nothing calls GitHub). Delete removes the record and its
  stored images. Nothing here reaches the sender.
- New records notify the system administrators in the app (no e-mail).

The usage count per page (Gizlilik Merkezi → Kullanım Ölçümü, off by default) stays on the same tab.

## Limits and checks

- 10 records per person and hour (`429` with `Retry-After`).
- One image per record; its data URL type must be PNG, JPEG or WebP **and** the bytes must be that type
  (magic numbers); a renamed file is refused. Only system administrators can open it (`nosniff`).

## Retention

Records that are Tamamlandı or Kapatıldı are deleted with their image 24 months after their last change
(Privacy Centre → Retention, `feedbackRetentionMonths`: 6, 12, 24, 36 or 60 months, or never). The daily
retention job does it and writes a `feedback` row to the disposal record
([retention](DATA_SUBJECT_RIGHTS.md#retention)).

## Data

| Table | Content |
|---|---|
| `feedback` | `number`, user, kind, category, title, description, page pattern, project, `context` (jsonb), status, internal note, GitHub URL, created / updated. Older rows keep their `screenshot` data URL and `client` text |
| `feedback_attachments` | The image (one for now) in the file storage (`feedback/<id>/…`): name, type, size, screenshot or not |

Migration `0084_feedback_inbox` adds the columns and the table; older statuses `read` become `reviewing`.

Audit rows: `feedback.created`, `feedback.updated` (changed fields; for the internal note only that it
changed), `feedback.deleted`, `feedback.exported`. They never carry the text.

## Privacy

- [Personal data export](DATA_SUBJECT_RIGHTS.md) (right of access): sections `feedback` (with the team's
  internal note about the person's feedback; not the GitHub link) and `feedback_attachments`; with file
  contents, the images under `feedback/`.
- [Anonymisation](DATA_SUBJECT_RIGHTS.md#erase-and-pseudonymise-user): records stay under the pseudonym;
  images (a screenshot shows the name in the top bar) and browser details are removed.
- Nothing leaves the server.

## API

| Method and path | Who |
|---|---|
| `POST /api/v1/feedback` | Any signed-in person |
| `GET /api/v1/admin/feedback`, `GET /api/v1/admin/feedback/export`, `GET/PATCH/DELETE /api/v1/admin/feedback/:id`, `GET /api/v1/admin/feedback/:id/attachments/:aid`, `GET /api/v1/admin/feedback/:id/screenshot` | System administrators |

Code: `apps/server/src/feedback/`, `apps/web/src/app/layout/Feedback.tsx`,
`apps/web/src/features/admin/pages/AdminFeedback.tsx`, `apps/web/src/features/feedback/feedback-logic.ts`,
`packages/shared/src/platform/feedback.ts`. Tests: `apps/server/test/feedback/feedback.test.ts`,
`apps/web/test/app/feedback-logic.test.ts`, `e2e/specs/feedback.spec.ts`, `e2e/specs/mobile-feedback.spec.ts`.
