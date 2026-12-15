# Bridges between projects (Köprüler)

Share a folder (with its subfolders) or an issue of one project **read-only** into another project (#207, priority 3).
With the Enterprise modules, also a **dashboard** (Platform) and a form template's **approved form records** (Field).

The typical use: each delivery team works in its own project (a private workspace); the oversight team's project
gets read-only access to what each team releases into it. The oversight team never becomes a member of a delivery
team's project.

## Turning it on

Off by default. A system administrator turns it on in Yönetim → Gizlilik Merkezi → Dış Bağlantılar → **Projeler Arası Köprü** (audited). Off, every bridge address answers 404 and nothing is shared (the Köprüler page asks `GET /features` → `{ bridges }` first, so it requests no bridge data while off; the incoming list a module view reads comes from that list, so those views make no request either); existing bridges come back when it is turned on again.

## Sharing

Project menu → **Köprüler** → "Bu Projeden Paylaşılanlar": choose what to share of this project and the target project, then **Paylaş**:

| Kind | What you pick | Options |
|---|---|---|
| Folder | a folder of this project | — |
| Issue | an issue of this project | — |
| Dashboard (Platform) | a dashboard you can open in this project | — |
| Form records (Field) | a form template of this project | **Records to share**: Approved (default), Closed (any outcome), In review, Submitted. Drafts are never offered. |

Only someone who administers **both** projects (or a system administrator) can make a bridge; what is shared must belong to this project (and, for a dashboard, be one its maker can open). Administrators of either project revoke it. The same item can be shared into a project once at a time (revoke and share again to change the options).

## What the other project sees

"Bu Projeye Paylaşılanlar" lists the bridges into the project for every member:

- **Folder:** the current version of every file in the shared folder and its subfolders (deleted files never), with download. Nothing outside the shared folder: other folders, older versions, records.
- **Issue:** number, title, description, status, priority, due date and comments — read-only.
- **Dashboard:** the live dashboard — see [Dashboards](#dashboards).
- **Form records:** the template's records in the chosen states — see [Form records](#form-records).

Members of the target project do not become members of the source project; every other address of the source project still answers 404 to them. A bridge stops sharing when its maker is no longer an administrator of the source project (or their account is disabled), when the source project is archived, when it is revoked, or (dashboards, form records) when the module is turned off.

### Dashboards

What the source team releases is the dashboard **as it shows it**, never the data behind it:

- **Evaluated live, as the maker sees it.** At every view the dashboard's saved queries run against the source project with the bridge maker's access *at that moment* (their datasets, folder permissions, security classes): the oversight team sees exactly the results the maker would see now. The maker must still be able to open the dashboard: if its owner makes it private (or shares it with a group the maker is not in), deletes it, or the source project turns Reports off, the bridge shows nothing (404).
- **The dashboard's output only.** The target gets the name, description, the dashboard's HTML, its query results and value labels. The query definitions are not sent. There are no ad-hoc queries, filters or parameters of the reader's choosing on the server: a filter the dashboard itself draws in its page works on the released results only.
- **No drill-down.** The dashboard runs in the sandboxed frame (no navigation, no network), and the datasets carry no record addresses: nothing leads to a record, file or person of the source project. Names that are part of the results (e.g. an assignee column the dashboard groups by) are shown as the dashboard shows them.
- **Read-only.** No editing, versions, schedules, AI repair, copying or "save as" in the target project.
- **Live refresh** works like an open dashboard (a cheap change-stamp poll while the tab is visible; the queries re-run only when the source data changed).
- **PDF snapshot** (the browser prints the frame) and **CSV** of one of the dashboard's queries (its result columns, value labels, formula-looking text defused) follow the same rules.

Addresses (Platform): `GET /projects/:pid/bridges/:bid/dashboard` (opening), `…/dashboard/data`, `…/dashboard/stamp`, `…/dashboard/csv?query=<id>`, `POST …/dashboard/snapshot`.

### Form records

- **One template, the chosen states.** Records of the shared template only, in the states chosen when the bridge was made: *Approved* = closed with an approving outcome (approved, approved with comments); *Closed* = closed with any outcome (also reviewed, or closed without a flow); *In review*, *Submitted*. Default: approved only.
- **Checked at every read.** Drafts never cross; a record returned for correction (back to draft) drops out; a newly approved record appears by itself while the bridge is active.
- **Per record:** the answers (locations, file references and companies as their names; no ids of the source project; items hidden by the template's conditions left out), photos and signatures, failed items, the approval record (who answered each step, when, with what result — as on the PDF) and the form PDF. No issue links, no files of the source project, nothing that changes data.

Addresses (Field): `GET /projects/:pid/bridges/:bid/forms` (list), `…/forms/:fid`, `…/forms/:fid/attachments/:aid` (`?download=1` to save), `…/forms/:fid/pdf`.

## Audit

- `bridge.created` (with the kind and, for module kinds, its options) and `bridge.revoked` in both projects.
- Every read through a bridge is written in **both** projects by the reader, with `via: "bridge"` and the bridge's id:
  - folder: `file.downloaded` per download;
  - dashboard: `report.viewed` when it is opened (not each refresh or stamp poll), `report.exported` per CSV, `report.snapshot` per PDF snapshot;
  - form records: `form.viewed` when a record is opened (covers the photos shown in it), `form.pdf` per PDF, `form.attachment_downloaded` per photo / signature download. The list itself is not audited (like a shared folder's list).

## Module kinds (SDK 0.34.0)

The core keeps the bridge (the switch, who may make it, options, revoking, the maker check, the lists, `bridge.*` audit). A module adds a kind without the core importing it:

- **Server:** `ServerModule.bridgeKinds: BridgeKindProvider[]` — `kind` (`"<module>.<thing>"`), `label(lang)`, optional multiple-choice `options` (key, label, choices, default), `sources({ db, access, lang })` (what the administrator may share; a bridge can only be made for one of these ids) and `describe(db, bridge, lang)` (its name in the lists). Only while the module is on.
- **Reading routes** are the module's, under `/projects/:pid/bridges/:bid/…`. Each opens the bridge with `openBridge(db, { projectId, bridgeId, user, kind })`, which answers 404 unless bridges are on, the caller is a member of the target, the bridge is active and of that kind, its module is on, the maker still administers the source and the source is not archived. It returns the reader's access (`viewer`) and the **maker's access to the source project** (`maker`): read only the bridged record, as `maker` sees it. `auditBridgeAccess(db, bridge, { action, targetType, targetId, details })` writes the read in both projects with `via: "bridge"`.
- **Web:** `WebModule.bridgeKinds: { kind, View }[]`; "Köprüler" mounts `View` ({ projectId, bridge }) when a bridge of the kind is opened. The kind's name and options come from the server, so the core needs no module texts.

Platform: `platform.dashboard` (server/bridges.ts, web/components/BridgedDashboard.tsx). Field: `field.forms` (server/routes/bridges.ts, web/BridgedForms.tsx).

## Tests

`apps/server/test/bridges/bridges.test.ts` (folders, issues), `apps/server/test/modules/platform/bridge-dashboard.test.ts` and `apps/server/test/modules/field/bridge-forms.test.ts` (skipped while the installed module has no bridge kind): the target member reads the bridged results / approved records only, every other source address stays 404, drafts never cross, the maker's demotion and revoking stop it, audit rows in both projects.
