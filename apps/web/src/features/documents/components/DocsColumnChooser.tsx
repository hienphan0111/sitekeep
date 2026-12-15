import { useEffect, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { foldTr } from "@sitekeep/shared";
import { Icon } from "../../../shared/ui/Icon";
import { DOC_COLUMN_GROUPS, moveDocColumn, toggleDocColumn, type DocColumn } from "../doc-columns";

/**
 * "Sütunlar" of the Dokümanlar list (#357): the shown columns in order (drag, or the arrow buttons, to move
 * one), then every column by group with a search box; reset to the project default, and for project
 * administrators "save as project default".
 */
export function DocsColumnChooser({
  columns,
  keys,
  onChange,
  onReset,
  onResetWidths,
  canSetDefault,
  hasProjectDefault,
  source,
  onSaveDefault,
  onClearDefault,
}: {
  /** Every column of this folder, in chooser order. */
  columns: readonly DocColumn[];
  /** Stored shown keys in order (may hold keys of other folders' columns). */
  keys: readonly string[];
  onChange(keys: string[]): void;
  onReset(): void;
  onResetWidths(): void;
  canSetDefault: boolean;
  hasProjectDefault: boolean;
  source: "own" | "project" | "legacy" | "builtin";
  onSaveDefault(): Promise<void>;
  onClearDefault(): Promise<void>;
}) {
  const { t } = useTranslation(["documents", "shell", "common"]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const shown = keys.filter((k) => byKey.has(k));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const move = (key: string, delta: -1 | 1) => {
    const i = shown.indexOf(key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= shown.length) return;
    // In front of the neighbour (up), or in front of the one after the neighbour (down).
    const before = delta < 0 ? shown[j]! : (shown[j + 1] ?? null);
    onChange(moveDocColumn(keys, key, before));
  };
  const onDrop = (e: DragEvent, before: string | null) => {
    e.preventDefault();
    const key = dragKey ?? e.dataTransfer.getData("text/plain");
    setDragKey(null);
    setOverKey(null);
    if (key && byKey.has(key)) onChange(moveDocColumn(keys, key, before));
  };

  const q = foldTr(query.trim());
  const matches = (c: DocColumn) => !q || foldTr(c.label).includes(q) || foldTr(t(`columnsChooser.groups.${c.group}`)).includes(q);
  const run = async (fn: () => Promise<void>, done: string) => {
    setNote(null);
    try {
      await fn();
      setNote(done);
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  return (
    <div className="column-chooser" ref={box}>
      <button
        type="button"
        className={open ? "active" : undefined}
        aria-haspopup="true"
        aria-expanded={open}
        data-testid="column-chooser"
        title={t("shell:columnChooser.hint")}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="columns" size={16} />
        <span className="column-chooser-label">{t("shell:columnChooser.button")}</span>
      </button>
      {open && (
        <div className="column-chooser-menu docs-column-chooser card" role="group" aria-label={t("shell:columnChooser.button")}>
          <input
            type="search"
            className="docs-column-search"
            placeholder={t("columnsChooser.search")}
            aria-label={t("columnsChooser.search")}
            value={query}
            data-testid="column-chooser-search"
            onChange={(e) => setQuery(e.target.value)}
          />
          {!q && (
            <section aria-label={t("columnsChooser.shown")}>
              <div className="docs-column-group">{t("columnsChooser.shown")}</div>
              <p className="muted small docs-column-hint">{t("columnsChooser.orderHint")}</p>
              <ol className="docs-column-order" data-testid="column-order" onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, null)}>
                {shown.map((k, i) => (
                  <li
                    key={k}
                    draggable
                    data-key={k}
                    className={`${dragKey === k ? "dragging" : ""}${overKey === k ? " drop-before" : ""}`}
                    onDragStart={(e) => {
                      setDragKey(k);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", k);
                    }}
                    onDragEnd={() => {
                      setDragKey(null);
                      setOverKey(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setOverKey(k);
                    }}
                    onDrop={(e) => {
                      e.stopPropagation();
                      onDrop(e, k);
                    }}
                  >
                    <span className="docs-column-grip" aria-hidden="true">
                      ⋮⋮
                    </span>
                    <span className="docs-column-name">{byKey.get(k)!.label}</span>
                    <button type="button" className="ghost small" disabled={i === 0} aria-label={t("columnsChooser.moveUp", { column: byKey.get(k)!.label })} onClick={() => move(k, -1)}>
                      ↑
                    </button>
                    <button
                      type="button"
                      className="ghost small"
                      disabled={i === shown.length - 1}
                      aria-label={t("columnsChooser.moveDown", { column: byKey.get(k)!.label })}
                      onClick={() => move(k, 1)}
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {DOC_COLUMN_GROUPS.map((g) => {
            const list = columns.filter((c) => c.group === g && matches(c));
            if (!list.length) return null;
            return (
              <section key={g} aria-label={t(`columnsChooser.groups.${g}`)} data-testid={`column-group-${g}`}>
                <div className="docs-column-group">{t(`columnsChooser.groups.${g}`)}</div>
                {list.map((c) => (
                  <label key={c.key} className="column-chooser-item" title={c.title}>
                    <input type="checkbox" style={{ width: "auto" }} checked={keys.includes(c.key)} onChange={(e) => onChange(toggleDocColumn(keys, c.key, e.target.checked))} />
                    <span>{c.label}</span>
                  </label>
                ))}
              </section>
            );
          })}
          {q && !columns.some(matches) && <p className="muted small">{t("columnsChooser.noMatch")}</p>}
          <div className="docs-column-actions">
            <button type="button" className="small ghost" disabled={source !== "own" && source !== "legacy"} onClick={onReset}>
              {hasProjectDefault ? t("columnsChooser.resetToProject") : t("columnsChooser.resetToBuiltin")}
            </button>
            <button type="button" className="small ghost" onClick={onResetWidths}>
              {t("columnsChooser.resetWidths")}
            </button>
            {canSetDefault && (
              <button type="button" className="small" data-testid="column-save-default" onClick={() => void run(onSaveDefault, t("columnsChooser.defaultSaved"))}>
                {t("columnsChooser.saveDefault")}
              </button>
            )}
            {canSetDefault && hasProjectDefault && (
              <button type="button" className="small ghost" onClick={() => void run(onClearDefault, t("columnsChooser.defaultCleared"))}>
                {t("columnsChooser.clearDefault")}
              </button>
            )}
          </div>
          {source === "project" && <p className="muted small">{t("columnsChooser.usingProjectDefault")}</p>}
          {note && (
            <p className="muted small" role="status">
              {note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
