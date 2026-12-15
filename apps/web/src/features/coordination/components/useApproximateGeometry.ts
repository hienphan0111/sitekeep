/**
 * Elements of the open models that their converter drew only approximately (Revit through Connect; server
 * model/geometry.ts): handed to the viewer (`ViewerEngine.setApproximate`), which offers "Yaklaşık geometri:
 * Göster / Vurgula / Gizle" in the visibility panel and names the reason in the properties panel. IFC uploads have
 * none. A model whose index is still being built is asked again the next time it is opened.
 */
import { useEffect, useRef } from "react";
import type { ViewerEngine } from "@sitekeephq/bim-viewer";
import type { ModelGeometryDto } from "@sitekeep/shared";
import { get } from "../../../shared/api/client";

export function useApproximateGeometry(projectId: string, engine: ViewerEngine | null, loaded: string[]): void {
  // Version ids asked for (or being asked) while open.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!engine) return;
    for (const id of [...asked.current]) {
      if (loaded.includes(id)) continue;
      asked.current.delete(id);
      engine.setApproximate(id, null);
    }
    for (const id of loaded) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      get<ModelGeometryDto>(`/projects/${projectId}/versions/${id}/geometry`).then(
        (r) => {
          if (asked.current.has(id) && Object.keys(r.elements).length) engine.setApproximate(id, r.elements);
        },
        // Without the marks the model is shown as it is drawn.
        () => asked.current.delete(id),
      );
    }
  }, [projectId, engine, loaded]);
  useEffect(() => () => asked.current.clear(), [engine]);
}
