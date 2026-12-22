// @vitest-environment happy-dom
import { describe,expect,it } from "vitest";
import type { BoqSide } from "@sitekeep/shared";
import { utils } from "xlsx";
import { allocate, cashflow, groupsAt, taskIssue, validate, type Task } from "../../src/features/timeline/timeline";
import { parseBook, parseXml } from "../../src/features/timeline/import";

const first="2026-02-01",last="2026-02-10";
const a:Task={code:"KT01", name:"Walls",start:first,finish:last,actualStart:"2026-02-03",actualFinish:null,progress:50,guids:["a"]};
const b:Task={...a,code:"KT02",guids:["b"],progress:100,actualFinish:last};
const asOf="2026-02-12";

describe("timeline dates and unique mapping",()=>{
  it("rejects impossible dates and reversed ranges",()=>{
    expect(taskIssue({...a,start:"2026-02-29"},asOf)).toBe("badPlan");
    expect(taskIssue({...a,finish:"2026-01-31"},asOf)).toBe("badPlan");
    expect(taskIssue({...a,actualFinish:last},asOf)).toBe("badProgress");
    expect(taskIssue({...b,actualFinish:"2026-02-14"},asOf)).toBe("badActual");
    expect(taskIssue({...b,actualStart:null},asOf)).toBe("badActual");
  });
  it("checks codes, membership of GUIDs in exact model and double allocation",()=>{
    expect(validate([a,b],asOf,new Set(["a","b"]))).toBeNull();
    expect(validate([a,b],asOf,new Set(["a"]))?.issue).toBe("unknown");
    expect(validate([a,{...b,guids:["a"]}],asOf)?.issue).toBe("assigned");
    expect(validate([a,{...b,code:"kt01"}],asOf)?.issue).toBe("duplicate");
  });
  it("compares inclusive planned dates with actual delays",()=>{
    expect(groupsAt([a,b],first,asOf,"planned").in_progress).toEqual(["a","b"]);
    expect(groupsAt([a,b],"2026-01-31",asOf,"actual").not_started).toEqual(["a","b"]);
    expect(groupsAt([a,b],last,asOf,"planned").complete).toEqual(["a","b"]);
    expect(groupsAt([a,b],last,asOf,"actual").late).toEqual(["a"]);
    expect(groupsAt([a,b],last,asOf,"actual").complete).toEqual(["b"]);
  });
});
describe("scheduled BOQ costs",()=>{
  const side={total:5,lines:[{code:"X",quantity:3,amount:5}],elements:["b","a","c"].map(guid=>({code:"X",guid,quantity:1}))} as BoqSide;
  it("allocates whole dong by largest remainder with deterministic ties",()=>{
    const amounts=allocate(side);
    expect(amounts?.get("a")).toBe(2);
    expect(amounts?.get("b")).toBe(2);
    expect(amounts?.get("c")).toBe(1);
    expect(allocate({...side,total:null})).toBeNull();
  });
  it("returns exact planned and earned values with partial coverage",()=>{
    const summary=cashflow([a,b],asOf,side);
    expect(summary?.scheduled).toBe(4);
    expect(summary?.unscheduled).toBe(1);
    expect(summary?.atDate).toMatchObject({date:asOf,planned:4,earned:3});
  });
  it("does not generate actuals beyond the reporting date",()=>{
    const summary=cashflow([a],"2026-02-06",side);
    expect(summary?.points.at(-1)?.earned).toBeNull();
    expect(summary?.atDate.earned).toBe(1);
    expect(summary?.points.at(-1)?.planned).toBe(2);
  });
  it("does not add unavailable or unfinished work at an earlier date",()=>{
    const summary=cashflow([{...a,actualStart:null}],"2026-02-06",side);
    expect(summary?.points[0].earned).toBe(0);
    expect(summary?.atDate.earned).toBe(1);
  });
});
describe("activity imports",()=>{
  function book(rows:unknown[][]) {
    const wb=utils.book_new();
    utils.book_append_sheet(wb,utils.aoa_to_sheet(rows),"Progress");
    return wb;
  }
  it("detects Vietnamese headers below a title, dd/mm dates, Excel dates, percentages and IFC codes",async()=>{
    const wb=book([["A"],["Mã công việc","Tên công việc","Bắt đầu","Kết thúc","% hoàn thành","GlobalId"],
      ["KT01","Walls","01/02/2026",46063,0.5,"a, b"]]);
    wb.Sheets.Progress!.E3.z="0%";
    const draft=await parseBook(wb);
    expect(draft.tasks[0]).toMatchObject({code:"KT01",start:first,finish:last,progress:50,guids:["a","b"]});
  });
  it("recognizes Vietnamese date variants and status dates",async()=>{
    const rows=[["STT","Mã CV","Tên công tác","Ngày BĐ","Ngày KT","Ngày chốt","% thực hiện"],
      [1,"01","Concrete","01-02-2026","10-02-2026","12-02-2026","35,5%"]];
    const draft=await parseBook(book(rows));
    expect(draft.asOf).toBe(asOf);
    expect(draft.tasks[0]).toMatchObject({code:"01",progress:35.5,start:first,finish:last});
  });
  it("keeps GUID assignments on an import without mapping columns",async()=>{
    const rows=[["Code","Task Name","Start","Finish"],["KT01","A",first,last]];
    expect((await parseBook(book(rows),[a])).tasks[0].guids).toEqual(["a"]);
  });
  it("keeps composed and decomposed task codes equivalent on re-import",async()=>{
    const rows=[["Code","Task Name","Start","Finish"],["TƯỜNG".normalize("NFD"),"A",first,last]];
    const task=(await parseBook(book(rows),[{...a,code:"tường"}])).tasks[0];
    expect(task.guids).toEqual(["a"]);
    expect(validate([task,{...b,code:"TƯỜNG"}],asOf)?.issue).toBe("duplicate");
  });
  it("blocks invalid dates instead of silently dropping activities",async()=>{
    const rows=[["Code","Task Name","Start","Finish"],["KT01","A","31/02/2026",last]];
    await expect(parseBook(book(rows))).rejects.toThrow();
  });
  it("reads Microsoft Project, ignoring summary rows and selecting original baseline",()=>{
    const plan=parseXml('<Project xmlns="http://schemas.microsoft.com/project"><StatusDate>2026-02-12T08:30:00</StatusDate><Tasks><Task><Summary>1</Summary></Task><Task><WBS>01</WBS><Name>A &amp; B</Name><Start>2026-01-29</Start><Finish>2026-02-11</Finish><Baseline><Number>0</Number><Start>2026-02-01T07:00:00</Start><Finish>2026-02-10</Finish></Baseline><PercentComplete>15</PercentComplete></Task></Tasks></Project>');
    expect(plan.asOf).toBe(asOf);
    expect(plan.tasks).toHaveLength(1);
    expect(plan.tasks[0]).toMatchObject({code:"01",name:"A & B",start:first,finish:last,progress:15});
  });
  it("rejects a document with DTD declarations or no activities",()=>{
    expect(()=>parseXml("<!DOCTYPE Project><Project/>")).toThrow();
    expect(()=>parseXml("<Project/>")).toThrow();
  });
});
