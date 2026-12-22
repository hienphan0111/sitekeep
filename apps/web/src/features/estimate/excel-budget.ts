import {roundDong} from "@sitekeep/shared";
import type {Calculated} from "./calculate";
import {Sheet,fx,input} from "./excel-grid";

export function budgetSheets(report:Calculated,ends:number[],project:string){
  const summary=new Sheet("TH chi phí XD",[8,42,21,21,21,20,20,23],
    (project?project+"   •   ":"")+"VND. Tổng dự toán làm tròn một lần sau khi cộng các hạng mục. Ô trống báo thiếu dữ liệu.",
    ["STT","Hạng mục","Chi phí trực tiếp","Gián tiếp và thu nhập","Trước thuế","Thuế GTGT","Lán trại","Sau thuế và lán trại"]);
  const fees=new Sheet("HSXL",[9,42,29,22],
    "Sửa tỷ lệ tại ô xanh nhạt. Ví dụ, nhập 5% cho tỷ lệ năm phần trăm.",
    ["STT","Khoản mục chi phí","Cơ sở tính","Tỷ lệ"]);
  const sections=new Sheet("THKP hạng mục",[9,43,15,16,16,16,16,23],
    "Tổng kinh phí theo hạng mục. Các tỷ lệ chi phí liên kết với HSXL. Số liệu chưa làm tròn được dùng ở trang TH chi phí XD.",
    ["Hạng mục","Nội dung","Tỷ lệ","","","","","Thành tiền (đ)"],2);

  // Preserve the 25-row / 19-row blocks and direct references recognized by template.ts.
  report.groups.forEach((g,i)=>{
    const b=i*25,r=i*19,s=i+6,end=ends[i],ready=g.direct!==null;
    const cached=(amount:number)=>ready?amount:null;
    let index=0;
    const rate=(n:number,label:string,basis:string,value:number)=>{
      fees.add(r+n,[++index,label,basis,input(value/100,"percent")]);
    };
    fees.banner(r+11,"Hạng mục "+(i+1)+"   /   "+g.group.name);
    rate(13,"Chi phí khác","Chi phí trực tiếp",g.group.other);
    rate(14,"Chi phí chung","Chi phí trực tiếp",g.group.overhead);
    rate(16,"Thu nhập chịu thuế tính trước","Trực tiếp và gián tiếp",g.group.profit);
    rate(17,"Thuế GTGT","Giá trị trước thuế",g.group.vat);
    rate(18,"Chi phí lán trại","Giá trị sau thuế",g.group.temporary);

    sections.banner(b+4,"Tên hạng mục: "+g.group.name);
    sections.add(b+5,["Mục","Khoản mục chi phí","Tỷ lệ",null,null,null,null,"Thành tiền (đ)"],"heading");
    const add=(row:number,key:string,label:string,formula:string,value:number|null,rateRow?:number,percent?:number)=>{
      const ref="'HSXL'!D"+(r+(rateRow ?? 0));
      const ratio=rateRow?fx(`IF(ISNUMBER(${ref}),${ref},"")`,percent!/100,"rate"):null;
      const style=row===23?"integer":key.length===1?"section":undefined;
      sections.add(b+row,[key,label,ratio,null,null,null,null,fx(formula,value)],style);
    };
    const H=(n:number)=>"H"+(b+n);
    const linked=(col:string)=>"'Giá tổng hợp'!"+col+end;
    const sum=(...rows:number[])=>{
      const list=rows.map(H).join(",");
      return `IF(COUNT(${list})=${rows.length},SUM(${list}),"")`;
    };
    const charge=(row:number,base:number)=>`IF(COUNT(${H(base)},C${b+row})=2,${H(base)}*C${b+row},"")`;
    const direct=linked("L");
    add(7,"A","Chi phí trực tiếp",`IF(ISNUMBER(${direct}),${direct},"")`,g.direct);
    add(9,"A.1","Vật liệu",linked("I"),cached(g.costs.material));
    add(10,"A.2","Thiết bị",linked("N"),cached(g.costs.equipment));
    add(11,"A.3","Nhân công",linked("J"),cached(g.costs.labor));
    add(13,"A.4","Ca máy",linked("K"),cached(g.costs.machine));
    add(15,"B","Chi phí gián tiếp",sum(16,17),cached(g.overhead+g.other));
    add(16,"B.1","Chi phí chung",charge(16,7),cached(g.overhead),14,g.group.overhead);
    add(17,"B.2","Chi phí khác",charge(17,7),cached(g.other),13,g.group.other);
    add(18,"C","Thu nhập chịu thuế tính trước",
      `IF(COUNT(${H(7)},${H(15)},C${b+18})=3,(${H(7)}+${H(15)})*C${b+18},"")`,
      cached(g.profit),16,g.group.profit);
    add(19,"D","Giá trị trước thuế",sum(7,15,18),cached(g.preTax));
    add(20,"E","Thuế GTGT",charge(20,19),cached(g.vat),17,g.group.vat);
    add(21,"F","Giá trị sau thuế",sum(19,20),cached(g.preTax+g.vat));
    add(22,"G","Chi phí lán trại",charge(22,21),cached(g.temporary),18,g.group.temporary);
    add(23,"H","Tổng hạng mục làm tròn (đ)",
      `IF(COUNT(${H(21)}:${H(22)})=2,ROUND(${H(21)}+${H(22)},0),"")`,cached(roundDong(g.amount ?? 0)));
    const link=(row:number,value:number)=>fx("'THKP hạng mục'!"+H(row),cached(value));
    summary.add(s,[i+1,g.group.name,link(7,g.direct ?? 0),
      fx(`IF(COUNT(C${s},E${s})=2,E${s}-C${s},"")`,cached(g.preTax-(g.direct ?? 0))),
      link(19,g.preTax),link(20,g.vat),link(22,g.temporary),
      fx(`IF(COUNT(E${s}:G${s})=3,SUM(E${s}:G${s}),"")`,g.amount,"section")],undefined,36);
  });
  const n=report.groups.length;
  if(n){
    const total=(col:string,cost:(g:Calculated["groups"][number])=>number)=>{
      const range=col+"6:"+col+(5+n);
      const sum="SUM("+range+")";
      const grand=col==="H";
      return fx(`IF(AND(COUNT(${range})=${n},ABS(${sum})<=9007199254740991),${grand?"ROUND("+sum+",0)":sum},"")`,
        grand?report.total:report.total===null?null:report.groups.reduce((s,g)=>s+cost(g),0),grand?"total":"section");
    };
    summary.add(n+6,[null,"TỔNG DỰ TOÁN (đ)",total("C",g=>g.direct!),total("D",g=>g.preTax-g.direct!),
      total("E",g=>g.preTax),total("F",g=>g.vat),total("G",g=>g.temporary),total("H",g=>g.amount!)],"total",36);
  }else summary.banner(6,"Chưa lập hạng mục. Xem bảng giá đầu vào tại trang Giá tháng.");
  summary.banner(n+8,"HƯỚNG DẪN   /   Các ô xanh nhạt có chữ xanh dương là ô nhập liệu.");
  summary.banner(n+9,"01    Giá tháng và Máy     •     Cập nhật đơn giá đầu vào, cước và định mức tính giá ca máy.","description");
  summary.banner(n+10,"02    HaoPhiVatTu và Đơn giá chi tiết     •     Điều chỉnh hao phí, hệ số sử dụng và tỷ lệ chi phí bổ sung.","description");
  summary.banner(n+11,"03    Giá tổng hợp và HSXL     •     Điền khối lượng, tỷ lệ phí và thuế. Không thay đổi vị trí các dòng khi cần nhập lại.","description");
  return {summary,fees,sections};
}
