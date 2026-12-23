import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguage } from "../../src/i18n";
import { BepSuggestions } from "../../src/features/bep/BepSuggestions";
import { BepImport } from "../../src/features/bep/BepImport";
import type { BimAiJob, BimDraftInput, BimSuggestion } from "@sitekeep/shared";
import { addSuggestions, importDraft, readDesktopResult, sectionGroups } from "../../src/features/bep/analysis";

const quote = "Điểm chất lượng IFC tối thiểu 90%.";
const sections = [{id:"source-1", title:"Kiểm tra", body:quote}];
const suggestion:BimSuggestion = {sectionId:"source-1",stage:"review",key:"ifcScore",value:"90",quote};
const base:BimDraftInput = {id:"d",revision:5,kind:"EIR",title:"EIR",sections:[],rules:[]};

describe("BEP import and proposal review",()=>{
  it("distinguishes checkboxes for separate conditions in the same clause and keeps import opt-in",async()=>{
    await setLanguage("vi");
    try {
      const draft = {...base,sections:[{...sections[0],body:"Khi tải lên, hồ sơ phải có mã hồ sơ và mã lần sửa đổi."}]};
      const props = {projectId:"sample",draft,onClose:()=>{},onApply:()=>{}};
      const dialog = renderToStaticMarkup(createElement(BepSuggestions,{...props,current:"source-1"}));
      expect(dialog).toContain("Tìm thấy 2 đề xuất");
      expect(dialog).toContain('aria-label="§1 · Kiểm tra · Tải lên · Phải có mã hồ sơ"');
      expect(dialog).toContain('aria-label="§1 · Kiểm tra · Tải lên · Phải có mã lần sửa đổi"');
      expect(dialog).toContain("Thêm vào bản nháp (0)");
      const upload = renderToStaticMarkup(createElement(BepImport,{...props,mode:"append",replacing:false}));
      expect(upload).toContain('accept=".docx,.pdf"');
      expect(upload).toContain('disabled="">Đọc và xem trước');
    } finally { await setLanguage("en"); }
  });
  it("appends new text to an existing draft without overwriting references or its version",()=>{
    const draft = {...base, sections, rules:[suggestion]};
    const combined = importDraft(draft,sections,"append");
    expect(combined.sections[0]).toEqual(sections[0]);
    expect(combined.sections[1].id).not.toEqual("source-1");
    expect(combined.rules).toEqual(draft.rules);
    expect(combined.revision).toBe(5);
    expect(()=>importDraft({...draft,sections:Array(40).fill(sections[0])},sections,"append")).toThrow();
  });
  it("rejects duplicate checks and stale evidence and only includes the four draft fields",()=>{
    const draft = {...base, sections};
    const next = addSuggestions(draft,[suggestion]);
    expect(next.rules).toEqual([{sectionId:"source-1",stage:"review",key:"ifcScore",value:"90"}]);
    expect(draft.rules).toEqual([]);
    expect(()=>addSuggestions(next,[suggestion])).toThrow();
    expect(()=>addSuggestions({...draft,sections:[{...sections[0],body:"new"}]},[suggestion])).toThrow();
  });
  it("splits longer AI requests without dropping or splitting a clause",()=>{
    const many = Array.from({length:7},(_,i)=>({id:"a"+i,title:"Title",body:"a".repeat(11998)}));
    expect(sectionGroups(many).length).toBe(7);
    expect(sectionGroups(many).flat()).toEqual(many);
  });
  it("rejects a result from a different job or an invented quotation",()=>{
    const job:BimAiJob = {type:"nni-bep/1",id:"job",provider:"codex",sections,expiresAt:123};
    const result = {type:"nni-bep-result/1",id:"job",provider:"codex",suggestions:[suggestion]};
    const read = (data:object) => readDesktopResult(job,JSON.stringify(data),sections);
    expect(read(result)).toEqual([suggestion]);
    expect(()=>read({...result,id:"other"})).toThrow();
    expect(()=>read({...result,provider:"claude"})).toThrow();
    expect(()=>read({...result,suggestions:[{...suggestion,value:"98"}]})).toThrow();
    expect(()=>readDesktopResult(job,JSON.stringify(result),[])).toThrow();
  });
});
