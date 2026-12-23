import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BIM_STAGES, type BimDocumentDto, type BimDraftInput, type BimRule, type BimStage } from "@sitekeep/shared";
import { formatDate } from "../../shared/lib/format";
import { Dialog } from "../../shared/ui/Dialog";
import { Icon } from "../../shared/ui/Icon";

const tones = { draft: "", review: "warn", approved: "ok", rejected: "danger", superseded: "info" };

export function Status({ doc }: { doc: BimDocumentDto }) {
  const { t } = useTranslation("bep");
  return <span className={"badge " + tones[doc.status]}>{t(`status.${doc.status}`)} · V{doc.version}</span>;
}

export function RuleLine({ rule }: { rule: BimRule }) {
  const { t } = useTranslation("bep");
  return (
    <div className="bep-rule">
      <span className="badge info">{t(`stage.${rule.stage}`)}</span>
      <span>{t(`rule.${rule.key}`)}{rule.value && <> · <b>{rule.value}</b></>}</span>
    </div>
  );
}

export function DocumentText({ content, jump, focus }: {
  content: BimDraftInput; jump?: (id: string) => void; focus?: string | null;
}) {
  const { t } = useTranslation("bep");
  useEffect(() => {
    if (!focus) return;
    const element = document.getElementById("bep-" + focus);
    element?.scrollIntoView({ block: "start" });
    element?.focus({ preventScroll: true });
  }, [content.id, focus]);
  return (
    <>
      {focus && !content.sections.some(s => s.id === focus) && <p className="notice">{t("missingSection")}</p>}
      {content.sections.map((s, i) => (
        <section key={s.id} id={jump ? "bep-" + s.id : undefined} tabIndex={jump ? -1 : undefined}
          className={"bep-clause" + (focus === s.id ? " cited" : "")}>
          <h3><span>{i + 1}.</span> {s.title}
            {jump && <button type="button" className="ghost small" aria-label={t("jump") + " · " + s.title}
              title={t("jump")} onClick={() => jump(s.id)}><Icon name="link" size={14} /></button>}
          </h3>
          <p>{s.body || t("emptyBody")}</p>
          {content.rules.filter(rule => rule.sectionId === s.id).map((rule, n) => <RuleLine key={n} rule={rule} />)}
        </section>
      ))}
    </>
  );
}

export function History({ versions, select, close }: {
  versions: BimDocumentDto[]; select(doc: BimDocumentDto): void; close(): void;
}) {
  const { t } = useTranslation("bep");
  return (
    <Dialog title={t("history")} onClose={close}>
      <div className="bep-history">
        {versions.map(d => (
          <section key={d.id}>
            <div className="row wrap">
              <Status doc={d} />
              <strong>{d.title}</strong>
              <span className="spacer" />
              <button onClick={() => select(d)}>{t("browse")} · V{d.version}</button>
            </div>
            <Metadata doc={d} />
          </section>
        ))}
      </div>
    </Dialog>
  );
}

export function Metadata({ doc }: { doc: BimDocumentDto }) {
  const { t } = useTranslation("bep");
  return (
    <>
      <div className="bep-meta small muted">
        <span>{t("author")} · {doc.authorName}</span>
        {doc.submittedAt && <span>{t("submittedAt", { time: formatDate(doc.submittedAt) })}</span>}
        {doc.decisionName && <span>{t("decidedBy")} · {doc.decisionName}</span>}
        <span>{doc.decidedAt ? t("decisionAt", { time: formatDate(doc.decidedAt) })
          : t("updated", { time: formatDate(doc.updatedAt) })}</span>
      </div>
      {doc.comment && <p className={doc.status === "rejected" ? "bep-comment notice" : "bep-comment"}>
        <b>{t(doc.status === "rejected" ? "reason" : doc.status === "review" ? "reviewNote" : "comment")}</b> · {doc.comment}
      </p>}
    </>
  );
}

export function ActiveRules({ documents, open }: {
  documents: BimDocumentDto[]; open(doc: BimDocumentDto, section: string): void;
}) {
  const { t } = useTranslation("bep");
  const [stage, setStage] = useState<BimStage | "">("");
  const all = documents.filter(d => d.status === "approved").flatMap(doc => doc.rules.map(rule => ({ rule, doc })));
  const matches = all.filter(({ rule }) => !stage || stage === rule.stage)
    .sort((a, b) => BIM_STAGES.indexOf(a.rule.stage) - BIM_STAGES.indexOf(b.rule.stage));
  return (
    <section className="card bep-paper">
      <div className="row wrap">
        <h2>{t("activeRules")}</h2>
        <span className="spacer" />
        <select aria-label={t("appliesAt")} value={stage} onChange={e => setStage(e.target.value as BimStage | "")}>
          <option value="">{t("allSteps")}</option>
          {BIM_STAGES.map(s => <option value={s} key={s}>{t(`stage.${s}`)}</option>)}
        </select>
      </div>
      <p className="muted">{t("combined")} {t("manual")}</p>
      {!matches.length && <p>{t(all.length ? "noMatch" : "noRules")}</p>}
      {matches.map(({ rule, doc }, i) => {
        const index = doc.sections.findIndex(s => s.id === rule.sectionId);
        return (
          <div className="bep-reference" key={i}>
            <RuleLine rule={rule} />
            <button className="link-button" onClick={() => open(doc, rule.sectionId)}>
              {t(`kind.${doc.kind}`)} · V{doc.version} · {index + 1} {doc.sections[index]?.title}
            </button>
          </div>
        );
      })}
    </section>
  );
}
