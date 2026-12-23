import { createHash } from "node:crypto";
import {
  BIM_KINDS, BIM_RULE_LABELS, BIM_STAGE_LABELS, type BimDocumentDto,
} from "@sitekeep/shared";
import { loadApprovedBimDocuments } from "../cde/bim-documents.js";
import type { Db } from "../db/index.js";

const line = (value: string) => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ");

/** The Vietnamese reading copy is usable offline in Windows editors. The JSON
 * retains the original clause text and identifiers for automated processing. */
function readingCopy(doc: BimDocumentDto): string {
  const lines = [
    line(doc.title),
    doc.kind + " · Phiên bản " + doc.version + " · Đã phê duyệt",
    "Người soạn · " + line(doc.authorName),
    "Người phê duyệt · " + line(doc.decisionName ?? ""),
    "Thời điểm phê duyệt (UTC) · " + doc.decidedAt,
    ...(doc.comment ? ["Ý kiến phê duyệt · " + line(doc.comment)] : []),
  ];
  for (const [index, section] of doc.sections.entries()) {
    lines.push("", (index + 1) + ". " + line(section.title) + " [" + section.id + "]", section.body);
    for (const rule of doc.rules) {
      if (rule.sectionId !== section.id) continue;
      const value = rule.value ? " = " + line(rule.value) : "";
      lines.push("- " + BIM_STAGE_LABELS[rule.stage] + " · " + BIM_RULE_LABELS[rule.key] +
        " [" + rule.stage + "/" + rule.key + "]" + value);
    }
  }
  return "\uFEFF" + lines.join("\n").replace(/\r\n?|\n/g, "\r\n") + "\r\n";
}

/** At most one active issue per kind. Keep this separate from CDE file versions
 * and from project export/import so an archive cannot reactivate a policy. */
export async function planBimArchive(db: Db, projectId: string) {
  const approved = await loadApprovedBimDocuments(db, projectId);
  const parts: {path: string; data: Buffer; sha256: string}[] = [];
  const add = (path: string, text: string) => {
    const data = Buffer.from(text, "utf8");
    const sha256 = createHash("sha256").update(data).digest("hex");
    parts.push({path, data, sha256});
    return {path, size:data.length, sha256};
  };
  const manifest = approved.map(doc => {
    const {canEdit, canApprove, canReject, ...snapshot} = doc;
    const {kind, version, id, decidedAt} = doc;
    // Paths are determined by the known kind and integer only, never a title.
    if (!BIM_KINDS.includes(kind) || !Number.isSafeInteger(version) || version < 1 || !decidedAt)
      throw Error("Invalid approved BIM version");
    const base = "BIM/" + kind + "-v" + version;
    return {
      id, kind, version, decidedAt,
      text: add(base + ".txt", readingCopy(doc)),
      json: add(base + ".json", JSON.stringify({schema:"nni.bim-document/1", ...snapshot}, null, 2)),
    };
  });
  return {manifest, parts, bytes:parts.reduce((n, p) => n + p.data.length, 0)};
}
