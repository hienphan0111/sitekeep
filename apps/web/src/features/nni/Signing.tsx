import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../../shared/ui/Dialog";

async function makeStamp(label: string, version: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 672;
  canvas.height = 240;
  const ctx = canvas.getContext("2d")!;
  const icon = new Image();
  icon.src = "/icons/icon-192.png";
  await icon.decode();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 672, 240);
  ctx.strokeStyle = "#086966";
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 664, 232);
  ctx.drawImage(icon, 24, 30, 152, 152);
  ctx.fillStyle = "#082449";
  ctx.font = "bold 38px Arial";
  ctx.fillText("NNI-CDE  ·  V" + version, 197, 65, 450);
  ctx.fillStyle = "#086966";
  ctx.fillText(label, 197, 127, 450);
  ctx.fillStyle = "#082449";
  ctx.font = "26px Arial";
  ctx.fillText(new Date().toISOString(), 197, 186);
  const blob = await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject()));
  return new Uint8Array(await blob.arrayBuffer());
}

export function Signing({ url, name, version }: { url: string; name: string; version: number }) {
  const { t } = useTranslation("works", { keyPrefix: "nni" });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  function close() {
    current.current?.abort();
    setOpen(false);
  }
  async function sign(form: HTMLFormElement) {
    if (busy) return;
    const controller = new AbortController();
    current.current = controller;
    const fields = new FormData(form);
    const file = fields.get("certificate") as File;
    setBusy(true);
    setError("");
    let cert: Uint8Array | undefined;
    try {
      if (!window.isSecureContext || !file.size || file.size > 2 * 1024 * 1024) throw new Error();
      const { signCopy } = await import("./sign");
      controller.signal.throwIfAborted();
      const response = await fetch(url, { signal: controller.signal, cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error();
      const placement = fields.get("placement");
      const stamp = placement === "sheet" || placement === "corner"
        ? { image: await makeStamp(t("signed"), version), placement: placement as "sheet" | "corner" } : undefined;
      cert = new Uint8Array(await file.arrayBuffer());
      const result = await signCopy(new Uint8Array(await response.arrayBuffer()), cert, String(fields.get("password")), stamp);
      controller.signal.throwIfAborted();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([new Uint8Array(result)], { type: "application/pdf" }));
      link.download = name.replace(/\.pdf$/i, "") + "-signed.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setOpen(false);
    } catch (e) {
      if (!controller.signal.aborted) setError(t(e instanceof Error && e.message === "protected" ? "protected" : "failed"));
    } finally {
      current.current = null;
      cert?.fill(0);
      form.reset();
      setBusy(false);
    }
  }
  return <>
    <button disabled={busy} onClick={() => {setError(""); setOpen(true);}}>{t("sign")}</button>
    {open && <Dialog title={t("sign")} onClose={close}>
      <form className="stack" onSubmit={e => { e.preventDefault(); void sign(e.currentTarget); }}>
        <strong>{name} · V{version}</strong>
        <p className="muted">{t("local")}</p>
        <label>{t("credential")}<input type="file" accept=".p12,.pfx" name="certificate" required disabled={busy} /></label>
        <label>{t("password")}<input type="password" name="password" autoComplete="off" disabled={busy} /></label>
        <label>{t("stamp")}<select name="placement" disabled={busy}>
          {(["sheet","corner","invisible"] as const).map(p => <option key={p} value={p}>{t(p)}</option>)}
        </select></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? "…" : t("signNow")}</button>
      </form>
    </Dialog>}
  </>;
}
