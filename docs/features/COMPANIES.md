# Companies

Companies (the contractor, the consultant, the client…) are kept in one list per server by system
administrators (**Administration → Users and Companies**). Each project has its own **companies on
the project**; only these appear inside the project, so two organisations working on one server do
not see each other's companies.

Community ([map](../MAP.md#2-community-or-enterprise)).

## Who sees which companies

| Who | Sees |
|---|---|
| System administrator, auditor | Every company, with the projects it is on; filter by project or "on no project" (Administration) |
| Anyone else | The companies on the projects they are a member of, and their own company |
| Any list inside a project | Only the companies on that project, also for system administrators |
| A project administrator adding a company | The scope of [Adding a company](#adding-a-company): by default their own company and the companies the project already refers to, never another customer's |

"Inside a project" means every company picker: a member's company, task teams, role packages, folder
permissions, issue assignment, work and letter recipients (from, to, cc), transmittal recipients,
workflow step assignees, invitations, and the lists of the Enterprise modules (meeting attendees,
filing a received document, form flows, the AI assistant).

## People

The user directory (`GET /api/v1/users`) follows the same rule. System administrators and auditors
see everyone; anyone else sees the active people who share an active project with them, and
themselves.

**Add Member picker** (`GET /api/v1/projects/:pid/member-candidates?q=&limit=`, project administrators
only). Sharing a project is not enough here: someone who works on several customers' projects would
otherwise list every customer's people in each project (#206). Whom a project administrator may pick
is set in **Administration → Users → People to pick when adding members** (`memberPickerScope` of
`GET/PUT /api/v1/admin/invitations`):

| Scope | Listed |
|---|---|
| `company` (default) | active people of the administrator's own company |
| `projects` | also the members of the other projects they administer |
| `everyone` | every active account (names and e-mails of all customers) |

System administrators always pick from everyone. People already on the project and disabled accounts
are left out; `q` searches name and e-mail within the scope, at most 200 rows (`truncated` says there
are more). Anyone else is added by the **exact e-mail address** (the answer is only "added" or "no such
user") or invited in **Invite by E-mail**. There is no search over other people's names or addresses.

## Companies on a project

**Project Settings → Members → Companies on This Project** lists them. A company is taken off while
nothing in the project uses it (members, task teams, slots, permissions, issues or works); otherwise
the answer is "still used".

A company comes onto a project by itself when:

- the project is created (the creator's company), or created from a template or the set-up wizard
  (every company the template's roles, teams, people and permissions name);
- a person is added or invited with their own company;
- a project administrator adds one (below).

Everyone else can pick only companies already on the project; a company of another project is
refused (`400`), with the same answer as for a company that does not exist.

### Adding a company

A project administrator adds a company in two ways:

- **from the list** (`GET /api/v1/projects/:pid/company-candidates`). Being an administrator of
  another customer's project is not enough to list that customer's companies here: on a shared
  server a consultant who administers projects of two customers saw one customer's company
  ("Yakamoz Metro İdaresi") in the other customer's project. The list follows the same setting as
  the Add Member picker, **Administration → Users → People and companies to pick when adding
  members** (`memberPickerScope`):

  | Scope | Listed |
  |---|---|
  | `company` (default) | the administrator's own company and the companies the project already refers to (members' own companies, records, permissions…) |
  | `projects` | also the companies on the other active projects they administer |
  | `everyone` | every company on the server |

  System administrators always pick from every company. Writes follow the same scope: a company
  outside it is refused (`400`) on members, task teams, permissions, issues, works, invitations and
  every other project record, also when its id is known.
- **by name** (`POST /api/v1/projects/:pid/companies` `{ name, code? }`). A new name creates the
  company onto the project (`company.created` in the audit log). Company names are unique per
  server and one real company is one row, so a name that already exists (letter case ignored) puts
  that company on the project; the answer is the same as for a new company, never "already exists",
  so the call cannot be used to probe which companies other customers have (the caller must already
  know the full name). A short code another company holds is refused with `409` without naming that
  company; the given code is ignored when the name matched an existing company.

## API

| Call | Answer |
|---|---|
| `GET /api/v1/companies` | The companies the caller may see (system administrators: every company with `projects`) |
| `GET /api/v1/companies?projectId=…` | The companies on that project (members of the project only) |
| `GET /api/v1/projects/:pid/companies` | The companies on the project: what pickers use |
| `GET /api/v1/projects/:pid/company-candidates[?q=]` | Companies a project administrator may put on the project (`{ scope, candidates, truncated }`, at most 200) |
| `POST /api/v1/projects/:pid/companies` `{ companyId }` | Puts a company on the project (project administrators, within the scope) |
| `POST /api/v1/projects/:pid/companies` `{ name, code? }` | Puts a company on the project by name: new names are created (project administrators) |
| `DELETE /api/v1/projects/:pid/companies/:cid` | Takes it off (`409` while it is used) |
| `POST /api/v1/companies` `{ name, code?, projectId? }` | Creates a company (system administrators), optionally onto a project |

Tests: `apps/server/test/projects/project-companies.test.ts`, `company-scope.test.ts`.

Modules use the SDK: `listProjectCompanies`, `projectCompanyIds`, `requireProjectCompanies` and the
`projectCompanies` table (server), `api.projectCompanies(projectId)` (web).

## Design notes

- SiteKeep has no organisation (hub, tenant) of its own: the project is the unit of separation.
  So a company is not owned by one organisation; it is **linked** to every project it works on
  (`project_companies`). A company shared by two projects is one row linked twice, never copied, so
  its code, address and e-mail stay the same everywhere and nothing has to be repointed.
- Company names and codes stay unique per server.
- Migration `0060_project_companies` puts every company a project already refers to on that project
  (members and their own companies, template slots, task teams, invitations, issues, works and
  receipts, transmittal recipients, folder permissions, workflow assignees). It only adds rows and
  can run again. A company used nowhere stays on no project: only system administrators see it,
  until it is added to a project.
