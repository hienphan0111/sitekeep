/**
 * In-app feedback ("Geri bildirim", docs/features/FEEDBACK.md): a slim button on the right edge of every
 * signed-in page (phones: the account menu entry instead) slides a panel in from the right. The person
 * picks "Sorun" or "Öneri", a category, writes a title (optional) and a description, adds images (picked,
 * pasted, dropped, or a screenshot of the page) and sees the context that goes with it. After sending:
 * a thank-you and the panel closes. Feedback is collected for the team only; the sender gets no list
 * and no replies. Also opened from the Help panel and the `B` key.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_KINDS,
  FEEDBACK_MAX_ATTACHMENT_BYTES,
  FEEDBACK_MAX_MESSAGE,
  FEEDBACK_MAX_TITLE,
  defaultFeedbackCategory,
} from "@sitekeep/shared";
import { feedbackApi } from "../../shared/api/api-feedback";
import { aboutApi } from "../../shared/api/api-about";
import { api } from "../../shared/api/api";
import { Icon } from "../../shared/ui/Icon";
import { showToast } from "../../shared/ui/Toast";
import { captureScreenshot } from "../../shared/lib/screenshot";
import { pagePattern } from "../../shared/lib/usage";
import { formatSize } from "../../shared/lib/format";
import {
  buildContext,
  buildRequest,
  canSend,
  dataUrlBytes,
  imageProblem,
  isViewerPage,
  withImage,
  newDraft,
  pastedName,
  projectIdOf,
  rightPanelsWidth,
  type Draft,
  type PendingImage,
} from "../../features/feedback/feedback-logic";
import "./feedback.css";

const EVENT = "sitekeep:feedback";

/** Opens the panel (the account menu, the help panel). */
export function openFeedback(): void {
  window.dispatchEvent(new Event(EVENT));
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true'], .cm-editor");
}

/** Another dialog, a tour or a menu overlay is open (the feedback panel itself does not count). */
function modalOpen(): boolean {
  return !!document.querySelector(".overlay, [role=dialog][aria-modal=true]:not(.fb-panel), .page-tour-bubble, .tour");
}

let appVersion: Promise<string | null> | null = null;
function loadAppVersion(): Promise<string | null> {
  appVersion ??= aboutApi.appInfo().then(
    (i) => i.label ?? i.version,
    () => null,
  );
  return appVersion;
}

function readFile(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

let nextKey = 1;

export function FeedbackHost() {
  const { t } = useTranslation("shell");
  const [open, setOpen] = useState(false);
  // The draft survives closing the panel until it is sent.
  const [draft, setDraft] = useState<Draft>(() => newDraft("problem"));
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(EVENT, onOpen);
    return () => window.removeEventListener(EVENT, onOpen);
  }, []);

  // `B` (Geri Bildirim) toggles the panel when no field has focus and no dialog is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || typing(e.target)) return;
      if (e.key.toLowerCase() !== "b" || modalOpen()) return;
      e.preventDefault();
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {!open && <FeedbackTab onOpen={() => setOpen(true)} />}
      {open && (
        <FeedbackPanel
          draft={draft}
          setDraft={setDraft}
          onClose={close}
          onSent={() => {
            setDraft(newDraft("problem"));
            setOpen(false);
            showToast({ message: t("feedback.sent"), tone: "ok" });
          }}
        />
      )}
    </>
  );
}

/**
 * The edge button. On the model viewer it sits lower and to the left of the viewer's right panels, so it
 * never covers them.
 */
function FeedbackTab({ onOpen }: { onOpen(): void }) {
  const { t } = useTranslation("shell");
  const location = useLocation();
  const viewer = isViewerPage(location.pathname);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    setOffset(0);
    if (!viewer) return;
    const measure = () => setOffset(rightPanelsWidth(document, window.innerWidth));
    measure();
    const timer = setInterval(measure, 700);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", measure);
    };
  }, [viewer]);
  return (
    <button
      type="button"
      className={`fb-tab${viewer ? " fb-tab-viewer" : ""}`}
      style={offset ? { right: offset } : undefined}
      onClick={onOpen}
      data-testid="feedback-tab"
      data-no-screenshot
      aria-haspopup="dialog"
      title={t("feedback.tabTitle")}
    >
      <Icon name="mail" />
      <span className="fb-tab-text">{t("feedback.tab")}</span>
    </button>
  );
}

function FeedbackPanel({ draft, setDraft, onClose, onSent }: { draft: Draft; setDraft(d: Draft): void; onClose(): void; onSent(): void }) {
  const { t } = useTranslation("shell");
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || modalOpen()) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <>
      <div className="fb-backdrop" onMouseDown={onClose} data-no-screenshot aria-hidden="true" />
      <aside ref={panel} className="fb-panel" role="dialog" aria-modal="true" aria-label={t("feedback.title")} data-testid="feedback-panel" data-no-screenshot>
        <div className="fb-head">
          <div className="fb-head-text">
            <h2>{t("feedback.title")}</h2>
            <p className="fb-sub">{t("feedback.subtitle")}</p>
          </div>
          <button type="button" className="fb-icon-btn" aria-label={t("feedback.close")} onClick={onClose}>
            ✕
          </button>
        </div>
        <FormView draft={draft} setDraft={setDraft} onCancel={onClose} onSent={onSent} />
      </aside>
    </>
  );
}

function FormView({ draft, setDraft, onCancel, onSent }: { draft: Draft; setDraft(d: Draft): void; onCancel(): void; onSent(): void }) {
  const { t, i18n } = useTranslation("shell");
  const location = useLocation();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const projectId = projectIdOf(location.pathname);
  const latest = useRef(draft);
  latest.current = draft;

  useEffect(() => void loadAppVersion().then(setVersion), []);
  useEffect(() => {
    setProjectName(null);
    if (!projectId) return;
    let alive = true;
    api.project(projectId).then(
      (p) => alive && setProjectName(`${p.code} — ${p.name}`),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [projectId]);

  const context = useMemo(
    () =>
      buildContext({
        pathname: location.pathname,
        userAgent: navigator.userAgent,
        language: i18n.language,
        screen: { width: window.screen.width, height: window.screen.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        appVersion: version,
      }),
    [location.pathname, i18n.language, version],
  );

  const update = (patch: Partial<Draft>) => setDraft({ ...latest.current, ...patch });

  /** One image per record: the first of the files, replacing the one there was (a screenshot too). */
  async function addFiles(files: File[], fromPaste = false) {
    setError(null);
    const f = files[0];
    if (!f) return;
    const problem = imageProblem(f);
    if (problem) return setError(t(`feedback.form.imageProblem.${problem}`, { mb: FEEDBACK_MAX_ATTACHMENT_BYTES / 1024 / 1024 }));
    const dataUrl = await readFile(f);
    const name = fromPaste || !f.name || f.name === "image.png" ? pastedName(f.type) : f.name;
    update({ images: withImage(latest.current.images, { key: `i${nextKey++}`, name, type: f.type, size: f.size, dataUrl, screenshot: false }) });
  }

  async function addScreenshot() {
    setError(null);
    setShooting(true);
    try {
      const shot = await captureScreenshot();
      if (!shot) return setError(t("feedback.form.noScreenshot"));
      const size = dataUrlBytes(shot);
      const problem = imageProblem({ type: "image/jpeg", size });
      if (problem) return setError(t(`feedback.form.imageProblem.${problem}`, { mb: FEEDBACK_MAX_ATTACHMENT_BYTES / 1024 / 1024 }));
      const img: PendingImage = { key: `i${nextKey++}`, name: "screenshot.jpg", type: "image/jpeg", size, dataUrl: shot, screenshot: true };
      update({ images: withImage(latest.current.images, img) });
    } finally {
      setShooting(false);
    }
  }

  function onPaste(e: ClipboardEvent) {
    const images = [...e.clipboardData.items].filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (!images.length) return;
    e.preventDefault();
    void addFiles(images, true);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void addFiles([...e.dataTransfer.files]);
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await feedbackApi.send(buildRequest(draft, pagePattern(location.pathname), projectId, context));
      onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const hasShot = draft.images.some((i) => i.screenshot);
  const contextRows: [string, ReactNode][] = [
    [t("feedback.context.page"), <code key="p">{context.path}</code>],
    ...(projectId ? ([[t("feedback.context.project"), projectName ?? "…"]] as [string, ReactNode][]) : []),
    [t("feedback.context.version"), version ?? t("feedback.context.devBuild")],
    [t("feedback.context.browser"), [context.browser, context.os].filter(Boolean).join(" · ") || "—"],
    [t("feedback.context.language"), context.language ?? "—"],
    [t("feedback.context.screen"), context.screen ?? "—"],
  ];

  return (
    <>
      <div
        className="fb-body"
        onPaste={onPaste}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <div className="fb-form">
          <div className="fb-seg" role="group" aria-label={t("feedback.form.kind")}>
            {FEEDBACK_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={draft.kind === k} onClick={() => update({ kind: k, category: draft.kind === k ? draft.category : defaultFeedbackCategory(k) })}>
                {t(`feedback.kinds.${k}.title`)}
              </button>
            ))}
          </div>
          <div>
            <span className="fb-label" id="fb-category-label">
              {t("feedback.form.category")}
            </span>
            <div className="fb-chips" role="radiogroup" aria-labelledby="fb-category-label">
              {FEEDBACK_CATEGORIES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={draft.category === c} className="fb-chip" onClick={() => update({ category: c })}>
                  {t(`feedback.categories.${c}`)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="fb-label" htmlFor="fb-title">
              {t("feedback.form.title")}
              <span className="fb-optional">{t("feedback.form.optional")}</span>
            </label>
            <input id="fb-title" maxLength={FEEDBACK_MAX_TITLE} value={draft.title} placeholder={t(`feedback.kinds.${draft.kind}.titlePlaceholder`)} onChange={(e) => update({ title: e.target.value })} />
          </div>
          <div>
            <label className="fb-label" htmlFor="fb-message">
              {t("feedback.form.message")}
            </label>
            <textarea
              id="fb-message"
              autoFocus
              rows={6}
              maxLength={FEEDBACK_MAX_MESSAGE}
              value={draft.message}
              placeholder={t(`feedback.kinds.${draft.kind}.messagePlaceholder`)}
              onChange={(e) => update({ message: e.target.value })}
            />
            {draft.message.length > FEEDBACK_MAX_MESSAGE * 0.8 && <div className="fb-count">{FEEDBACK_MAX_MESSAGE - draft.message.length}</div>}
          </div>
          <div>
            <span className="fb-label">
              {t("feedback.form.images")}
              <span className="fb-optional">{t("feedback.form.optional")}</span>
            </span>
            <div
              className={`fb-drop${over ? " over" : ""}`}
              role="button"
              tabIndex={0}
              onClick={() => file.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  file.current?.click();
                }
              }}
              data-testid="feedback-drop"
            >
              <Icon name="upload" />
              <span>
                <strong>{t("feedback.form.pick")}</strong> {t("feedback.form.dropOrPaste")}
                <span className="fb-drop-hint">{t("feedback.form.imageLimits", { mb: FEEDBACK_MAX_ATTACHMENT_BYTES / 1024 / 1024 })}</span>
              </span>
            </div>
            <input
              ref={file}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              data-testid="feedback-file"
              onChange={(e) => {
                void addFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            {!hasShot && (
              <button type="button" className="ghost small fb-shot-btn" disabled={shooting} onClick={() => void addScreenshot()} data-testid="feedback-screenshot">
                <Icon name="camera" />
                {shooting ? t("feedback.form.capturing") : draft.images.length ? t("feedback.form.screenshotInstead") : t("feedback.form.screenshot")}
              </button>
            )}
            {draft.images.length > 0 && (
              <div className="fb-thumbs" data-testid="feedback-thumbs">
                {draft.images.map((img) => (
                  <figure key={img.key} className="fb-thumb" title={`${img.name} · ${formatSize(img.size)}`}>
                    <img src={img.dataUrl} alt={img.name} />
                    {img.screenshot && <span className="fb-thumb-tag">{t("feedback.form.screenshotTag")}</span>}
                    <button
                      type="button"
                      className="fb-thumb-remove"
                      aria-label={t("feedback.form.remove", { name: img.name })}
                      onClick={() => update({ images: latest.current.images.filter((i) => i.key !== img.key) })}
                    >
                      ✕
                    </button>
                  </figure>
                ))}
              </div>
            )}
          </div>
          <details className="fb-context" open data-testid="feedback-context">
            <summary>
              <Icon name="info" />
              {t("feedback.context.title")}
            </summary>
            <dl>
              {contextRows.map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p>{t("feedback.context.never")}</p>
          </details>
          {error && (
            <p className="error" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="fb-foot">
        <button type="button" onClick={onCancel} disabled={busy}>
          {t("feedback.cancel")}
        </button>
        <span className="spacer" />
        <button type="button" className="primary" disabled={busy || !canSend(draft)} onClick={() => void send()} data-testid="feedback-send">
          {busy ? t("feedback.sending") : t("feedback.send")}
        </button>
      </div>
    </>
  );
}
