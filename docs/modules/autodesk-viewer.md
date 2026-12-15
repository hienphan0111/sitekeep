# Autodesk Viewer module

SiteKeep Autodesk Viewer (Enterprise) shows SiteKeep files whose copy is in **Autodesk ACC** in the **Autodesk APS
Viewer**, through the project's **ACC connection** (Connect, Forma Eşitleme). The core's model viewer
(`@sitekeephq/bim-viewer`: IFC, That Open) stays as it is; this is the second, paid viewer for ACC's translations. It
started as the rewrite of the ACC hub viewer of the old 7Dimensions app (smartbim-project); since 0.3.0 it is no ACC
browser: models are opened from Dokümanlar.

| | |
|---|---|
| Repository | [sitekeephq/sitekeep-autodesk-viewer](https://github.com/sitekeephq/sitekeep-autodesk-viewer) (private) |
| Package | `@sitekeephq/sitekeep-ee-autodesk-viewer` (GitHub Packages) |
| Version in this repository | `0.4.0` (`apps/server/package.json`, `apps/web/package.json`) |
| Needs | Connect `>=0.12.0` (capability `connect.autodesk` with `projectConnections`, `connectionToken`; `filesAccState` from 0.13.0 for the model list, else per file), SDK `>=0.33.0` |
| ID | `autodesk-viewer` (`SITEKEEP_MODULES`, licence `modules`) |
| Autodesk Viewer | pinned `7.131.0` (`shared/protocol.ts` `VIEWER_VERSION` in the module) |

## What it does

- **"Autodesk'te aç" in the file drawer** (web capability `autodeskViewer.file`): for a SiteKeep file version whose
  copy is in ACC, either brought from ACC (Connect file import, link, mapping in) or **pushed to ACC** by a Connect
  folder mapping (SiteKeep → ACC). It opens Model Görüntüleyici's Autodesk tab with that file version by its SiteKeep
  ids (`viewer?motor=autodesk&file=<id>&version=<id>`); the server finds the ACC copy, no Autodesk address comes from
  the browser. The drawer line tells the state: not in ACC (with the mapping that would send it, or why it does not:
  folder state not sent, sending off), push queued / running / failed (with the reason), ACC still translating (with
  progress), ACC's translation failed (ACC's message), the project's ACC connection cannot be used, or ready. When
  SiteKeep's own model conversion of the version failed (`localViewFailed`, e.g. a Revit 2026/2027 `.rvt` rvt-rs
  cannot read), the button is the primary one: ACC translates the pushed Revit file itself (part of the ACC
  subscription), and the viewer shows ACC's translation.
- **Model Görüntüleyici → "Autodesk" tab** (`/projects/:pid/viewer?motor=autodesk`, [below](#model-viewer-tabs)). No ACC
  tree, no Autodesk sign-in. **Models on the left (0.4.0)**, as on the IFC tab: the Dokümanlar files the viewer can
  show, grouped by folder, with a search — Revit (.rvt), Navisworks (.nwd/.nwc) and AutoCAD (.dwg) always, Revit first;
  other formats ACC shows (IFC, RFA, DWF, RCP…) only when their copy is in ACC. Each row has a badge of where its
  current version stands (Hazır, ACC dönüştürüyor %, ACC'ye gidiyor, ACC'de değil, ACC hatası, Görünüm yok, Bağlantı
  yok), computed in bulk (`GET …/autodesk-viewer/models`: Connect 0.13.0 `filesAccState`, a fixed number of queries;
  ACC's manifests six at a time with the project's connection, held 15 s while ACC works and 10 min once settled),
  asked again every 15 s while a row moves. Same visibility as Dokümanlar. Choosing a row opens it on the right
  (address `file` / `version`); without one: "Soldan bir model seçin". On a phone the list is a sheet ("Modeller").
  Without a usable ACC connection a project administrator gets "ACC bağlantısını kur" (Forma Eşitleme), everyone else
  "ask a project administrator". With a file: the states above, centred (ACC translating is polled and the model opens
  by itself when ready), or the viewer filling the tab with Autodesk's built-ins (measure, section, first-person walk,
  model browser, properties, explode, full screen; the sheet browser when the document has more than one view) and
  the module's extensions as **a group of the viewer's own toolbar** (icon buttons with tooltips, TR/EN; each loaded
  when first turned on; panels are the viewer's docking panels). The frame follows the app's theme (light by default).
- **ReCap point clouds** (RCP / RCS): ACC's 3D Tiles, drawn as an overlay; tiles through the same proxy.

The module **never** uploads to OSS, starts a Model Derivative translation job or writes to ACC. Viewing ACC's
existing derivatives costs nothing extra.

## Model Viewer tabs

Since module 0.2.0 there is one menu item, **Model Görüntüleyici / Model Viewer**, with two tabs at the top when the
module is installed and licensed: **IFC (OpenBIM)** (the core's viewer) and **Autodesk** (web capability
`autodeskViewer.tab`). Without the module (Community, or a licence without it) the page has no tabs and is the IFC
viewer as before.

- The open tab is in the address: `?motor=ifc` / `?motor=autodesk`. Without it, an address of one viewer opens that
  tab (`v=`, `issue=`, `clash=`… → IFC; `file=`, or `urn=` of older links → Autodesk); otherwise the tab chosen last
  (kept in the browser per person; nothing when storage is blocked), else IFC.
- On a desktop the tab left behind stays mounted but hidden, so switching back shows its model at once with the
  camera, selection and open panels as they were. The hidden IFC viewer is paused (bim-viewer 0.12.0 `setPaused`: no
  frames, no GPU work, no shortcuts); the Autodesk frame is only hidden (its protocol has no pause message; the APS
  Viewer draws only when its view changes). The hidden one is let go (unmounted: the IFC engine is disposed, the
  frame and its WebGL context go away) after 10 minutes, when the IFC models have more than 20 M triangles, when the
  page's JavaScript heap is over 70 % full (Chrome's `performance.memory`) or when its WebGL context is lost
  (`keepHiddenViewer` in `model-motor.ts`); it then loads again on return. At phone width only the open tab is
  mounted, as before. Each tab keeps its cheap state in the address (the IFC models `v=…`, the Autodesk tab's file
  version `file=…&version=…`), so a reload reopens it.
- The old address `/projects/:pid/autodesk-viewer?…` redirects to `viewer?motor=autodesk&…`. Links made before 0.3.0
  carry a raw `urn=`; the tab does not open those (it opens SiteKeep file versions only) and shows its empty state.
- From the file drawer: an IFC file or a Revit file SiteKeep converted opens on the IFC tab ("Modelde Aç"); a file in
  ACC gets "Autodesk'te aç". When SiteKeep's own conversion failed and ACC has a view, that button is the primary one;
  when both work, IFC stays the default and the Autodesk button is the second choice.

## Who sees what, and the Autodesk token

- A file version opens for whoever may open the file in Dokümanlar: project member, folder permission, security class
  (`requireView`; a class closed to outside connections, `restrictOutbound`, keeps it out, as the IFC model route
  does). Opening a model of a class that logs access writes `file.class_access` (`model`).
- ACC is read with the project's **ACC connection** (the one set up on the project's Forma Eşitleme page,
  `autodesk_connections`): the connection the file's import or push went through (`fileOrigin.connectionId`), its
  token from Connect (`connectionToken`, refreshed by Connect, refused for a connection of another project). **No
  person signs in to Autodesk for viewing** (0.3.0). Connect's per-person viewer sign-in and its table
  `autodesk_user_tokens` stay in Connect for older viewer releases; the viewer no longer uses them (no migration).
- **The connection token never reaches the browser** (it may carry `data:write`). The APS Viewer's endpoint is the
  module's derivative proxy `GET /ee/autodesk-viewer/aps/<project>/<SiteKeep version>/…` (Autodesk's proxy set-up:
  `Initializer({ endpoint, shouldInitializeAuth: false })`: the viewer sends no Authorization header, the session
  cookie goes along). Every request is checked against that file version before Autodesk is asked: the manifest only
  for the version's ACC derivative URN; model files only under a root that manifest names (`otg_manifest.paths`);
  SVF2's shared blobs (`/cdn/<shard>/<account>/<g|m|t>/<hash>`, content-addressed); SVF / ReCap files only of that
  derivative; anything else refused. Only Autodesk's derivative host of the connection's region; redirects only to
  Autodesk's hosts (with the token) or signed storage (without it); answers streamed; Autodesk's error bodies not
  passed on; caching: manifests `no-cache`, model files a day, hashed blobs `immutable`. The permission found for a
  person and version is kept 60 s, the token until two minutes before expiry (at most five minutes).
- **SVF2 through the proxy:** the viewer streams SVF2 geometry over a WebSocket by default; the frame turns WebSockets
  off, so the viewer uses its own HTTP fallback (one GET per geometry / material hash) through the proxy. Verified with
  the real viewer 7.131.0 against a mocked derivative CDN (manifest, otg_model.json, fragments, hash lists and CDN
  blobs all through the proxy; no browser request to Autodesk's derivative hosts, no WebSocket, no token in the
  browser). Cost: more, smaller requests on a model's first open (each one an outbound log row in the Privacy
  Centre); the browser keeps the hashed blobs afterwards.
- The tab says plainly when the project has no ACC connection or the connection needs a new Autodesk sign-in; a
  project administrator gets a link to the project's Forma Eşitleme page.
- Privacy Centre connection `autodesk-viewer` (manifests and the model's derivatives, read on the server).

## The viewer frame

The app's pages load nothing from other sites (CSP, [privacy](../features/PRIVACY.md)). The APS Viewer is Autodesk's
script, so it runs in a same-origin frame served by the module (`GET /ee/autodesk-viewer/frame`, root route, static,
no data) with its own CSP: `developer.api.autodesk.com` (the viewer's own script, styles, icons, environment maps),
`fonts.autodesk.com`, Google's pinned Draco decoder (point clouds) and, only when `AUTODESK_VIEWER_RAILWAY_ASSETS` is
set, that host. No derivative host and no WebSocket: the model comes from the proxy ('self'). The page and the frame
talk by `postMessage` on the same origin. A file in another data region opens a new frame (the viewer's region is
fixed when it starts). The Vite dev server proxies `/ee` to the API.

## Extensions

| Extension | Notes |
|---|---|
| IoT sensors | Sensor list, labels, heat map, time chart, chart along the line (km). SiteKeep has **no sensor store**: the data source is pluggable; built in are demo data (generated for the open model, always labelled as demo) and a CSV the person loads. The old app read a Google Sheet; that is gone. A real source (sensor store, vendor API) is open work. |
| Railway environment | Ground, ballast, sky, light and trees around the model; "güzergah" models turn it on. Real textures, the sky panorama and tree models when the installation's file storage holds them (below); else plain colours. |
| Phasing (Gantt) | Activities from the **Planning module's programme** (`planning.schedules`, `GET …/schedule`) or a CSV; elements linked by a model property (default `WBS`) holding the activity code; colours by state on a chosen day. |
| Revit systems | Mechanical / Piping / Electrical systems tree. |
| Properties to Excel | One sheet per category, written with the app's `xlsx`. |
| Viewer in viewer | Another view of the same document, selection shared. |
| Room locator | Room of the selected element (rooms exist in a Revit model's master view only). |

Third-party notices (Autodesk's MIT samples) ship with the package (`THIRD_PARTY_NOTICES.md`).

## Configuration

| Variable | Meaning |
|---|---|
| `AUTODESK_VIEWER_RAILWAY_ASSETS` | Optional https base address of the Railway environment's assets elsewhere (joins the frame's CSP); unset: SiteKeep serves them itself (below) |

### Railway environment assets

Not in the package (five CC0 files, 30,994,575 bytes; list in the module README). The module serves them at
`GET /ee/autodesk-viewer/assets/railway/v1/<path>` (root route): same origin as the frame, signed-in people only, only
the five known paths (anything else 404 without touching the storage), streamed from the core's file storage under
the key `shared/autodesk-viewer/railway/v1/<path>`, `Cache-Control: private, max-age=31536000, immutable`, ETag / 304,
404 while a file is missing (the environment then draws plain colours). On app.sitekeep.org they are in
`gs://sitekeep-app-files/app/shared/autodesk-viewer/railway/v1/` (bucket settings unchanged); on another installation
copy them to that key under its storage root or bucket prefix (module README). A new set gets a new version segment.

The APS app and the project's ACC connection are Connect's (Administration → Forma Sync; the project's Forma Eşitleme
page). Nothing new to register at Autodesk.

## Licence

Module id `autodesk-viewer` (`KNOWN_MODULES`, `tools/license/issue.mjs`). With licences enforced it is on only when
the licence lists it. It is part of **Enterprise Standard** and therefore of Plus, trial and internal licences
(licensing-online §1); the plan → module lists live in Odoo (`x_sk_licence.x_modules`).
