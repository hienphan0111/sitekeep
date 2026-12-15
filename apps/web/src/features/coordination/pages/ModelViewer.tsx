/**
 * Model Görüntüleyici (/projects/:pid/viewer). With the Autodesk Viewer module (web capability `autodeskViewer.tab`,
 * installed and licensed) the page has two tabs: "IFC (OpenBIM)", the core's viewer, and "Autodesk", the module's
 * APS Viewer for SiteKeep files whose copy is in ACC (opened from Dokümanlar, "Autodesk'te aç"). Without the module it
 * is the IFC viewer alone, exactly as before.
 *
 * On a desktop the tab left behind stays mounted but hidden, so going back shows its model at once with the camera,
 * selection and open panels as they were: the IFC viewer is paused (no frames, no GPU work, no shortcuts), the
 * Autodesk frame is only hidden (its protocol has no pause; the APS Viewer draws only when its view changes). Only
 * the tab in front draws. The hidden one is let go (unmounted: the IFC engine is disposed, the frame with its WebGL
 * context goes away) after ten minutes, for a very large model, on memory pressure or a lost WebGL context
 * (model-motor.ts keepHiddenViewer); it then loads again on return, as before. On a phone only the open tab is
 * mounted (as before; the browser cache makes the reload faster). Each tab keeps its cheap state in the address
 * (`v=…` of the IFC viewer, `file=…&version=…` of the Autodesk tab), so a reload reopens what was open.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import type { ViewerEngine } from "@sitekeephq/bim-viewer";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../../app/context/auth";
import { useProject } from "../../../app/context/project";
import { webCapability } from "../../../sdk/capabilities";
import { usePhoneWidth } from "../../../shared/ui/RecordCards";
import {
  KEEP_CHECK_MS,
  KEEP_HIDDEN_MS,
  MOTORS,
  MOTOR_PARAM,
  chooseMotor,
  heapUsage,
  isMotor,
  keepHiddenViewer,
  motorSearch,
  readRememberedMotor,
  rememberMotor,
  type Motor,
} from "../model-motor";
import { ViewerPage } from "./Viewer";

export function ModelViewerPage() {
  // The installed modules never change while the app runs.
  const autodesk = webCapability("autodeskViewer.tab");
  if (!autodesk) return <ViewerPage />;
  return <ModelViewerTabs AutodeskTab={autodesk.ViewerTab} />;
}

function ModelViewerTabs({ AutodeskTab }: { AutodeskTab: ComponentType<{ projectId: string }> }) {
  const { t } = useTranslation("coordination");
  const userId = useAuth().user?.id;
  const project = useProject();
  const [params] = useSearchParams();
  // Read on every render: the menu link (no `motor`) reopens the tab chosen last, also while the page stays mounted.
  const motor = chooseMotor(params, readRememberedMotor(userId), true);
  const asked = params.get(MOTOR_PARAM);

  // A link with ?motor=… (the file drawer, a bookmark) counts as a choice too.
  useEffect(() => {
    if (isMotor(asked)) rememberMotor(userId, asked);
  }, [asked, userId]);

  const mounted = useKeptMotors(motor);
  const ifcEngine = useRef<ViewerEngine | null>(null);
  const onIfcEngine = useCallback((e: ViewerEngine | null) => {
    ifcEngine.current = e;
  }, []);

  return (
    <div className="model-motors">
      <nav className="tabs model-motor-tabs" role="tablist" aria-label={t("viewer.motor.label")} data-tour="viewer-motor">
        {MOTORS.map((m) => (
          <Link
            key={m}
            role="tab"
            aria-selected={m === motor}
            className={m === motor ? "active" : undefined}
            to={{ search: motorSearch(params, m) }}
            onClick={() => rememberMotor(userId, m)}
            data-testid={`viewer-motor-${m}`}
          >
            {t(`viewer.motor.${m}`)}
          </Link>
        ))}
      </nav>
      <div className="model-motor-body" role="tabpanel">
        {mounted.list.includes("ifc") && (
          <MotorPane motor="ifc" front={motor === "ifc"}>
            <ViewerPage hidden={motor !== "ifc"} onEngine={onIfcEngine} />
          </MotorPane>
        )}
        {mounted.list.includes("autodesk") && (
          <MotorPane motor="autodesk" front={motor === "autodesk"}>
            <AutodeskTab projectId={project.id} />
          </MotorPane>
        )}
        <KeepWatch motor={motor} mounted={mounted} ifcEngine={ifcEngine} />
      </div>
    </div>
  );
}

/** One tab's viewer; behind the other tab it is hidden (kept in place, no layout change, unreachable). */
function MotorPane({ motor, front, children }: { motor: Motor; front: boolean; children: ReactNode }) {
  return (
    <div
      className={front ? "model-motor-pane" : "model-motor-pane is-behind"}
      data-motor-pane={motor}
      aria-hidden={front ? undefined : true}
      // React 18 passes `inert` through as a plain attribute: "" sets it.
      {...(front ? {} : { inert: "" })}
    >
      {children}
    </div>
  );
}

interface KeptMotors {
  list: Motor[];
  /** When each tab went behind (ms, Date.now()). */
  behindSince: Partial<Record<Motor, number>>;
  letGo(m: Motor): void;
}

/** The tabs mounted now: the open one, and on a desktop the one left behind until it is let go. */
function useKeptMotors(motor: Motor): KeptMotors {
  const phone = usePhoneWidth();
  const [kept, setKept] = useState<Motor[]>([motor]);
  const behindSince = useRef<Partial<Record<Motor, number>>>({});
  const previous = useRef(motor);
  if (previous.current !== motor) {
    behindSince.current[previous.current] = Date.now();
    delete behindSince.current[motor];
    previous.current = motor;
  }
  useEffect(() => {
    setKept((cur) => {
      const next = phone ? [motor] : cur.includes(motor) ? cur : [...cur, motor];
      return next.length === cur.length && next.every((m, i) => m === cur[i]) ? cur : next;
    });
  }, [motor, phone]);
  const letGo = useCallback((m: Motor) => {
    delete behindSince.current[m];
    setKept((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : cur));
  }, []);
  const list = phone ? [motor] : kept.includes(motor) ? kept : [...kept, motor];
  return { list, behindSince: behindSince.current, letGo };
}

/**
 * Lets the hidden tab's viewer go when keeping it costs too much (model-motor.ts keepHiddenViewer): looked at when it
 * goes behind, every KEEP_CHECK_MS while it is there, at the time limit and when its WebGL context is lost.
 */
function KeepWatch({ motor, mounted, ifcEngine }: { motor: Motor; mounted: KeptMotors; ifcEngine: RefObject<ViewerEngine | null> }) {
  const phone = usePhoneWidth();
  const behind = mounted.list.filter((m) => m !== motor);
  const key = behind.join(",");
  const { letGo, behindSince } = mounted;
  useEffect(() => {
    if (!behind.length) return;
    // Browser tests shorten the time limit (window.__skKeepHiddenMs).
    const testMs = navigator.webdriver ? (window as unknown as { __skKeepHiddenMs?: number }).__skKeepHiddenMs : undefined;
    const limit = typeof testMs === "number" ? testMs : KEEP_HIDDEN_MS;
    let lost = false;
    const check = () => {
      for (const m of behind) {
        const engine = m === "ifc" ? ifcEngine.current : null;
        const verdict = keepHiddenViewer(
          {
            phone,
            hiddenForMs: Date.now() - (behindSince[m] ?? Date.now()),
            triangles: engine ? engine.triangleCount() : null,
            heap: heapUsage(),
            contextLost: m === "ifc" && lost,
          },
          limit,
        );
        if (!verdict.keep) letGo(m);
      }
    };
    check();
    const canvas = behind.includes("ifc") ? ifcEngine.current?.world.renderer?.three.domElement : null;
    const onLost = () => {
      lost = true;
      check();
    };
    canvas?.addEventListener("webglcontextlost", onLost);
    const every = setInterval(check, Math.min(KEEP_CHECK_MS, Math.max(limit, 50)));
    const atLimit = setTimeout(check, limit + 10);
    return () => {
      canvas?.removeEventListener("webglcontextlost", onLost);
      clearInterval(every);
      clearTimeout(atLimit);
    };
    // `behind` is keyed by its join; the rest are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, phone, letGo]);
  return null;
}
