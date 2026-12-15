import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { viewerFor, viewerPath, type FileDto, type FileMarkupCountsDto } from "@sitekeep/shared";
import { ifcViewerPath } from "../../coordination/model-motor";
import { Icon } from "../../../shared/ui/Icon";

/**
 * The Markups / Issues cell of a file row (#355): icon and count (issues as open / total), the details in
 * the tooltip (with the reader's own drafts), and a click opens the file in its viewer. Blank when zero.
 */
export function MarkupCountCell({ kind, file, counts, projectId }: { kind: "markups" | "issues"; file: FileDto; counts: FileMarkupCountsDto | undefined; projectId: string }) {
  const { t } = useTranslation("documents");
  const testId = kind === "markups" ? "markup-count" : "issue-count";
  const n = kind === "markups" ? (counts?.markupCount ?? 0) : (counts?.issueCount ?? 0);
  if (!counts || !n) return <span data-testid={testId} />;
  const tip =
    kind === "markups"
      ? counts.draftMarkupCount
        ? t("columns.markupsTipDrafts", { count: counts.markupCount, drafts: counts.draftMarkupCount })
        : t("columns.markupsTip", { count: counts.markupCount })
      : t("columns.issuesTip", { total: counts.issueCount, open: counts.openIssueCount });
  const allClosed = kind === "issues" && !counts.openIssueCount;
  const body = (
    <>
      <Icon name={kind === "markups" ? "pen" : "flag"} size={14} />
      <span>{kind === "markups" ? n : `${counts.openIssueCount} / ${counts.issueCount}`}</span>
    </>
  );
  const viewer = viewerFor(file.name).kind;
  // A file without an in-browser viewer has no place to show them: the count is plain text.
  if (viewer === "none")
    return (
      <span className={`feedback-chip${allClosed ? " muted" : ""}`} title={tip} data-testid={testId}>
        {body}
      </span>
    );
  const to = viewer === "ifc" ? ifcViewerPath(projectId, file.latest.id, file.folderId) : viewerPath(projectId, file.name, file.latest.id);
  return (
    <Link
      to={to}
      onClick={(e) => e.stopPropagation()}
      className={`feedback-chip${allClosed ? " muted" : ""}`}
      title={`${tip}\n${t("columns.openInViewer")}`}
      aria-label={tip}
      data-testid={testId}
    >
      {body}
    </Link>
  );
}
