import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BimReference } from "@sitekeep/shared";
import { BIM_CLAUSE_EVENT, clauseLink } from "../lib/bim-clause";

export function BimClauseLink({ projectId, reference }: { projectId: string; reference: BimReference }) {
  const { t } = useTranslation("shell");
  const href = clauseLink(projectId, reference);
  return href ? (
    <a className="strong-link" href={href} target="_blank" rel="noopener noreferrer">
      {t("bimClause", { kind: reference.kind, version: reference.version })}
    </a>
  ) : null;
}

/** Keep the rejected form intact when the user opens the cited clause. */
export function BimClauseNotice({ projectId }: { projectId: string }) {
  const { t } = useTranslation("common");
  const [reference, setReference] = useState<BimReference>();
  useEffect(() => {
    const show = (event: Event) => {
      const ref = (event as CustomEvent<BimReference>).detail;
      if (clauseLink(projectId, ref)) setReference(ref);
    };
    window.addEventListener(BIM_CLAUSE_EVENT, show);
    return () => window.removeEventListener(BIM_CLAUSE_EVENT, show);
  }, [projectId]);
  if (!reference || reference.projectId !== projectId) return null;
  return (
    <div className="row wrap notice bim-clause-notice" role="alert" style={{
      position: "fixed", top: 8, right: 12, zIndex: 2000, maxWidth: "calc(100vw - 24px)", boxShadow: "var(--shadow)",
    }}>
      <BimClauseLink projectId={projectId} reference={reference} />
      <button type="button" className="ghost small" onClick={() => setReference(undefined)}>{t("actions.close")}</button>
    </div>
  );
}
