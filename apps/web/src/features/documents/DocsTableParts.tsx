import { useEffect, useRef, useState, type ReactNode } from "react";
import { ifcViewerPath } from "../coordination/model-motor";
import { SecurityClassBadge } from "./components/SecurityClass";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  viewerFor,
  viewerLabel,
  viewerPath,
  type EffectiveAttributeDto,
  type FileDto,
  type FolderDto,
} from "@sitekeep/shared";
import { useLabel } from "../../i18n";
import { Icon } from "../../shared/ui/Icon";

/** Editable description shared by file and folder rows. */
export function DescriptionCell({
  value,
  canEdit,
  onSave,
}: {
  value: string | null;
  canEdit: boolean;
  onSave(description: string | null): Promise<void>;
}) {
  const { t } = useTranslation(["documents", "common"]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  useEffect(() => setPending(undefined), [value]);
  const shown = pending !== undefined ? pending : value;
  const cancelled = useRef(false);

  async function save() {
    const next = draft.trim() || null;
    setEditing(false);
    if (cancelled.current || next === (shown || null)) return;
    setPending(next);
    setError(null);
    try {
      await onSave(next);
    } catch (e) {
      setPending(undefined);
      setError((e as Error).message);
    }
  }

  if (editing)
    return (
      <div className="desc-edit">
        <input
          autoFocus
          value={draft}
          maxLength={500}
          placeholder={t("description.placeholder")}
          aria-label={t("common:fields.description")}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
      </div>
    );

  return (
    <div className={`desc-cell${canEdit ? " editable" : ""}`}>
      <span
        className={error ? "desc-text error" : shown ? "desc-text" : "desc-text muted"}
        title={error ? t("description.errors.saveFailedWith", { error }) : (shown ?? undefined)}
      >
        {error ? t("description.errors.saveFailed") : shown || (canEdit ? "" : "—")}
      </span>
      {canEdit && (
        <button
          type="button"
          className="ghost icon-button desc-pen"
          title={t("description.edit")}
          aria-label={t("description.edit")}
          onClick={() => {
            setDraft(shown ?? "");
            setError(null);
            cancelled.current = false;
            setEditing(true);
          }}
        >
          <Icon name="pen" size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * Cells of a row that fills only some columns (folders, planned folders): the given cells in their
 * column's place, and one empty cell spanning each run of the other columns.
 */
export function spanCells(keys: readonly string[], cells: Partial<Record<string, ReactNode>>): ReactNode[] {
  const out: ReactNode[] = [];
  let blank = 0;
  const flush = (at: number) => {
    if (blank) out.push(<td key={`blank-${at}`} colSpan={blank} />);
    blank = 0;
  };
  keys.forEach((k, i) => {
    if (cells[k] === undefined) blank++;
    else {
      flush(i);
      out.push(cells[k]);
    }
  });
  flush(keys.length);
  return out;
}

export function FolderRow({
  folder,
  keys,
  checked,
  onToggle,
  onOpen,
  canEdit,
  onSaveDescription,
}: {
  folder: FolderDto;
  /** The table's columns in order, "check" and "name" first. */
  keys: readonly string[];
  checked: boolean;
  onToggle(): void;
  onOpen(): void;
  canEdit: boolean;
  onSaveDescription(description: string | null): Promise<void>;
}) {
  const { t } = useTranslation(["documents", "common"]);
  const label = useLabel();
  // Only the description, version and status columns hold something for a folder.
  return (
    <tr className="clickable" data-tour-folder-id={folder.id} onClick={onOpen}>
      <td className="sticky-col sticky-check" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" style={{ width: "auto" }} aria-label={t("selectItem", { name: folder.name })} checked={checked} onChange={onToggle} />
      </td>
      <td className="sticky-col sticky-name">
        <span className="name-cell">
          <span className="name-icon">
            <Icon name="folder" size={18} />
          </span>
          <span className="name-text">{folder.name}</span>
        </span>
      </td>
      {spanCells(keys.slice(2), {
        description: (
          <td key="description" onClick={(e) => e.stopPropagation()}>
            <DescriptionCell value={folder.description ?? null} canEdit={canEdit} onSave={onSaveDescription} />
          </td>
        ),
        version: (
          <td key="version" className="muted">
            --
          </td>
        ),
        status: (
          <td key="status">
            {folder.state && <span className="badge info">{folder.stateLabel ?? label("folderState", folder.state)}</span>}{" "}
            <SecurityClassBadge item={folder} />
          </td>
        ),
      })}
    </tr>
  );
}

/** One filter cell of a shown column (doc-columns.ts): a text box, a value list, or nothing. */
export interface FilterColumn {
  key: string;
  filterKey: string;
  kind?: "text" | "list";
  options?: { value: string; label: string }[];
}

/** Second header row: browser-side filters of the name and of every shown column that has one. */
export function FilterRow({
  columns,
  filters,
  onChange,
}: {
  columns: readonly FilterColumn[];
  filters: Record<string, string>;
  onChange(f: Record<string, string>): void;
}) {
  const { t } = useTranslation(["documents", "common"]);
  const set = (k: string, v: string) => onChange({ ...filters, [k]: v });
  const any = Object.values(filters).some(Boolean);
  const clear = any ? (
    <button className="small ghost" onClick={() => onChange({})}>
      {t("common:actions.clear")}
    </button>
  ) : null;
  return (
    <tr>
      <th className="filter-cell sticky-col sticky-check">{columns.length ? null : clear}</th>
      <th className="filter-cell sticky-col sticky-name">
        <input placeholder={t("filters.nameContains")} value={filters.__name ?? ""} onChange={(e) => set("__name", e.target.value)} />
      </th>
      {columns.map((c, i) => (
        <th key={c.key} className="filter-cell" data-filter={c.key}>
          {c.kind === "list" ? (
            <select aria-label={t("filters.contains")} value={filters[c.filterKey] ?? ""} onChange={(e) => set(c.filterKey, e.target.value)}>
              <option value="">{t("common:status.all")}</option>
              {(c.options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : c.kind === "text" ? (
            <input
              placeholder={c.key === "description" ? t("filters.descriptionContains") : t("filters.contains")}
              value={filters[c.filterKey] ?? ""}
              onChange={(e) => set(c.filterKey, e.target.value)}
            />
          ) : i === columns.length - 1 ? (
            clear
          ) : null}
        </th>
      ))}
    </tr>
  );
}

/** Phone equivalent of the table's filter row. */
export function PhoneFilters({
  defs,
  filters,
  onChange,
}: {
  defs: EffectiveAttributeDto[];
  filters: Record<string, string>;
  onChange(f: Record<string, string>): void;
}) {
  const { t } = useTranslation(["documents", "common"]);
  const set = (k: string, v: string) => onChange({ ...filters, [k]: v });
  return (
    <div className="docs-phone-filters">
      <label>
        {t("common:fields.name")}
        <input placeholder={t("filters.nameContains")} value={filters.__name ?? ""} onChange={(e) => set("__name", e.target.value)} />
      </label>
      {defs.map((d) => (
        <label key={d.id}>
          {d.name}
          {d.type === "list" ? (
            <select value={filters[d.name] ?? ""} onChange={(e) => set(d.name, e.target.value)}>
              <option value="">{t("common:status.all")}</option>
              {d.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input placeholder={t("filters.contains")} value={filters[d.name] ?? ""} onChange={(e) => set(d.name, e.target.value)} />
          )}
        </label>
      ))}
      {Object.values(filters).some(Boolean) && (
        <button className="small ghost" onClick={() => onChange({})}>
          {t("common:actions.clear")}
        </button>
      )}
    </div>
  );
}

/**
 * Conversion status of a file. `showOpen` (phone cards): a non-model file shows an "Aç" link; the desktop
 * table keeps the Durum column for status only and offers "Aç" in the row menu.
 */
export function DerivativeBadge({ file, projectId, showOpen = true }: { file: FileDto; projectId: string; showOpen?: boolean }) {
  const { t, i18n } = useTranslation(["documents", "common"]);
  const status = file.latest.derivativeStatus;
  const kind = viewerFor(file.name).kind;
  if (kind !== "ifc" && kind !== "none" && !showOpen) return null;
  if (kind !== "ifc" && kind !== "none")
    return (
      <Link
        to={viewerPath(projectId, file.name, file.latest.id)}
        onClick={(e) => e.stopPropagation()}
        className="badge info"
        title={t("derivative.openAs", { kind: viewerLabel(kind, i18n.language) })}
      >
        {t("common:actions.open")}
      </Link>
    );
  if (status === "none") return null;
  if (status === "ready")
    return (
      <Link
        to={ifcViewerPath(projectId, file.latest.id, file.folderId)}
        onClick={(e) => e.stopPropagation()}
        className="badge ok"
        title={t("derivative.actions.openModel")}
        data-tour="open-model"
        data-tour-version={file.latest.id}
      >
        {showOpen ? t("derivative.actions.openModel") : t("derivative.status.ready")}
      </Link>
    );
  if (status === "failed")
    return (
      <span className="badge danger" title={file.latest.derivativeError ?? ""}>
        {t("derivative.status.failed")}
      </span>
    );
  // Waiting in the job queue ("pending", also while an automatic retry waits: its note is the tooltip) or converting now.
  if (status === "pending")
    return (
      <span className="badge" title={file.latest.derivativeError ?? ""} data-testid="derivative-queued">
        {t("derivative.status.pending")}
      </span>
    );
  return <span className="badge warn">{t("derivative.status.processing")}</span>;
}

export function iconFor(ext: string): string {
  // IFC and the formats a module converts to it (Connect: .rvt) open in the model viewer.
  if (ext === "ifc" || viewerFor(`x.${ext}`).kind === "ifc") return "🧊";
  if (ext === "pdf") return "📕";
  if (["dwg", "dxf"].includes(ext)) return "📐";
  if (["rvt", "nwd", "nwc"].includes(ext)) return "🏗";
  if (["png", "jpg", "jpeg"].includes(ext)) return "🖼";
  const kind = viewerFor(`x.${ext}`).kind;
  if (kind === "sheet") return "📊";
  if (kind === "document") return "📝";
  if (kind === "slides") return "📽";
  if (kind === "image") return "🖼";
  if (kind === "video" || kind === "audio") return "🎞";
  if (kind === "email") return "✉";
  return "📄";
}
