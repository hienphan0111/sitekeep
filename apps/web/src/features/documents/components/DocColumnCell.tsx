import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { FileDto } from "@sitekeep/shared";
import { columnText, type DocCellContext, type DocColumn } from "../doc-columns";
import { DerivativeBadge } from "../DocsTableParts";
import { CdeStatusBadge } from "./cde/CdeTransitions";
import { MarkupCountCell } from "./MarkupCountCell";

/** SHA-256: the first characters; a click copies the whole value. */
function ShaCell({ sha }: { sha: string }) {
  const { t } = useTranslation("documents");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="ghost small mono doc-sha"
      title={`${sha}\n${t("columns.sha256Copy")}`}
      aria-label={t("columns.sha256Copy")}
      data-testid="sha-copy"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(sha).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          },
          () => undefined,
        );
      }}
    >
      {copied ? t("columns.sha256Copied") : sha.slice(0, 10)}
    </button>
  );
}

/**
 * A cell of a registry column (doc-columns.ts) that the folder table does not draw itself. Columns with
 * a badge, link or button get it here; the others show their text.
 */
export function DocColumnCell({ column, file: f, ctx, projectId }: { column: DocColumn; file: FileDto; ctx: DocCellContext; projectId: string }) {
  switch (column.key) {
    case "sha256":
      return <ShaCell sha={f.latest.sha256} />;
    case "cdeState":
      return (
        <>
          {ctx.folderState && <span className="badge info">{ctx.folderState}</span>} <CdeStatusBadge status={f.cdeStatus} />
        </>
      );
    case "markups":
    case "issues":
      return <MarkupCountCell kind={column.key} file={f} counts={ctx.markupCounts?.(f.id)} projectId={projectId} />;
    case "derivative":
      return <DerivativeBadge file={f} projectId={projectId} showOpen={false} />;
    case "revisionWarnings": {
      const w = f.extraction?.warnings ?? [];
      if (!f.extraction) return null;
      return w.length ? (
        <span className={`badge ${w.some((x) => x.severity === "warn") ? "warn" : "info"}`} title={w.map((x) => x.message).join("\n")}>
          {ctx.yes} ({w.length})
        </span>
      ) : (
        <span className="muted small">{ctx.no}</span>
      );
    }
    case "reviewNumber": {
      const a = ctx.approval(f.latest.id);
      if (!a) return null;
      return (
        <Link to={`/projects/${projectId}/reviews/${a.reviewId}`} onClick={(e) => e.stopPropagation()} title={a.reviewName}>
          #{a.reviewNumber} <span className="muted small">{a.reviewName}</span>
        </Link>
      );
    }
    default: {
      const text = columnText(column, f, ctx);
      return text ? (
        <span className="small" title={text.length > 24 ? text : undefined}>
          {text}
        </span>
      ) : null;
    }
  }
}
