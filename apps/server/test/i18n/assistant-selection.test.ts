import {expect,it,vi} from "vitest";
import {localDraft,compose,synthesis} from "../../src/modules/documents/synthesis.js";
import {assistantSelection} from "../../src/modules/documents/assistant.js";

const evidence=[{ref:1,snippet:"Dầm cao 450"},{ref:2,snippet:"Dầm cao 550"}];
const context={task:"compare",previous:["Đối chiếu dầm nào?"]} as const;
const answer=(refs:number[])=>JSON.stringify({points:[{text:"Cần kiểm tra chiều cao dầm",refs}]});
it("requires unique version pins and caps scope",()=>{
  const pin={id:"00000000-0000-4000-8000-000000000001",version:1};
  expect(assistantSelection.safeParse([pin]).success).toBe(true);
  for(const invalid of [[],[pin,pin],[{...pin,version:0}],[{...pin,snippet:"spoof"}],Array(7).fill(pin)])
    expect(assistantSelection.safeParse(invalid).success).toBe(false);
});
it("does not represent a single source or unreferenced document as a comparison",()=>{
  expect(synthesis(answer([1]),evidence,"compare")).toBeUndefined();
  expect(synthesis(answer([1,2]),[...evidence,{ref:3,snippet:"Third"}],"compare")).toBeUndefined();
  expect(synthesis(answer([2,1]),evidence,"compare")).toContain("[2] [1]");
  expect(compose("technical","Bề dày",evidence,[])).toContain("units");
  expect(compose("requirements","EIR",evidence,[])).toContain("Kế hoạch thực hiện BIM");
});
it("uses only configured loopback and validates generated draft citations",async()=>{
  const send=vi.fn(async (_:string|URL|Request,_opts?:RequestInit)=>Response.json({message:{content:answer([1,2])}}));
  const draft=(model:string)=>localDraft(model,"So sánh",evidence,{task:"compare",previous:[...context.previous]},send);
  expect(await draft("qwen:cloud")).toBeNull();
  expect(send).not.toHaveBeenCalled();
  expect(await draft("fixture")).toContain("[1] [2]");
  expect(send.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/chat");
  expect(send.mock.calls[0]?.[1]?.redirect).toBe("error");
  expect(send.mock.calls[0]?.[1]?.body).toContain("Đối chiếu dầm nào?");
  send.mockResolvedValueOnce(Response.json({message:{content:answer([1,7])}}));
  expect(await draft("fixture")).toBeUndefined();
});
