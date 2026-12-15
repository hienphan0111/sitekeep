/**
 * Assignment notifications of issues (docs/features/WORKFLOW_EMAIL.md): in-app and, by the person's
 * e-mail preference "assigned", e-mail (kind issue.assigned). Called from people's requests only;
 * imports (BCF, Autodesk sync) write issues without them. An issue linked to Autodesk ACC (Connect's
 * capability connect.externalLinks) gets the in-app notification only: ACC mails its own people.
 */
import type { Db } from "../db/index.js";
import { notify } from "../workflow/service.js";
import { msg } from "../i18n/index.js";
import { capability } from "../sdk/capabilities.js";

const MANY_LISTED = 10;

type IssueRef = { id: string; number: number; title: string; dueDate?: string | null };

/** Ids of issues linked to an outside system (none without Connect); a failing lookup counts as linked (no mail). */
async function externallyLinked(db: Db, ids: string[]): Promise<Set<string>> {
  const links = capability("connect.externalLinks");
  if (!links || !ids.length) return new Set();
  try {
    return await links.linkedIds(db, "issue", ids);
  } catch {
    return new Set(ids);
  }
}

/**
 * Tells the person an issue was just assigned to (in-app and, by their e-mail preference "assigned",
 * by e-mail: kind issue.assigned). Nothing when nobody is assigned or the actor assigned themselves.
 * Called only from people's requests: imports (BCF, Autodesk sync) write issues without it.
 * Never throws.
 */
export async function notifyIssueAssigned(
  db: Db,
  projectId: string,
  issue: IssueRef,
  assigneeUserId: string | null | undefined,
  actorId: string,
): Promise<void> {
  return notifyIssuesAssigned(db, projectId, [issue], assigneeUserId, actorId);
}

/**
 * Several issues assigned to one person in one request (bulk edit): one notification and one e-mail
 * listing them, linked to the issue list filtered to that person. Issues linked to ACC go in a
 * notification of their own, in-app only.
 */
export async function notifyIssuesAssigned(
  db: Db,
  projectId: string,
  list: IssueRef[],
  assigneeUserId: string | null | undefined,
  actorId: string,
): Promise<void> {
  if (!assigneeUserId || assigneeUserId === actorId || !list.length) return;
  // Issues linked to ACC: in-app only, in their own notification; the rest as usual.
  const linked = await externallyLinked(db, list.map((i) => i.id));
  const local = list.filter((i) => !linked.has(i.id));
  const external = list.filter((i) => linked.has(i.id));
  await notifyGroup(db, projectId, local, assigneeUserId, actorId, true);
  await notifyGroup(db, projectId, external, assigneeUserId, actorId, false);
}

async function notifyGroup(db: Db, projectId: string, list: IssueRef[], assigneeUserId: string, actorId: string, mail: boolean): Promise<void> {
  if (!list.length) return;
  if (list.length === 1) {
    const i = list[0]!;
    await notify(db, [assigneeUserId], {
      projectId,
      kind: "issue.assigned",
      title: msg("coordination:notifications.assigned", { number: i.number, title: i.title }),
      link: `/projects/${projectId}/issues/${i.id}`,
      due: i.dueDate ?? null,
      actorId,
      ...(!mail && { mail: false }),
    }).catch(() => undefined);
    return;
  }
  const sorted = [...list].sort((x, y) => x.number - y.number);
  const lines = sorted.slice(0, MANY_LISTED).map((i) => `#${i.number} ${i.title}`);
  if (sorted.length > MANY_LISTED) lines.push(`… (+${sorted.length - MANY_LISTED})`);
  await notify(db, [assigneeUserId], {
    projectId,
    kind: "issue.assigned",
    title: msg("coordination:notifications.assignedMany", { count: sorted.length }),
    body: lines.join("\n"),
    link: `/projects/${projectId}/issues?sorumlu=${assigneeUserId}`,
    actorId,
    ...(!mail && { mail: false }),
  }).catch(() => undefined);
}
