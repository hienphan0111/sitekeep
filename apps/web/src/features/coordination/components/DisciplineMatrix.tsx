import { useTranslation } from "react-i18next";
import { disciplinePair, IFC_DISCIPLINES, type IfcScanInput } from "@sitekeep/shared";

type Models = IfcScanInput["models"];
type Draft = Record<string, string | null>;

export function matrixFor(models: Models, input: Draft) {
  const cells = new Set(models.flatMap((a, i) => models.slice(i + 1).map(b => disciplinePair(a.discipline, b.discipline))));
  const matrix: Record<string, number | null> = {};
  for (const key of cells) {
    const value = input[key];
    if (value !== undefined && value !== "") matrix[key] = value === null ? null : Number(value);
  }
  return { cells, matrix, enabled: [...cells].some(k => matrix[k] !== null) };
}

export function DisciplineMatrix({ models, input, change, common }: {
  models: Models; input: Draft; change(value: Draft): void; common: string;
}) {
  const { t } = useTranslation("coordination");
  const codes = IFC_DISCIPLINES.filter(d => models.some(m => m.discipline === d));
  const { cells } = matrixFor(models, input);
  return <section className="scan-matrix">
    <h3>{t("scan.matrix")}</h3>
    <p className="muted small">{t("scan.matrixHint")}</p>
    <div className="scan-grid-wrap">
      <table aria-label={t("scan.matrix")}>
        <thead><tr><th>{t("scan.discipline")}</th>
          {codes.map(d => <th key={d} scope="col">{t(`scan.${d}`)}</th>)}</tr></thead>
        <tbody>{codes.map((a, i) => <tr key={a}>
          <th scope="row">{t(`scan.${a}`)}</th>
          {codes.map((b, j) => {
            const key = disciplinePair(a, b);
            if (!cells.has(key)) return <td key={b}>—</td>;
            if (i > j) return <td key={b} className="muted">{input[key] === null ? t("scan.skip") : (input[key] || common)}</td>;
            const name = t(`scan.${a}`) + " × " + t(`scan.${b}`);
            return <td key={b}><div className="scan-cell">
              <input type="checkbox" checked={input[key] !== null} aria-label={t("scan.enabled") + " " + name}
                onChange={e => change({ ...input, [key]: e.target.checked ? "" : null })} />
              {input[key] === null ? t("scan.skip") : <input type="number" step="any" min={0} max={10000}
                placeholder={common} aria-label={t("scan.limit") + " " + name} value={input[key] ?? ""}
                onChange={e => change({ ...input, [key]: e.target.value })} />}
            </div></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
