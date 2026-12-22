import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it} from "vitest";
import type {SupplyTools} from "../../src/features/estimate/supply-tools";
import {SupplyStock} from "../../src/features/estimate/SupplyStock";

const input={id:"steel",code:"VT01",name:"Thép",unit:"kg"};
const snapshot={input,before:5,delta:-2,warnings:[]};
const issue={id:"e",kind:"issue",status:"approved",orderId:"o",code:"PX-01",warehouse:"Kho 1",quantity:2,
  date:"2026-04-21",storey:"Tầng 1",zone:"Khu Đông",link:{versionId:"v",guid:"Ab$9"},snapshot};
const order={id:"o",code:"PO-01",supplier:"Factory",snapshot};

function view(admin:boolean){
  const tools={id:"project",send:async()=>{},issue:String,warning:String,
    view:{revision:1,admin,entries:[order,issue,{...issue,status:"draft",code:"PX-02",id:"draft"}]},
    totals:{orders:[{order,remaining:0}],stocks:[{order,warehouse:"Kho 1",stock:3,issued:2,received:5,adjustment:0}]}
  } as unknown as SupplyTools;
  return renderToStaticMarkup(createElement(SupplyStock,{tools}));
}
it("renders bin balances, approved destinations and movement actions according to rights",()=>{
  const editor=view(false);
  expect(editor).toContain("stock-onhand");
  expect(editor).toContain("Khu Đông");
  expect(editor).toContain("viewer?v=v&amp;select=Ab%249");
  expect(editor).toContain("stock-edit");
  expect(editor).not.toContain("stock-approve");
  expect(editor).not.toContain("stock-reject");
  expect(editor.match(/data-testid="stock-destination"/g)).toHaveLength(1);
  expect(editor.match(/data-testid="stock-movement"/g)).toHaveLength(2);
  const admin=view(true);
  expect(admin.match(/data-testid="stock-approve"/g)).toHaveLength(1);
  expect(admin.match(/data-testid="stock-reject"/g)).toHaveLength(1);
});
