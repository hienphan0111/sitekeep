import { useEffect, useRef, useState } from "react";
import type { DocumentsColumnsDto } from "@sitekeep/shared";
import { documentsApi } from "./api";
import { resolveDocColumns } from "./doc-columns";

const CACHE_KEY = (projectId: string) => `docs.columns.${projectId}`;
/** Hidden columns chosen before #357 (DocsGrid's useColumnWidths kept them here and in users.prefs.documentsView). */
const LEGACY_HIDDEN_KEY = "docs.hiddenColumns";

type Cached = { own: string[] | null; projectDefault: string[] | null };

function readCache(projectId: string): Cached | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY(projectId)) ?? "null") as Cached | null;
    return v && typeof v === "object" ? { own: Array.isArray(v.own) ? v.own : null, projectDefault: Array.isArray(v.projectDefault) ? v.projectDefault : null } : null;
  } catch {
    return null;
  }
}

function writeCache(projectId: string, v: Cached) {
  try {
    localStorage.setItem(CACHE_KEY(projectId), JSON.stringify(v));
  } catch {
    // Private mode: the server copy still holds the choice.
  }
}

function readLegacyHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LEGACY_HIDDEN_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The shown columns of the Dokümanlar list, in order, for this member and project (#357): stored on the
 * server (users.prefs.documentsColumns), so the choice follows the member to another device; the project
 * default a project administrator saved applies until the member chooses. This browser keeps a copy so the
 * first listing already asks for the right data. The hidden columns of before #357 (this browser, else the
 * server's documentsView) are carried over once per project as the member's own choice.
 */
export function useDocColumns(projectId: string, builtin: string[], ready = true) {
  const [state, setState] = useState<Cached>(() => readCache(projectId) ?? { own: null, projectDefault: null });
  const [config, setConfig] = useState<DocumentsColumnsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const builtinRef = useRef(builtin);
  builtinRef.current = builtin;

  // A project change shows this browser's copy at once.
  useEffect(() => {
    setConfig(null);
    setState(readCache(projectId) ?? { own: null, projectDefault: null });
  }, [projectId]);

  // The server's copy once `ready` (after the first listing, so a large folder does not wait for it).
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    documentsApi.columnsConfig(projectId).then(
      async (c) => {
        if (!alive) return;
        setConfig(c);
        let next: Cached = { own: c.columns, projectDefault: c.projectDefault };
        if (!c.columns && !c.projectDefault) {
          // One-time carry-over of the choice made before #357.
          let hidden = readLegacyHidden();
          if (!hidden.length) hidden = (await documentsApi.viewPrefs().catch(() => null))?.hidden ?? [];
          if (!alive) return;
          if (hidden.length) {
            const keys = resolveDocColumns({ own: null, projectDefault: null, legacyHidden: hidden, builtin: builtinRef.current }).keys;
            next = { ...next, own: keys };
            documentsApi.saveColumns(projectId, keys).catch(() => undefined);
          }
        }
        setState(next);
        writeCache(projectId, next);
      },
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [projectId, ready]);

  useEffect(
    () => () => {
      if (pendingSave.current) clearTimeout(pendingSave.current);
    },
    [],
  );

  const resolved = resolveDocColumns({ own: state.own, projectDefault: state.projectDefault, builtin });

  /** The member's own choice: shown at once, stored after a short pause (several clicks, one request). */
  const setKeys = (keys: string[]) => {
    const next = { ...state, own: keys };
    setState(next);
    writeCache(projectId, next);
    if (pendingSave.current) clearTimeout(pendingSave.current);
    pendingSave.current = setTimeout(() => {
      pendingSave.current = null;
      documentsApi.saveColumns(projectId, keys).catch((e: Error) => setError(e.message));
    }, 500);
  };

  /** Forget the own choice: the project default (or the built-in one) applies again. */
  const reset = async () => {
    if (pendingSave.current) clearTimeout(pendingSave.current);
    pendingSave.current = null;
    const next = { ...state, own: null };
    setState(next);
    writeCache(projectId, next);
    await documentsApi.forgetColumns(projectId).catch((e: Error) => setError(e.message));
  };

  /** Project administrators: the shown columns become the project default. */
  const saveDefault = async () => {
    const keys = resolved.keys;
    await documentsApi.saveDefaultColumns(projectId, keys);
    const next = { ...state, projectDefault: keys };
    setState(next);
    writeCache(projectId, next);
  };

  const clearDefault = async () => {
    await documentsApi.clearDefaultColumns(projectId);
    const next = { ...state, projectDefault: null };
    setState(next);
    writeCache(projectId, next);
  };

  return {
    keys: resolved.keys,
    source: resolved.source,
    config,
    error,
    hasProjectDefault: !!state.projectDefault,
    canSetDefault: !!config?.canSetDefault,
    setKeys,
    reset,
    saveDefault,
    clearDefault,
  };
}
