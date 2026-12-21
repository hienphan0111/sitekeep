/** Build the Vietnamese phase templates from the four-party ISO example. */
import { readFileSync, writeFileSync } from "node:fs";

const base = JSON.parse(readFileSync(new URL("../iso19650-vi.json", import.meta.url), "utf8"));
const profiles = [
  {
    id: "thiet-ke", name: "Thiết kế", en: "Design", lead: "tasarimci",
    summary: "Phối hợp mô hình theo bộ môn, xem xét thiết kế và phát hành bản vẽ.",
    wip: ["Kiến trúc", "Kết cấu", "Cơ điện", "Phối hợp BIM"],
    shared: ["Phối hợp liên bộ môn", "Xử lý vấn đề BCF", "Trình duyệt thiết kế"],
    published: ["Mô hình thiết kế", "Bản vẽ được duyệt", "Thuyết minh và tính toán"],
    milestones: [[30, "Phương án thiết kế"], [60, "Phối hợp liên bộ môn"], [90, "Phát hành thiết kế"]],
    types: { CA: "Tính toán thiết kế", CR: "Báo cáo xung đột", BE: "Kế hoạch thực hiện BIM" },
    days: [3, 7, 10],
  },
  {
    id: "thi-cong", name: "Thi công", en: "Construction", lead: "yuklenici",
    summary: "Trình duyệt biện pháp, bản vẽ triển khai thi công, vật liệu và hồ sơ nghiệm thu.",
    wip: ["Bản vẽ triển khai", "Biện pháp thi công", "Vật liệu và thiết bị", "Quản lý chất lượng"],
    shared: ["Phối hợp hiện trường", "Yêu cầu thông tin", "Trình duyệt vật liệu và biện pháp"],
    published: ["Bản vẽ thi công", "Biện pháp được duyệt", "Vật liệu được duyệt", "Biên bản nghiệm thu"],
    milestones: [[15, "Chuẩn bị thi công"], [45, "Duyệt biện pháp và vật liệu"], [120, "Nghiệm thu giai đoạn"]],
    types: { SD: "Bản vẽ triển khai thi công", MS: "Biện pháp thi công", MA: "Hồ sơ vật liệu", IR: "Biên bản nghiệm thu" },
    days: [2, 5, 7],
  },
  {
    id: "ban-giao", name: "Hoàn công và bàn giao", en: "Handover", lead: "yuklenici",
    summary: "Kiểm tra hồ sơ hoàn công, dữ liệu tài sản và tài liệu vận hành trước bàn giao.",
    wip: ["Hồ sơ hoàn công", "Kiểm tra tài sản", "Tài liệu vận hành", "Bảo hành"],
    shared: ["Đối chiếu hiện trạng", "Kiểm tra dữ liệu tài sản", "Trình hồ sơ bàn giao"],
    published: ["Bản vẽ hoàn công", "Mô hình hoàn công", "Danh mục tài sản", "Vận hành và bảo trì", "Biên bản bàn giao"],
    milestones: [[15, "Tập hợp hồ sơ"], [30, "Đối chiếu dữ liệu tài sản"], [45, "Bàn giao"]],
    types: { AB: "Bản vẽ hoàn công", OM: "Hướng dẫn vận hành và bảo trì", AS: "Danh mục tài sản", HO: "Biên bản bàn giao" },
    days: [5, 10, 15],
  },
];

const values = (table) => Object.entries(table).map(([code, description]) => ({ code, description }));
const folders = (names, state, naming) => names.map((label, i) => ({
  name: String(i + 1).padStart(2, "0") + "-" + label, state, naming,
  ...(state === "wip" ? {} : { gate: true, stateLabel: label }),
}));

for (const p of profiles) {
  const tpl = structuredClone(base);
  tpl.name = { vi: "NNI · " + p.name + " (ISO 19650)", en: "NNI · " + p.en + " (Vietnamese)" };
  tpl.description = { vi: p.summary + " Mẫu bốn bên, kiểm tra mã từ WIP. Điều chỉnh mã UK NA và thời hạn theo BEP.", en: "Vietnamese " + p.en + " example. Four parties, naming from WIP, UK NA codes and sample deadlines." };
  tpl.cde.taskTeams.find((t) => t.slot === p.lead).lead = true;
  tpl.deliveryPlan.milestones = p.milestones.map(([offsetDays, name], i) => ({ code: "M" + (i + 1), name, offsetDays }));
  const [wip, shared, published] = tpl.folders;
  const naming = tpl.cde.containerStandard;
  wip.naming = naming;
  for (const folder of wip.children) {
    folder.naming = naming;
    folder.children = folders(p.wip, "wip", naming);
  }
  shared.children = folders(p.shared, "shared", naming);
  published.children = folders(p.published, "published", naming);

  const fields = tpl.namingStandards[0].fields;
  const names = ["Dự án", "Bên khởi tạo", "Khối tích hoặc hệ thống", "Cao trình hoặc vị trí", "Loại thông tin", "Vai trò hoặc bộ môn", "Số thứ tự"];
  fields.forEach((field, i) => { field.name = names[i]; });
  fields[2].values.push(...values({ A1: "Khối A1", B1: "Khối B1", HT: "Hạ tầng chung" }));
  fields[3].values.push(...values({ "04": "Tầng 4", "05": "Tầng 5", "06": "Tầng 6", "07": "Tầng 7", "08": "Tầng 8", "09": "Tầng 9", "10": "Tầng 10" }));
  fields[4].values.push(...values(p.types));
  fields[5].values.push(...values({ P: "Cấp thoát nước", F: "Phòng cháy chữa cháy", I: "Nội thất", B: "Điều phối BIM" }));
  const [publication, internal] = tpl.workflows;
  [internal.steps[0].days, publication.steps[0].days, publication.steps[1].days] = p.days;
  const file = new URL("../iso19650-vi-" + p.id + ".json", import.meta.url);
  const data = JSON.stringify(tpl, null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== data) throw new Error("Regenerate " + file.pathname);
  } else writeFileSync(file, data);
}
