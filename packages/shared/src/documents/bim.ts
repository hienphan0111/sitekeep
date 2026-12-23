/** A rule is explicit and linked to one clause. Free text never executes as code. */
export const BIM_KINDS = ["BEP", "EIR", "STANDARD", "PROTOCOL"] as const;
export type BimKind = (typeof BIM_KINDS)[number];
export const BIM_STAGES = ["upload", "review", "shared", "published", "archived", "approval", "timeline", "cost", "closeout"] as const;
export type BimStage = (typeof BIM_STAGES)[number];
export const BIM_RULE_KEYS = [
  "documentCode", "revision", "suitability", "allowedExtensions", "maxSizeMb", "reviewOnly",
  "independentApproval", "ifcScore", "linkedTasks", "pricedLines", "noOpenReviews",
] as const;
export type BimRuleKey = (typeof BIM_RULE_KEYS)[number];

export interface BimSection { id: string; title: string; body: string }
export interface BimRule {
  sectionId: string;
  stage: BimStage;
  key: BimRuleKey;
  /** Comma-separated extensions, integer score/size, or "" for a switch. */
  value: string;
}
export interface BimDraftInput {
  id: string | null;
  revision: number;
  kind: BimKind;
  title: string;
  sections: BimSection[];
  rules: BimRule[];
}
export interface BimDocumentDto extends BimDraftInput {
  id: string;
  projectId: string;
  version: number;
  status: "draft" | "review" | "approved" | "rejected" | "superseded";
  authorId: string;
  authorName: string;
  updatedAt: string;
  submittedAt: string | null;
  submittedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionName: string | null;
  comment: string;
  canEdit: boolean;
  canApprove: boolean;
  canReject: boolean;
}
export interface BimAiPolicy { enabled: boolean; allowExternal: boolean; systemAllows: boolean; installed: boolean }
export interface BimRegisterDto { documents: BimDocumentDto[]; canCreate: boolean; canInspect?: boolean; ai?: BimAiPolicy }

export interface BimReference { kind: BimKind; version: number; projectId: string; sectionId: string }

const FILE_STAGES = ["upload", "review", "shared", "published", "archived"] as const;
export const BIM_RULE_STAGES: Record<BimRuleKey, readonly BimStage[]> = {
  documentCode: FILE_STAGES, revision: FILE_STAGES, suitability: FILE_STAGES,
  allowedExtensions: FILE_STAGES, maxSizeMb: FILE_STAGES, reviewOnly: ["shared", "published", "archived"],
  independentApproval: ["approval"], ifcScore: ["review"], linkedTasks: ["timeline"],
  pricedLines: ["cost"], noOpenReviews: ["closeout"],
};

export const BIM_STAGE_LABELS: Record<BimStage, string> = {
  upload: "Tải lên", review: "Trình duyệt", shared: "Chia sẻ", published: "Phát hành",
  archived: "Lưu trữ", approval: "Phê duyệt hồ sơ", timeline: "Lưu tiến độ 4D",
  cost: "Chốt hồ sơ 5D", closeout: "Bàn giao và đóng dự án",
};
export const BIM_RULE_LABELS: Record<BimRuleKey, string> = {
  documentCode: "Phải có mã hồ sơ", revision: "Phải có mã lần sửa đổi",
  suitability: "Phải có mã mục đích sử dụng", allowedExtensions: "Chỉ chấp nhận các đuôi tệp",
  maxSizeMb: "Dung lượng tối đa mỗi tệp (MiB)", reviewOnly: "Chỉ chuyển qua quy trình xét duyệt",
  independentApproval: "Người duyệt phải độc lập với người tải lên và người trình",
  ifcScore: "Điểm chất lượng IFC tối thiểu (%)", linkedTasks: "Mỗi công việc phải liên kết với cấu kiện IFC",
  pricedLines: "Mọi dòng phải có khối lượng và đơn giá lớn hơn 0", noOpenReviews: "Phải kết thúc mọi đợt xét duyệt hồ sơ",
};
export const BIM_KIND_LABELS: Record<BimKind, string> = {
  BEP: "Kế hoạch thực hiện BIM", EIR: "Yêu cầu trao đổi thông tin",
  STANDARD: "Tiêu chuẩn thông tin dự án", PROTOCOL: "Quy chế phối hợp BIM",
};

export function bimExtensions(value: string): string[] {
  return value.split(",").map((s) => s.trim().toLowerCase().replace(/^\./, ""));
}

export function validateBimRules(sections: readonly BimSection[], rules: readonly BimRule[]): boolean {
  const ids = new Set(sections.map((s) => s.id));
  const seen = new Set<string>();
  if (ids.size !== sections.length) return false;
  for (const { key, stage, value, sectionId } of rules) {
    const slot = stage + "/" + key;
    if (!ids.has(sectionId) || seen.has(slot) || !BIM_RULE_KEYS.includes(key) || !BIM_RULE_STAGES[key].includes(stage)) return false;
    seen.add(slot);
    if (key === "allowedExtensions") {
      const formats = bimExtensions(value);
      if (formats.length > 32 || new Set(formats).size !== formats.length || formats.some((s) => !/^[a-z0-9]{1,16}$/.test(s))) return false;
    } else if (key === "ifcScore" || key === "maxSizeMb") {
      if (!/^[1-9][0-9]{0,5}$/.test(value) || Number(value) > (key === "ifcScore" ? 100 : 102400)) return false;
    } else if (value !== "") return false;
  }
  return true;
}

/** Simultaneous requirements intersect. Do not activate a policy that rejects every format. */
export function validateBimPolicy(documents: readonly Pick<BimDocumentDto, "rules">[]): boolean {
  const allowed = new Map<BimStage, string[]>();
  for (const document of documents) for (const rule of document.rules) {
    if (rule.key !== "allowedExtensions") continue;
    const formats = bimExtensions(rule.value);
    const previous = allowed.get(rule.stage);
    const both = previous ? formats.filter((f) => previous.includes(f)) : formats;
    if (!both.length) return false;
    allowed.set(rule.stage, both);
  }
  return true;
}

// These are editable starting points, not mandatory project terms or executable defaults.
const templates: Record<BimKind, [string, string, string][]> = {
  BEP: [
    ["scope", "Mục tiêu và phạm vi", "Nêu các quyết định cần mô hình hỗ trợ ở từng giai đoạn, bộ môn tham gia và sản phẩm nằm ngoài phạm vi."],
    ["team", "Phân công trách nhiệm", "Lập bảng người tạo lập, kiểm tra, trình, phê duyệt và tiếp nhận cho từng nhóm thông tin. Ghi người thay thế và thời hạn xử lý."],
    ["delivery", "Kế hoạch giao nộp", "Đối chiếu các mốc trong yêu cầu trao đổi thông tin với TIDP của từng nhóm và MIDP tổng hợp. Ghi mã hồ sơ, định dạng và ngày giao."],
    ["models", "Tổ chức và liên kết mô hình", "Thống nhất điểm gốc, hướng Bắc, cao độ, đơn vị, phân khu, bộ môn và phương pháp liên kết. Chỉ rõ mô hình tham chiếu và người quản lý tọa độ."],
    ["cde", "Luồng hồ sơ trong CDE", "Mô tả cách đặt tên, quản lý lần sửa đổi và mục đích sử dụng. Xác định điều kiện chuyển từ Đang thực hiện sang Chia sẻ, Phát hành và Lưu trữ."],
    ["quality", "Kiểm tra và phối hợp", "Chỉ định phép kiểm IFC, thuộc tính cần có, ngưỡng chấp nhận, dung sai xung đột, thời hạn xử lý và cách xác minh lại sau khi sửa."],
    ["planning", "Tiến độ 4D và chi phí 5D", "Xác định mã liên kết công việc với cấu kiện, kỳ cập nhật, nguồn khối lượng, đơn giá, ngày hiệu lực và người chốt dự toán."],
    ["handover", "Bàn giao và quản lý thay đổi", "Liệt kê hồ sơ hoàn công, dữ liệu tài sản, biên bản nghiệm thu và gói lưu trữ. Ghi cách đề xuất thay đổi BEP và thông báo phiên bản mới."],
  ],
  EIR: [
    ["purpose", "Nhu cầu thông tin", "Xác định bên tiếp nhận, mục đích sử dụng và quyết định cần đưa ra tại từng mốc."],
    ["deliverables", "Sản phẩm và mức độ cần thiết", "Mô tả phạm vi hình học, thuộc tính, tài liệu kèm theo và bên chịu trách nhiệm theo nhóm đối tượng."],
    ["exchange", "Kênh và định dạng trao đổi", "Ghi thư mục CDE, định dạng gốc và mở, phiên bản lược đồ IFC, đơn vị và hạn giao."],
    ["acceptance", "Tiêu chí nghiệm thu", "Quy định cách kiểm tra, chứng cứ cần nộp, thời hạn phản hồi và điều kiện nộp lại."],
  ],
  STANDARD: [
    ["identifiers", "Nhận dạng hồ sơ", "Quy định cấu trúc mã dự án, đơn vị, khu vực, tầng, loại, bộ môn và số thứ tự. Cho ví dụ hợp lệ."],
    ["metadata", "Siêu dữ liệu và phiên bản", "Liệt kê mã mục đích sử dụng, lần sửa đổi và người được cập nhật theo từng trạng thái CDE."],
    ["geometry", "Hình học và tọa độ", "Ghi đơn vị, hệ tọa độ, cao độ chuẩn, lưới trục, dung sai và phương pháp kiểm tra."],
    ["properties", "Phân loại và thuộc tính", "Xác định hệ phân loại, nhóm thuộc tính IFC, kiểu dữ liệu, giá trị cho phép và cách kiểm tra."],
  ],
  PROTOCOL: [
    ["access", "Quyền và trách nhiệm", "Phân định quyền đọc, chỉnh sửa, chia sẻ, ký duyệt và sử dụng lại thông tin theo vai trò."],
    ["coordination", "Điều phối liên bộ môn", "Xác định lịch họp, phiên bản mô hình dùng chung, cách giao vấn đề, thời gian phản hồi và cấp xử lý tiếp theo."],
    ["approval", "Phê duyệt và phát hành", "Quy định thứ tự kiểm tra, thẩm quyền phê duyệt, căn cứ từ chối và cách thu hồi hồ sơ cũ."],
    ["closeout", "Kết thúc và lưu trữ", "Ghi trách nhiệm nghiệm thu, xử lý vấn đề tồn đọng, bàn giao quyền quản lý và thời gian lưu."],
  ],
};

export function bimTemplate(kind: BimKind): BimDraftInput {
  return { id: null, revision: 0, kind, title: BIM_KIND_LABELS[kind],
    sections: templates[kind].map(([id, title, body]) => ({ id, title, body })), rules: [] };
}
