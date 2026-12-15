# Reports: lists for every area (Community), dashboards with live refresh (Enterprise)

Date: 10.10.2026, split 16.11.2026 (issue #82 §2), widget dashboards 07.12.2026 (Platform 0.8.0) · Community code: `apps/server/src/reports/` (datasets, engine,
stamps, catalog, lists), `apps/web/src/features/reports/pages/Reports.tsx`, `packages/cde-tools/src/tools/report.ts` ·
Enterprise code: the Platform module (`sitekeep-platform`: `server/`, `shared/report-frame.ts`, `web/`), [platform](../modules/platform.md)

## 0. Community and Enterprise

| | SiteKeep Community (core) | SiteKeep Enterprise (Platform module) |
|---|---|---|
| Datasets | Every dataset below, registered by the core and by installed modules, with each dataset's own permission rule | Same |
| "Raporlar" page | **Lists**: one fixed list per dataset, grouped by area (Documents, Issues, Works, Reviews …), the caller's rows only, up to 5,000; area and list in the URL (`?module=…&dataset=…`) | **Dashboards** tab first, Lists second |
| Export | **CSV** per list (`GET /projects/:pid/reports/datasets/:name/csv`: every field, localised headers and value labels, `;` separated, UTF-8 BOM; audited as `report.exported`) | Plus PDF snapshot of a dashboard |
| Scheduled e-mails | — | A saved dashboard e-mailed daily / weekly / monthly to members and roles: a PDF per recipient with **their** data, and a link (§9) |
| "Rapor" button on module pages | Opens that area's lists | Opens the builder scoped to the module |
| Queries | `POST /reports/query`, `GET /reports/stamp`, `GET /reports/catalog` (no templates, `aiAvailable: false`) | The catalog also carries templates, example prompts, `aiAvailable` |
| Saved dashboards, sharing, versions, templates, AI builder, "Repair with AI", live refresh of dashboards, the widget editor | — | Sections 1–10 below |
| MCP | `cde_report_datasets`, `cde_report_run` with `queries` | Also `cde_reports_list`, `cde_report_save`, `cde_report_run` by dashboard / template name |

Datasets with a required scope (`model_elements`: one IFC model) have no fixed list (`scoped` in the catalog).
Sections 1–10 describe the dashboards (Enterprise); the datasets (§2), permissions and change stamps (§4, server)
are the core's and serve the lists too.

The user's question: *"The AI should be able to produce reports for each module; saved report formats should refresh
as the data is updated."* This document describes how both needs are met, the limits and the measurements.

## 1. Summary

- **Every module has a dataset.** The AI and the ready-made templates do not access data with SQL but through named
  **datasets** with localised labels. A dataset is loaded on every query **with the permissions of the person querying** (the visibility rule
  of the module's own list is used unchanged). New: works, correspondence, RFIs, submittals, meetings,
  actions, transmittals, reviews, review files, workflow steps, forms, locations, schedule activities,
  clashes, document comparisons, specification submittal registers (16 new; 23 in total).
- **Ready-made templates per module.** The "New dashboard → From Template" screen groups the templates by module. Templates do not need
  AI.
- **Every module page has a "Report" button**: it opens the report builder limited to that module (without AI it shows the module's
  templates).
- **A small prompt for the AI.** Depending on the request, only the datasets needed (at most 4) and a single sample template of that module
  are sent.
- **Saved dashboards are always current.** Each time a dashboard opens, it runs its queries against the data of that moment (with the latest versions of files,
  schedules and models); if the data changes while the dashboard is **open**, it refreshes itself.
- **If a saved query breaks** (a field was renamed / removed), a clear localised message appears in the affected section; the dashboard
  owner can have that query fixed with **"Repair with AI"**.
- **MCP and Ask:** `cde_report_datasets`, `cde_reports_list`, `cde_report_run`; Ask answers the request "Yazışma raporunu göster"
  ("show the correspondence report") with `cde_report_run`.

## 2. Modules → datasets → templates

| Module (Report button) | Datasets | Ready-made templates |
|---|---|---|
| Documents | `files`, `versions`, `markups` | Document Upload Activity (weekly) |
| Issues | `issues` | Issue Status (company and priority), Overdue Items |
| All Work | `works` | Open Work (ball in court) |
| Correspondence | `correspondence` | Correspondence Status (awaiting reply, overdue, by company, monthly incoming/outgoing) |
| RFIs | `rfis` | RFIs (ball in court, days open, discipline, average response time) |
| Submittals | `submittals` | Submittal Register (outcome breakdown, revision count, by type, overdue) |
| Meetings and Actions | `meetings`, `actions` | Meetings and Actions (open actions, responsible company, monthly meetings) |
| Transmittals | `transmittals` | (with AI) |
| Reviews | `reviews`, `review_files`, `workflow_steps` | Reviews (step durations, delays, waiting time by company) |
| Forms | `forms` | Forms (failed items, by location and template, weekly) |
| Locations | `locations` | (with AI; the forms template also shows by location) |
| Schedule | `schedule_activities` | Schedule (delays, critical path, S-curve) |
| Clashes (Coordination) | `clash_results` | Clashes (open clashes, class pairs, company, storey) |
| Document Comparisons | `doc_comparisons` | Document Comparisons (changed pages, title block, revision warning) |
| Specification Analysis | `spec_registers` | (with AI) |
| Models | `models`, `model_elements` | Model Element Breakdown |
| Project and Activity | `activity` (project manager only), `members` | (with AI) |

The templates are in `apps/server/src/reports/templates.ts` and `templates-modules.ts`. A user does not see a template that depends on a
dataset they cannot use (e.g. `activity` is for the manager only).

### Key fields

Every dataset's fields carry localised labels; the localised equivalents (`values`) of code-valued fields go both to the AI and to the
dashboard (localised display in charts and tables). An empty value reads as the general "Not set" / "Belirtilmemiş"; a field that
says who is responsible (assignee, assignee / responsible company, ball in court, to company) declares `blank: UNASSIGNED` in its
dataset, so a chart bar or table cell without an assignee reads "Unassigned" / "Atanmamış" (SDK 0.35.0, `blank` in the field catalog,
`reportBlankLabels`). Short list:

- **works / correspondence / rfis / submittals / actions / transmittals** (common): `number`, `title`, `status` (code) and
  `statusLabel`, `isOpen`, `fromCompany`, `toCompany`, `toCompanies`, `ballInCourt` (**ball in court**), `dueDate`,
  `overdue`, `daysOverdue`, `daysOpen` (from sending to reply / closure, or to today), `sentAt`, `answeredAt`.
- **works**: `category`, `replyRequired`, `awaitingReply`, `deliveryChannel`, `deliveryStatus`, `mailSent`, `letterLanguage`,
  `discipline`, `parent`.
- **correspondence**: `direction` (incoming/outgoing), `counterparty` (the other company), `letterDate`, reply/delivery/language fields.
- **rfis**: `discipline`, `rfiCategory`, `priority`, `costImpact`, `scheduleImpact`, `answered`, `revisionCount`.
- **submittals**: `rev`, `outcome` (latest decision code) / `outcomeLabel`, `decided`, `sectionCode` / `sectionTitle` (specification
  section), `kind`, `package`, `reviewDays`.
- **meetings**: `kind`, `date`, `attendeeCount`, `presentCount`, `minutesItemCount`, `actionCount`, `openActionCount`.
- **actions**: `responsibleCompany`, `assignee`, `meeting`, `meetingTitle`, `meetingDate`.
- **reviews**: `status`, `currentStep`, `stepNo`, `stepDueAt`, `overdue`, `daysInStep`, `totalDays`, file outcome counts,
  `targetFolder`, `gated` (whether the target folder is gated).
- **review_files**: review × file; `outcome` / `outcomeLabel`, `decided`, `decidedAt`, `stoppedAtStep`, `copied`.
- **workflow_steps** ("who held it up and for how long"): every step transition in the workflows of reviews, RFIs, submittals and forms;
  `responsible`, `responsibleCompany`, `startedAt`, `endedAt`, `days` (decimal), `dueAt`, `late`, `outcome`.
- **forms**: `template`, `status`, `location`, `locationTop`, `formDate`, `score`, `failedCount`, `hasFailures`, `outcome`.
- **locations**: tree path and level, km, counts of linked forms / open forms / failed items / issues.
- **schedule_activities**: the **latest version** of each schedule series; baseline (from the series baseline), actuals,
  `percentComplete`, `critical`, `late`, `status`, `finishVarianceDays`, work breakdown (`wbs`, `wbsTop`), `summary`.
- **clash_results**: `test`, `status`, `isOpen`, `classA`, `classB`, `classPair`, `storey`, `group`, `assignedCompany`,
  `daysOpen`.
- **doc_comparisons**: counts of changed pages/lines, `antetChanges` (title block changes), revision warnings (`warningCount`, `warnings`).
- **spec_registers**: section, type, discipline and page per item.
- **files**: besides the file and current-version fields, `markupCount` (visible markups on the current version),
  `issueCount` and `openIssueCount` (issues linked to the current version or to those markups; open = status not `closed`) (#355).
- **markups** (#355): one row per markup on every version of the files the user can see: `file`, `fileId`, `folderPath`,
  `folderState`, `version`, `isLatest`, `page`, `shapeCount`, `author`, `authorCompany`, `createdAt`, `updatedAt`, `status` (`draft` / `published`),
  `fromReview` (made in a review and released to the file), `issueCount`, `openIssueCount` (issues linked to the markup).
- **issues**: `file` and `folderPath` of the linked file(s) (linked to a version or to a markup), comma-separated; only files the
  user can see, through markups they can see (#355).

### Permissions (visibility)

| Dataset | Rule (same as the module's list) |
|---|---|
| Works and derivatives | `canSeeWork` (creator, assignee, owner/sender company, recipient companies on non-draft works, project manager) + workflow participants |
| reviews, review_files | Project manager, initiator, the assignee of any step |
| workflow_steps | Workflows whose subject the user can see (review / work / form) |
| forms, locations | All project members (same as the Forms and Locations lists) |
| schedule_activities | All project members |
| clash_results | Users who can see all model files of the test |
| doc_comparisons | Users who can see the files of both versions |
| spec_registers | Users who can see the specification file |
| files, versions, models | Folder permission (view, or their own files with upload-only) |
| markups | Folder permission as for `files`; a draft only for its author; a markup made in a review only once released to the file |
| activity | Project managers only |

A shared dashboard shows each viewer **only as much as their own permissions allow**.

## 3. AI: a small prompt

Because the local model (Ollama `qwen3-8b-16k`, 16K context, CPU) is slow, the prompt is kept small:

1. **Dataset router** (`reports/router.ts`): the Turkish request is folded to ASCII and keyword groups are matched
   ("yazı, cevap bekle" (letter, awaiting reply) → `correspondence`; "bilgi talebi" (RFI) → `rfis`; "kim ne kadar bekletti, adım süresi"
   (who held it up how long, step duration) → `workflow_steps`; "konum, blok, kat" (location, block, floor) → `locations`;
   "iş programı, faaliyet, kritik yol, S-eğrisi" (schedule, activity, critical path, S-curve) → `schedule_activities`
   …). Order: the datasets of the dashboard being edited, the ones explicitly requested, matches in the order they appear in the request, then
   the module's own datasets. If none, `works`, `issues`, `files`. At most 4 datasets.
2. **Module scope:** the "Report" button on a module page sends `module`; that module's datasets are added.
3. **Only the fields of the selected datasets** are included in the prompt; the others appear only by name on one line.
4. **A single example:** the template of the first dataset's module is given as the example (one example per module).
5. **Upper bound:** the system prompt is at most 4,500 estimated tokens (characters / 3). If it exceeds that, the field descriptions are dropped first, then the
   trailing datasets.

### Measurements (Ollama `prompt_eval_count`, qwen3-8b-16k, CPU)

| Prompt | Characters | Tokens | Prompt processing time |
|---|---|---|---|
| **Before:** old prompt, all 6 built-in datasets | 10,690 | 3,325 | 211 s |
| **Before:** as on the server (+ `model_elements`, 7 sets) | ~11,400 | ~3,550 (by ratio) | — |
| **Before, without routing:** old format, all 23 datasets | 30,693 | ~9,600 (by ratio; measurement exceeded 300 s) | ~10 min |
| **After:** "Firmalara göre açık sorun sayısı" (open issues by company) → `issues` | 7,957 | 2,348 | 136 s |
| **After:** "Cevap bekleyen yazılar firma bazında" (letters awaiting reply by company) → `correspondence` | 9,466 | 2,865 | 167 s |
| **After:** "İncelemelerde hangi firma ne kadar bekletti?" (which company held up reviews and for how long?) → `reviews`, `review_files`, `workflow_steps` | 10,975 | 3,367 | 202 s |
| **After:** "Geciken kritik faaliyetler…" (delayed critical activities…) → `schedule_activities` | 11,173 | 3,402 | 194 s |
| **After, widest:** a request naming four modules → 3 datasets | 12,137 | 3,793 | 198 s |

(The prompts are built by `planMessages`; the token count is Ollama's `prompt_eval_count` value, ~3.2 characters/token. Prompt
processing speed on this machine is ~17 tokens/s. Later the indentation in the sample HTML was also removed; prompts are 3–5% shorter.)

Interpretation: before the modules were added, the prompt was ~3,300–3,550 tokens. Without routing, 23 datasets would have produced ~9,600 tokens
(60% of the 16K context; in edit mode, adding the existing dashboard's HTML would overflow it, and processing the prompt alone on CPU would take
~10 minutes). With routing, each request is 2,350–3,800 tokens: as much as before or less, and with access to all
23 datasets. About 50% of the prompt is fixed rules and helper descriptions, ~30% the sample template, the rest datasets.

## 4. Live refresh of saved dashboards

### Change stamp (server)

**Database triggers** were chosen as the simplest and most robust approach (migration `0020_report_stamps.sql`):

- The `report_change_stamps (project_id, scope, counter, changed_at)` table.
- **Statement-level** (FOR EACH STATEMENT) `INSERT / UPDATE / DELETE` triggers on every table the report datasets
  depend on; transition tables are used to find the project of the affected rows, and the project × scope counter is
  incremented **once per statement**.
- Scopes: `files` (files, file_versions, folders, folder_grants, file_markups), `issues` (issues, issue_links), `activity` (audit_log), `members`,
  `works` (works, work_types, work_revisions, work_receipts), `workflow` (workflow_instances, workflow_actions), `reviews`
  (reviews, review_files), `forms` (forms, form_templates), `locations` (locations, location_links), `schedule`
  (schedules, schedule_activities), `coordination` (model_sets, clash_tests, clashes, clash_groups, clash_runs),
  `doccompare`, `docintel` (spec_registers, doc_extractions).
- Why triggers: whichever path writes — REST, MCP, Ask, background jobs (IFC conversion, clash runs), imports, WOPI… —
  it is caught; there is no need to add hooks to services one by one, and no write path is forgotten. Reads do not touch
  the stamp. Statements that change no rows (e.g. `INSERT … ON CONFLICT DO NOTHING`) do not increment the counter.
- Each dataset declares the scopes it reads (`sources`). A dashboard's stamp is the scope counters of its datasets +
  **today's date** (values such as delay / days open change at midnight): e.g.
  `members:4,works:17|2026-10-10`. So it only changes when the modules the dashboard uses are written to.

### Client

- The result of `GET /reports/:id/data` comes with the stamp (the stamp is read **before** the queries; a write that arrives during the run is caught at the
  next check).
- An open dashboard calls `GET /reports/:id/stamp` every **25 seconds** (a single indexed read); if the stamp differs, it re-runs
  the queries. It stops while the tab is hidden; it checks immediately when the window regains focus or the tab becomes visible. Automatic refresh
  stops while editing.
- The header shows **"Last updated: hh:mm"**; on automatic refresh, **"Refreshed"** appears for a few seconds.
- New data goes to the sandboxed iframe via **postMessage**; the dashboard does not reload, and the charts are redrawn in place
  (no flicker, scroll position is kept).
- Saved dashboards are **not snapshots**: always current records and the latest versions (such as model_elements).
  For a frozen copy, use **"Take Snapshot (PDF)"** (the browser's print → save as PDF), or a scheduled e-mail (§9).
- For unsaved drafts there is also `GET /reports/stamp?datasets=a,b`.

## 5. Validity of saved queries and "Repair with AI"

- When a dashboard opens, each query is validated against the current dataset registry. If a field was removed / renamed, that query
  does not run while the others do; the result contains `errorKinds[id] = "invalid"` and a short localised message:
  *"The saved query no longer fits the current data structure (a field may have been removed or renamed): The 'correspondence'
  dataset has no 'karsiFirma' field."* If a similar field exists, it is suggested (`similar field: 'dueDate'`).
- The chart / table on the dashboard that uses that query does not stay blank; **"This section cannot be shown"** and the message appear in its place.
- The dashboard owner (or the project manager) clicks **"Repair with AI"**: **only the broken query, the error message, the names of the missing
  fields and the field list of that dataset** are sent to the model (not the dashboard HTML or other datasets). The model returns only
  a **field mapping** (`{"replace": {"karsiFirma": "counterparty"}}`, `null` if there is no equivalent); the mapping is applied to the saved
  query, so filters, grouping, output names, sorting and the row limit stay unchanged. (At first the full query was
  requested; in that case the local model also changed the row limit, so the mapping method was adopted. A full-query answer is still
  accepted and the saved row limit is kept.) The proposed query is shown; "Apply and Save" saves a new version of the
  dashboard (you can go back to the old version from Versions).
- Without AI: the query is fixed manually under Edit → Advanced.

## 6. MCP and Ask

- `cde_report_datasets` — datasets (module, description) or the fields of one dataset.
- `cde_reports_list` — saved dashboards and module templates.
- `cde_report_run` — runs a saved dashboard (id or name), a template (id or name) or free-form queries; returns rows per
  query (default 25). With the caller's permissions, on current data; nothing is saved. `POST /reports/query`
  is now open to read-only access tokens.
- Ask: requests such as "rapor göster / panel / pano" (show report / dashboard) and "<module> raporu" (<module> report) are routed to the `reports` group; the `cde_report_run`
  result is linked with the source label **P** (report) (saved dashboard → `/reports/:id`, template → `/reports?template=…`).

## 7. Limitations

- Datasets are filtered in memory at project scale; at most 5,000 rows per query, at most 20 queries per dashboard.
  In very large projects (tens of thousands of works / activities), opening a dashboard can take a few seconds.
- If the status codes of custom work types are not in the value list, the code is shown; rows always have `statusLabel`.
- `workflow_steps` computes step durations from workflow records (start, step completed, cancelled); in chains that were sent back /
  reopened, durations may be approximate.
- The location path starts with the code, as on the Forms screen ("A A Blok / A2 Kat 2").
- Clash, comparison and specification datasets only show records that were created (tests / comparisons that were never run
  do not exist).
- Generating a dashboard with the local model takes minutes (prompt processing ~17 tokens/s, generation a few tokens/s); see measurements.
- Live refresh works by polling (25 s); SSE was not used. It also refreshes once when the date changes at midnight.
- If a saved dashboard's query is broken, the query must be fixed first even to change its name/sharing (saving
  validates the queries).

## 8. Trials with a real local model (10.10.2026)

Environment: local test server (PGlite), Ollama `qwen3-8b-16k` (`reasoning_effort: none`), CPU. Sample data: 4 companies, 7 letters,
4 RFIs (with workflow), 3 submittals, 1 meeting / 3 actions, 1 review, locations, 4 forms, 1 schedule. Times are
end-to-end `POST /reports/generate` (prompt processing + generation + validation + queries).

| Module | Request | Selected datasets | Time | Attempts | Result |
|---|---|---|---|---|---|
| Correspondence (Report button) | "Cevap bekleyen yazılar, karşı firmaya göre dağılım ve en eski bekleyenler tablosu" (letters awaiting reply, breakdown by counterparty and a table of the oldest waiting) | correspondence | 211 s | 1 | Valid; 3 queries, KPI + bar + table, correct with real data (6 awaiting reply) |
| Reviews / RFIs | "İncelemelerde ve bilgi taleplerinde hangi firma ne kadar bekletti? Adım bazında ortalama süreleri de göster" (which company held up reviews and RFIs and for how long? also show average durations per step) | reviews, review_files, workflow_steps, rfis | 509 s | 2 (one repair round) | Valid; durations by company and step on workflow_steps |
| Schedule (Report button) | "İş programında geciken ve kritik faaliyetler, iş kırılımına göre gecikme sayıları" (delayed and critical activities in the schedule, delay counts by work breakdown) | schedule_activities (+ works: "iş kırılımı" (work breakdown) also matched the works group; fixed) | 355 s | 1 | Valid; 2 queries (no delays in the sample schedule, empty state correct) |
| Repair | Saved dashboard whose `karsiFirma` field was removed | correspondence | ~70 s | 1 | `karsiFirma → counterparty`; applied, dashboard v2 |

**Ask, "Yazışma raporunu göster" (show the correspondence report):** 257 s. Ask called `cde_report_run`, found the saved "Correspondence Status" dashboard,
and returned the 6 letters awaiting reply as a table, the breakdown by company and month, and the summary "5 yazının termini geçti" (5 letters are overdue); it added a [P1]
link to the dashboard. On the first attempt (when the file tools were also offered) Ask's 240 s model time limit ran out; for report
requests the file tools are no longer offered. Minor flaw: the query ID ("awaiting") appeared once in English in
the answer.

## 9. Scheduled e-mails (Enterprise, Platform 0.7.0)

Issue #207. A dashboard is e-mailed on a schedule to people who are not looking at it. Platform module:
`server/schedules/` (API, scheduler, runner, PDF), `shared/report-schedule.ts` (rules, next run), `web/components/ScheduleDialog.tsx`.

**Who manages it.** The dashboard's owner or a project administrator (the people who may edit it): **"Schedule e-mail"**
on the dashboard page opens the list of its schedules (edit, pause / resume, delete, **"Send test to me"**, next run, last
run status) and the form. A dashboard may have several schedules.

**A schedule.** Frequency **daily**, **weekly** on a weekday or **monthly** on a day (31 = the month's last day in shorter
months), a **time of day** and a **time zone** (the form starts with the browser's zone; the API requires one; schedules
made before 0.7.0 have none and use `REPORT_TZ`). Recipients: **project members who can open the dashboard** (its sharing)
and/or **project roles** (their members at sending time). No free-text addresses: there is no safe pattern for outside
addresses in the codebase, and the PDF is computed from a member's permissions. Optional subject (prefixed with the
project code) and message, same for every recipient. Active on / off. Sent within 15 minutes after the time (the round's
interval). Wall-clock time is kept across daylight-saving changes: a time in the skipped hour moves forward by the gap,
a time that happens twice is sent at the first.

**How it runs.**

1. The core's reminder round (every 15 minutes, `workflow/reminders.ts` → the module's `reminders`) calls
   `scheduleRound`: each active schedule whose `next_run_at` has come is claimed with an `UPDATE … WHERE next_run_at =
   <old>` (two servers never both take it), moves to its next occurrence, gets a `report_schedule_runs` row and a job
   on the core's **job queue** (`platform_report_schedule`, bulk lane; tests: `platform_report_schedule_test`,
   interactive lane). A server that was down sends a missed occurrence once.
2. The job resolves the recipients **now**: the named people and the role members, once each. Skipped and noted on the
   run: people who **stopped** the e-mail (`opted_out`), are **deactivated** or have a pending invitation (`inactive`),
   **left the project** (`not_member`) or can **no longer open the dashboard** (`no_access`).
3. **Per recipient**, with that person's own project access (`projectAccess` for their user: roles, company, admin
   flag), it runs the dashboard's queries (`createReportContext`, `runQueries`: each dataset's own visibility rule, as when
   they open the dashboard) in the person's profile language, renders the PDF from those results and sends the e-mail.
   Results are never shared between people. Only the rendered PDF bytes are reused when two people's results, labels
   and language are identical (same data → same bytes). Grouping people by "same access" was rejected: several datasets
   depend on the person themselves (creator, assignee, initiator, own uploads).
4. The PDF (A4 landscape, pdf-lib with the core's Liberation Sans) has the dashboard name, project, time of the data
   and one table per query: localised column labels, up to 8 columns and 200 rows ("the first 200 of N rows"), or the
   query's message (e.g. "open to project administrators only"). The dashboard's own charts are drawn by the browser;
   the e-mail links to the live dashboard for them. The PDF names neither the recipient nor the sender.
5. The e-mail (text, in the recipient's language): greeting, what the PDF is, "only the data you may see", the message,
   the link to the dashboard and the **stop link** (`/projects/:pid/reports/:id?unsubscribe=<schedule>`). It goes through
   the core's SMTP and the outbound registry (connection `smtp`, details `kind: report`, schedule, run, dashboard; no
   address, no content), like the digests. Nothing is sent while SMTP is not set up or is off in the Privacy Centre.

**Failures and status.** A recipient whose mail the server refused, or whose PDF failed, is retried; people already sent
to are not mailed again. At most **3 attempts** (retries 5 and 30 minutes later, as jobs with `runAfter`). "No SMTP"
and "reports off in the project" are not retried. The run row keeps the status (`queued`, `running`, `retrying`,
`sent`, `partial`, `failed`, `skipped`), the attempts, an error code and the outcome per recipient; the dialog shows
the last run with the names and reasons. Runs older than 180 days are deleted.

**Opting out.** The stop link opens the dashboard with a banner: "Stop these e-mails" / "Receive them again"
(`POST` / `DELETE …/schedules/:sid/opt-out`, only for a recipient of that schedule, directly or through a role;
`GET …/schedules/mine`). The owner's list shows who stopped it. A test is always sent to its requester.

**Audit.** `report.schedule_created`, `report.schedule_changed` (which fields, not the texts), `report.schedule_deleted`,
`report.schedule_opted_out` / `report.schedule_opted_in`, and `report.schedule_sent` for **every attempt**: the schedule's
creator (a test: its requester), the dashboard, schedule and run, trigger, attempt, status, the recipients sent to and
those skipped or failed with the reason. No subject, message, data or address.

**API** (`/projects/:pid/reports/:id/schedules`): `GET` (schedules, members who can open the dashboard, roles, default
zone), `POST`, `PATCH /:sid`, `DELETE /:sid`, `POST /:sid/test`, `GET /mine`, `POST|DELETE /:sid/opt-out`.

**Tables** (module migrations `0003_report_schedules`, `0004_report_schedule_runs`): `report_schedules` (+ `weekday`,
`month_day`, `send_time`, `time_zone`, `role_ids`, `subject`, `message`, `next_run_at`), `report_schedule_runs`,
`report_schedule_opt_outs`. 0.6.0 schedules keep their meaning (weekly = Monday, monthly = the 1st, 07:00).

Limits: the PDF holds tables, not the charts; 200 rows and 8 columns per query; the queries run once per recipient, so
a schedule to many people on a large project takes a while (background, bulk lane).

## 10. Widget dashboards and the visual editor (Enterprise, Platform 0.8.0)

A dashboard is either **custom HTML** (as before: the AI builder, the HTML editor, MCP) or a **widget layout**: a
list of widgets the person puts together in the editor without AI. Both kinds open, refresh, print, e-mail, export and
travel through bridges the same way, because a layout is compiled into the same `html` + `queries` on save.

**Model** (module `shared/layout.ts`, zod, shared by server and web):

```
{ version: 1, widgets: [ { id, type, title?, query, options, layout: { w } } ] }
```

- `type`: `kpi`, `bar`, `line`, `pie`, `donut`, `table`, `text` (a text widget has no query).
- `query`: an ordinary query spec (dataset, fields, filters, groupBy with `day`/`week`/`month` buckets, metrics, sort,
  limit); checked against the dataset like any saved query. The widget's `id` is the query id.
- `options` per type: KPI (value: rows / sum / avg / min / max / first / last of a field, format, suffix, colour or
  warn / danger thresholds, note); charts (category, value series, stacked, horizontal, area, format, colours,
  series names); pie and donut (label, value, centre text); table (columns with header and format, shown rows,
  empty text); text (plain text, tone). Unknown keys are refused (`strict`), colours are `var(--…)` or hex only.
- `layout.w`: width in a 12-column grid (narrow screens stack the widgets).
- `version` is a literal: a later model gets `version: 2` and a converter; the server refuses versions it does not know.

**Storage** (module migration `0005_dashboard_layout`): a nullable `layout jsonb` on `dashboards` and
`dashboard_versions`; `NULL` is a custom HTML dashboard, so existing dashboards are untouched. The server validates the
layout and compiles it (`compileLayout`) into html that uses only the frame's `CDE.*` helpers (one `CDE.onData`
script; text is escaped, never HTML) and the queries; headers and metric names come from the dataset catalog in the
saver's language. Frame, CSP, live refresh, broken-query messages, theming and print are therefore unchanged.

**API.** `POST /reports` with `layout`, or with nothing (the "Blank" button: an empty layout), or with a widget
template, creates a widget dashboard; with `html` / `queries` or an HTML template, custom HTML. `PATCH` with `layout`
saves a new version and recompiles; `layout: null` or `html` without a layout makes it custom HTML (the compiled html
stays as its starting point); `queries` alone ("Repair with AI") are put into the widgets with those ids. Versions and
restore keep the layout. An invalid layout answers 400 with each problem.

**Editor** (Dashboard → Düzenle): add a widget by type, open it to change type, title, width and data; duplicate,
delete, move up / down or drag. Tables: columns (add, remove, reorder, rename the header, number / percent / size /
date format), or a summary (group by + values). Charts and KPIs: group by (dates by day / week / month), value
(count / sum / average / min / max), series, stacked, horizontal. Filters offer only the operators that fit the
field's type, with value pickers for codes (the dataset's labels), yes / no and dates (today, ±7 / 30 days, a date).
Sort and row limit. The preview on the left runs the compiled queries while editing (after a short pause). The AI
box stays: what the AI writes is custom HTML (the editor says so before converting). "Gelişmiş" shows the layout JSON
(apply, or convert to custom HTML). A later step can let the AI emit widgets: the model and the API already take a
`layout`.

**Templates.** Converted to widgets: Issue Status, Overdue Items, Document Upload Activity, Model Element Breakdown,
Correspondence Status, RFIs, Submittal Register, Meetings and Actions, Reviews, Forms, 5D Cost, Clashes, Document
Comparisons, Open Work. Kept as HTML (they compute in JavaScript what a query cannot: ageing bands, a
response-time histogram, the S-curve): Issue Ageing, RFI Response Time, Schedule.

**Elsewhere.** The project export writes `layout` into `dashboard.json` and `versions.json`; the scheduled e-mail's
PDF titles each table with its widget's title and uses the table widget's columns and headers; bridges and MCP read
the compiled html and queries (`cde_report_save` with html saves custom HTML).

**Limits.** 40 widgets, 20 with data (the query limit), table rows shown ≤ 1,000, text ≤ 5,000 characters. The PDF
still shows tables only. Compiled html is larger than hand-written (about a third for the templates) but within the
prompt and storage caps.

## 11. Tests

- Community, `apps/server/test/reports/`: `reports.test.ts` (query engine, registry, file / issue / activity
  permissions, catalog without builder parts, CSV lists, stamps, no dashboard routes without the module),
  `report-modules.test.ts` (module datasets and their permissions, change stamps, MCP tools with ad-hoc queries),
  `platform-upgrade.test.ts` (dashboards created before the split survive the upgrade, with and without the module).
- Enterprise, `apps/server/test/modules/platform/` (runs when the module is installed): `dashboards.test.ts`
  (frame, model client, sharing, versions, AI builder with a fake model), `report-modules.test.ts` (router and
  prompt cap, templates on seeded data, dashboard live refresh, broken-field message and repair, MCP by name, Ask routing).
- The module's own unit tests: `sitekeep-platform/test` (router, repair, draft ids, frame).
- e2e: `e2e/specs/reports.spec.ts` (Community lists and CSV; the blank-dashboard journey and building a widget table
  with an extra column without AI need `platform`).
- Scheduled e-mails: `apps/server/test/modules/platform/report-schedules.test.ts` (Platform ≥ 0.7.0: per-recipient PDFs
  and permissions, shared rendering, language, stop link, skips, opt-out, retries, audit, test send, pause, month end)
  and the module's `test/schedule.test.ts` (next run across zones, DST and month ends; recipients; retries; the e-mail).
- Widget dashboards: `apps/server/test/modules/platform/layout-dashboards.test.ts` (Platform ≥ 0.8.0: blank layout,
  compile, invalid layouts, versions and restore, repair into a widget, templates, export, PDF headers, conversion to
  custom HTML) and the module's `test/layout.test.ts` (schema, compiled html run on a stub runtime, editor helpers,
  every template).
