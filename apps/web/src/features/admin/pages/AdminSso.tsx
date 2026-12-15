/**
 * Administration → Sign-in Security (docs/features/SSO.md): SAML 2.0 identity providers and the
 * single sign-on domain rules (an e-mail domain → its provider, optionally required).
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SAML_DEFAULTS, type CompanyDto, type SamlProviderDto, type SamlProviderInput, type SsoDomainDto, type SsoProviderRef } from "@sitekeep/shared";
import { api } from "../../../shared/api/api";
import { ssoApi } from "../../../shared/api/api-sso";
import { useLoad } from "../../../app/context/project";
import { useAsk } from "../../../shared/ui/Ask";
import { Dialog } from "../../../shared/ui/Dialog";
import { LoadingIndicator } from "../../../shared/ui/LoadingIndicator";

const ID_EXAMPLE = "contoso-saml"; // i18n-ok: example identifier (URL slug), same in every language
const DOMAINS_EXAMPLE = "contoso.com, contoso.com.tr"; // i18n-ok: example domain names
const DOMAIN_EXAMPLE = "contoso.com"; // i18n-ok: example domain name
const METADATA_EXAMPLE = "<EntityDescriptor …>"; // i18n-ok: XML element name
/** Certificates that expire within this many days are flagged. */
const EXPIRY_WARN_DAYS = 30;

/** Expiry dates of a provider's certificates, the soonest first, flagged when expired or close. */
function CertificateExpiries({ dates }: { dates: (string | null)[] }) {
  const { t, i18n } = useTranslation(["admin"]);
  if (!dates.length) return null;
  const now = Date.now();
  return (
    <div className="small" data-testid="saml-cert-expiry">
      {[...dates]
        .sort((a, b) => (a ?? "").localeCompare(b ?? ""))
        .map((d, i) => {
          if (!d) return <div key={i} className="error-text">{t("saml.certificate.unreadable")}</div>;
          const at = new Date(d);
          const days = Math.floor((at.getTime() - now) / 86_400_000);
          const date = at.toLocaleDateString(i18n.language);
          return (
            <div key={i} className={days < 0 ? "error-text" : days < EXPIRY_WARN_DAYS ? "warn-text" : "muted"}>
              {days < 0 ? t("saml.certificate.expired", { date }) : t("saml.certificate.expires", { date })}
            </div>
          );
        })}
    </div>
  );
}

export function AdminSamlSection({ onChanged }: { onChanged?(): void }) {
  const { t } = useTranslation(["admin", "common"]);
  const { data, reload } = useLoad(() => ssoApi.samlList(), []);
  const { data: companies } = useLoad(() => api.companies(), []);
  const { confirm } = useAsk();
  const [editing, setEditing] = useState<SamlProviderDto | "new" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function act(fn: () => Promise<unknown>, done?: string) {
    setMsg(null);
    try {
      await fn();
      if (done) setMsg({ ok: true, text: done });
      reload();
      onChanged?.();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <div className="card" data-testid="admin-saml">
      <div className="row wrap" style={{ gap: 12 }}>
        <div style={{ flex: "1 1 280px" }}>
          <h2 style={{ margin: 0 }}>{t("saml.title")}</h2>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            {t("saml.description")}
          </p>
        </div>
        <button className="primary" onClick={() => setEditing("new")}>
          {t("saml.actions.add")}
        </button>
      </div>
      {data?.some((p) => p.spUrlsFromRequest) && (
        <p className="notice small" role="status" data-testid="saml-public-url-warning">
          {t("saml.publicUrlWarning")}
        </p>
      )}
      {!data ? (
        <LoadingIndicator />
      ) : (
        <table style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>{t("saml.columns.provider")}</th>
              <th>{t("saml.columns.entityId")}</th>
              <th>{t("saml.columns.domains")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="oidc-dot" style={{ background: p.buttonColor }} aria-hidden="true" /> <strong>{p.name}</strong>
                  <div className="muted small">
                    {p.id}
                    {!p.enabled && ` · ${t("oidc.off")}`}
                  </div>
                </td>
                <td className="small" style={{ wordBreak: "break-all" }}>
                  {p.idpEntityId}
                  <CertificateExpiries dates={p.certificateExpiries} />
                </td>
                <td className="small">{p.allowedDomains.join(", ")}</td>
                <td>
                  <div className="row wrap" style={{ gap: 4 }}>
                    <a className="btn small" href={`/api/v1/auth/saml/${encodeURIComponent(p.id)}/metadata`} target="_blank" rel="noreferrer">
                      {t("saml.actions.metadata")}
                    </a>
                    <button className="small" onClick={() => setEditing(p)}>
                      {t("common:actions.edit")}
                    </button>
                    <button
                      className="small danger"
                      onClick={() =>
                        void confirm({
                          title: t("saml.deleteTitle"),
                          message: t("saml.deleteConfirm", { name: p.name }),
                          confirmLabel: t("common:actions.delete"),
                          danger: true,
                        }).then((ok) => {
                          if (ok) return act(() => ssoApi.samlRemove(p.id));
                        })
                      }
                    >
                      {t("common:actions.delete")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td className="muted" colSpan={4}>
                  {t("oidc.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
      {editing && (
        <SamlDialog
          provider={editing === "new" ? null : editing}
          companies={companies ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMsg({ ok: true, text: t("oidc.saved") });
            reload();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

const EMPTY: SamlProviderInput = {
  id: "",
  name: "",
  enabled: SAML_DEFAULTS.enabled,
  idpEntityId: "",
  idpSsoUrl: "",
  idpCertificates: [],
  buttonLabel: "",
  buttonColor: SAML_DEFAULTS.buttonColor,
  allowedDomains: [],
  createAccounts: SAML_DEFAULTS.createAccounts,
  defaultCompanyId: null,
  emailAttribute: SAML_DEFAULTS.emailAttribute,
  nameAttribute: SAML_DEFAULTS.nameAttribute,
  groupsAttribute: SAML_DEFAULTS.groupsAttribute,
  adminGroup: null,
};

function SamlDialog({ provider, companies, onClose, onSaved }: { provider: SamlProviderDto | null; companies: CompanyDto[]; onClose(): void; onSaved(): void }) {
  const { t } = useTranslation(["admin", "common"]);
  const [form, setForm] = useState<SamlProviderInput>(() => {
    if (!provider) return EMPTY;
    const { spEntityId: _e, acsUrl: _a, certificateExpiries: _c, spUrlsFromRequest: _u, ...rest } = provider;
    return rest;
  });
  const [certs, setCerts] = useState((provider?.idpCertificates ?? []).join("\n"));
  const [domains, setDomains] = useState((provider?.allowedDomains ?? []).join(", "));
  const [metadata, setMetadata] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SamlProviderInput>(k: K, v: SamlProviderInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function readMetadata() {
    setError(null);
    setInfo(null);
    try {
      const m = await ssoApi.parseMetadata(metadata);
      setForm((f) => ({ ...f, idpEntityId: m.idpEntityId, idpSsoUrl: m.idpSsoUrl }));
      setCerts(m.idpCertificates.join("\n"));
      setInfo(t("saml.metadataRead", { count: m.idpCertificates.length }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    const body: SamlProviderInput = {
      ...form,
      idpCertificates: certs.trim() ? [certs] : [],
      allowedDomains: domains.split(/[\s,;]+/).filter(Boolean),
      adminGroup: form.adminGroup?.trim() || null,
    };
    try {
      if (provider) await ssoApi.samlUpdate(provider.id, body);
      else await ssoApi.samlCreate(body);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const text = (k: "name" | "idpEntityId" | "idpSsoUrl" | "buttonLabel" | "emailAttribute" | "nameAttribute" | "groupsAttribute", opts: { placeholder?: string; required?: boolean } = {}) => (
    <>
      <label htmlFor={`saml-${k}`}>{t(`saml.fields.${k}`)}</label>
      <input id={`saml-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value)} placeholder={opts.placeholder} required={opts.required} />
    </>
  );
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "0 12px" } as const;

  return (
    <Dialog title={provider ? t("oidc.dialog.editTitle", { name: provider.name }) : t("saml.dialog.newTitle")} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div style={grid}>
          <div>
            <label htmlFor="saml-id">{t("oidc.fields.id")}</label>
            <input
              id="saml-id"
              value={form.id}
              onChange={(e) => set("id", e.target.value.toLowerCase())}
              placeholder={ID_EXAMPLE}
              pattern="[a-z0-9]([a-z0-9\-]{0,30}[a-z0-9])?"
              required
              disabled={!!provider}
            />
            <div className="muted small">{t("saml.help.id")}</div>
          </div>
          <div>{text("name", { placeholder: "Contoso Entra ID (SAML)", required: true })}</div>
        </div>

        {provider ? (
          <>
            <label>{t("saml.fields.acsUrl")}</label>
            <code className="small" style={{ wordBreak: "break-all" }}>
              {provider.acsUrl}
            </code>
            <label>{t("saml.fields.spEntityId")}</label>
            <code className="small" style={{ wordBreak: "break-all" }}>
              {provider.spEntityId}
            </code>
          </>
        ) : (
          <div className="muted small">{t("saml.help.spUrls")}</div>
        )}

        <h3>{t("saml.sections.idp")}</h3>
        <label htmlFor="saml-metadata">{t("saml.fields.metadata")}</label>
        <textarea id="saml-metadata" rows={3} value={metadata} onChange={(e) => setMetadata(e.target.value)} placeholder={METADATA_EXAMPLE} />
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <button type="button" className="small" disabled={!metadata.trim()} onClick={() => void readMetadata()}>
            {t("saml.actions.readMetadata")}
          </button>
          <span className="muted small">{t("saml.help.metadata")}</span>
        </div>
        {info && <p className="success small">{info}</p>}
        {text("idpEntityId", { placeholder: "https://sts.windows.net/<tenant-id>/", required: true })}
        {text("idpSsoUrl", { placeholder: "https://login.microsoftonline.com/<tenant-id>/saml2", required: true })}
        <label htmlFor="saml-certs">{t("saml.fields.idpCertificates")}</label>
        <textarea id="saml-certs" rows={4} value={certs} onChange={(e) => setCerts(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" required style={{ fontFamily: "monospace", fontSize: 12 }} />
        <div className="muted small">{t("saml.help.idpCertificates")}</div>
        {provider && <CertificateExpiries dates={provider.certificateExpiries} />}

        <h3>{t("oidc.sections.button")}</h3>
        <div style={grid}>
          <div>{text("buttonLabel", { placeholder: t("oidc.placeholder.buttonLabel"), required: true })}</div>
          <div>
            <label htmlFor="saml-color">{t("oidc.fields.buttonColor")}</label>
            <input id="saml-color" type="color" value={form.buttonColor} onChange={(e) => set("buttonColor", e.target.value)} style={{ height: 36, padding: 2 }} />
          </div>
        </div>

        <h3>{t("oidc.sections.accounts")}</h3>
        <label htmlFor="saml-domains">{t("oidc.fields.allowedDomains")}</label>
        <input id="saml-domains" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder={DOMAINS_EXAMPLE} required />
        <div className="muted small">{t("saml.help.allowedDomains")}</div>
        <label className="check">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} /> {t("oidc.options.enabled")}
        </label>
        <label className="check">
          <input type="checkbox" checked={form.createAccounts} onChange={(e) => set("createAccounts", e.target.checked)} /> {t("oidc.options.createAccounts")}
        </label>
        <div className="muted small">{t("oidc.help.createAccounts")}</div>
        {form.createAccounts && (
          <>
            <label htmlFor="saml-company">{t("oidc.fields.defaultCompany")}</label>
            <select id="saml-company" value={form.defaultCompanyId ?? ""} onChange={(e) => set("defaultCompanyId", e.target.value || null)}>
              <option value="">{t("oidc.noCompany")}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </>
        )}

        <h3>{t("saml.sections.attributes")}</h3>
        {text("emailAttribute")}
        <div className="muted small">{t("saml.help.emailAttribute")}</div>
        {text("nameAttribute")}
        {text("groupsAttribute")}
        <label htmlFor="saml-admin-group">{t("oidc.fields.adminGroup")}</label>
        <input id="saml-admin-group" value={form.adminGroup ?? ""} onChange={(e) => set("adminGroup", e.target.value)} placeholder={t("oidc.placeholder.adminGroup")} />
        <div className="muted small">{t("oidc.help.adminGroup")}</div>
        <p className="muted small">{t("saml.help.twoFactor")}</p>

        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button className="primary" disabled={busy}>
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** E-mail domain → provider rules; "required" makes single sign-on the only way in for those addresses. */
export function AdminSsoDomainsSection({ refresh }: { refresh?: number }) {
  const { t } = useTranslation(["admin", "common"]);
  const { data, reload } = useLoad(() => ssoApi.domains(), []);
  const { data: providers, reload: reloadProviders } = useLoad(() => ssoApi.providers(), []);
  const [rows, setRows] = useState<SsoDomainDto[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setRows(data);
  }, [data]);
  useEffect(() => {
    if (refresh) {
      reload();
      reloadProviders();
    }
  }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows || !providers) return <LoadingIndicator />;
  const update = (i: number, patch: Partial<SsoDomainDto>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    if (!rows) return;
    setBusy(true);
    setMsg(null);
    try {
      setRows(await ssoApi.saveDomains(rows.filter((r) => r.domain.trim())));
      setMsg({ ok: true, text: t("oidc.saved") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" data-testid="admin-sso-domains">
      <h2 style={{ marginTop: 0 }}>{t("ssoDomains.title")}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t("ssoDomains.description")}
      </p>
      {providers.length === 0 ? (
        <p className="muted">{t("ssoDomains.noProviders")}</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>{t("ssoDomains.columns.domain")}</th>
                <th>{t("ssoDomains.columns.provider")}</th>
                <th>{t("ssoDomains.columns.required")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input
                      aria-label={t("ssoDomains.columns.domain")}
                      value={r.domain}
                      placeholder={DOMAIN_EXAMPLE}
                      onChange={(e) => update(i, { domain: e.target.value })}
                      style={{ width: "100%", minWidth: 0, boxSizing: "border-box" }}
                    />
                  </td>
                  <td>
                    <select aria-label={t("ssoDomains.columns.provider")} value={r.provider} onChange={(e) => update(i, { provider: e.target.value as SsoProviderRef })}>
                      {providers.map((p) => (
                        <option key={p.ref} value={p.ref}>
                          {p.name} ({p.ref.startsWith("saml:") ? "SAML" : "OIDC"}){!p.enabled ? ` · ${t("oidc.off")}` : ""}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <label className="check" style={{ margin: 0 }}>
                      <input type="checkbox" checked={r.required} onChange={(e) => update(i, { required: e.target.checked })} /> {t("ssoDomains.requiredShort")}
                    </label>
                  </td>
                  <td>
                    <button className="small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      {t("common:actions.remove")}
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td className="muted" colSpan={4}>
                    {t("ssoDomains.empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="muted small">{t("ssoDomains.help")}</p>
          {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
          <div className="dialog-actions">
            <button onClick={() => setRows([...rows, { domain: "", provider: providers[0]!.ref as SsoProviderRef, required: false }])}>{t("ssoDomains.add")}</button>
            <button className="primary" disabled={busy} onClick={() => void save()}>
              {t("common:actions.save")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
