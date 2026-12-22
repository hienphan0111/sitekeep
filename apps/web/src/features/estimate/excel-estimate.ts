import type {CostKind,EstimateData,InputPrice} from "@sitekeep/shared";
import {calculateEstimate,type Calculated} from "./calculate";
import {Sheet,fx,input,writeExcel} from "./excel-grid";
import {budgetSheets} from "./excel-budget";

const labels={material:"Vật liệu",equipment:"Thiết bị",labor:"Nhân công",machine:"Ca máy"};
const origins={manual:"Nhập tay",quote:"Báo giá",norm:"Định mức"};
const base=[8,18,44,12];
const fields=["STT","Mã số","Tên vật tư, thiết bị và nguồn lực","Đơn vị"];
const subtotal=(price:InputPrice)=>price.price===null ? null : price.price+price.freight;
const product=(cells:string[],v:number|null)=>fx(
  `IF(COUNT(${cells.join(",")})=${cells.length},${cells.join("*")},"")`,v);
const textLink=(column:string,row:number,text:string)=>{
  const ref="'Giá tháng'!"+column+row;
  return fx(`IF(ISBLANK(${ref}),"",${ref})`,text,"text");
};

function sources(prices:InputPrice[],report:Calculated,last:number){
  const monthly=new Sheet("Giá tháng",[...base,17,18,20,17,26,17,18,38],
    "Đơn giá trước VAT (đ). Sửa cước và giá tháng tại ô xanh nhạt. Giá ca máy có công thức được tính ở trang Máy.",
    [...fields,"Cước","Giá tháng","Giá hiện trường","Nhóm","Nhà cung cấp","Ngày giá","Nguồn giá","Ghi chú"]);
  const resources=new Sheet("Tổng hợp VT",[...base,19,17,26,17,17,17,17,17,17,17,20,21],
    "Tổng hao phí theo dòng giá, chưa tính phần tăng theo tỷ lệ. Các dòng trùng mã được tổng hợp riêng.",
    [...fields,"Tổng hao phí","Nhóm","Nhà cung cấp","Ngày giá","Cước","Giá tháng","VL (hao phí)","TB (hao phí)","NC (hao phí)","Máy (hao phí)","Giá hiện trường","Thành tiền"]);
  const machine=new Sheet("Máy",[...base,20,14,19,15,15,15,19,14,19,13,15,18,14,14,16],
    "Đơn giá ca máy làm tròn đến đồng. Tỷ lệ nhập theo điểm phần trăm (nhập 5 cho 5%). Hệ số nhiên liệu đã gồm phụ phí.",
    ["STT","Mã số","Tên máy","Đơn vị","Nguyên giá","Ca/năm","Ngưỡng thu hồi","Thu hồi (%)","Khấu hao (%)","Sửa chữa (%)","Chi phí ca máy","Khác (%)","Nhiên liệu","ĐVT NL","Định mức NL","Giá nhiên liệu","Hệ số NL","Thợ/ca","Đơn giá công"]);
  let shift=5;
  prices.forEach((p,i)=>{
    const r=i+6,m=p.machine,origin=origins[p.source];
    let price:ReturnType<typeof input>|ReturnType<typeof fx>=input(p.price);
    if(m){
      const j=++shift;
      const capital=`E${j}/F${j}/100`;
      const fixed=`${capital}*IF(E${j}>=G${j},1-H${j}/100,1)*I${j}+${capital}*J${j}+${capital}*L${j}`;
      const rates=`E${j}:J${j},L${j},O${j}:S${j}`;
      const valid=`AND(COUNT(${rates})=12,MIN(${rates})>=0,H${j}<=100,F${j}>0)`;
      const cost=`IF(${valid},ROUND(${fixed}+O${j}*P${j}*Q${j}+R${j}*S${j},0),"")`;
      machine.add(j,[j-5,p.code,p.name,p.unit,input(m.cost),input(m.shifts),input(m.salvageThreshold),
        input(m.salvage),input(m.depreciation),input(m.repair),fx(cost,p.price,"integer"),input(m.other),
        m.fuel,m.fuelUnit,input(m.usage),input(m.fuelPrice),input(m.factor),input(m.operators),input(m.wage)]);
      price=fx("'Máy'!K"+j,p.price,"number");
    }
    monthly.add(r,[i+1,p.code,p.name,p.unit,input(p.freight),price,
      fx(`IF(COUNT(E${r}:F${r})=2,SUM(E${r}:F${r}),"")`,subtotal(p)),labels[p.kind],p.supplier,p.date,origin,p.note]);
    const consumption=report.consumption.has(p.id)?report.consumption.get(p.id)!:0;
    const aggregate=(column:string)=>`SUMIF('HaoPhiVatTu'!I$6:I$${last},A${r},'HaoPhiVatTu'!${column}$6:${column}$${last})`;
    const total=fx(`IF(${aggregate("J")}=0,${aggregate("H")},"")`,consumption);
    const delivered=subtotal(p);
    const allocation=(kind:CostKind)=>kind===p.kind ? fx("E"+r,consumption) : null;
    resources.add(r,[i+1,textLink("B",r,p.code),textLink("C",r,p.name),textLink("D",r,p.unit),total,labels[p.kind],
      p.supplier,p.date,fx("'Giá tháng'!E"+r,p.freight),fx(`IF(ISNUMBER('Giá tháng'!F${r}),'Giá tháng'!F${r},"")`,p.price),
      allocation("material"),allocation("equipment"),allocation("labor"),allocation("machine"),
      fx("'Giá tháng'!G"+r,delivered),product(["E"+r,"O"+r],consumption===null || delivered===null?null:consumption*delivered)]);
  });
  if(shift===5)machine.banner(6,"Chưa có ca máy tính theo định mức. Giá nhập trực tiếp nằm ở trang Giá tháng.","description");
  return {monthly,resources,machine};
}

type Line=Calculated["works"][number];
function works(data:EstimateData,report:Calculated){
  const detail=new Sheet("Đơn giá chi tiết",[...base,16,19,13,22],
    "Mỗi nhóm cộng phần tăng theo tỷ lệ vào chi phí hao phí. Nhập 5 cho 5%. Sửa hao phí và hệ số ở trang HaoPhiVatTu.",
    [...fields,"Hao phí hoặc %","Giá hiện trường","Hệ số","Đơn giá (đ)"]);
  const usage=new Sheet("HaoPhiVatTu",[8,18,38,30,18,15,13,18,15,14],
    "Khối lượng lấy từ Giá tổng hợp. Sửa định mức hao phí và hệ số tại ô xanh nhạt. Mỗi dòng gắn với STT của Giá tháng.",
    ["STT","Mã công tác","Tên công tác","Nguồn lực","Khối lượng","Định mức","Hệ số","Tổng hao phí","STT giá","Thiếu dữ liệu"]);
  const priceById=new Map(data.prices.map((p,i)=>[p.id,{p,r:i+6}]));
  const totals=new Sheet("Giá tổng hợp",[...base,18,17,17,17,19,19,19,22,17,19],
    "Nhập khối lượng tại ô xanh nhạt. Thành tiền gồm vật liệu, nhân công, ca máy và thiết bị. Ô trống báo thiếu dữ liệu.",
    ["STT","Mã hiệu","Tên công tác","Đơn vị","Khối lượng","Đơn giá VL","Đơn giá NC","Đơn giá máy","Vật liệu","Nhân công","Ca máy","Thành tiền (đ)","Đơn giá thiết bị","Thiết bị"]);
  let d=6,u=6,q=6;
  function component(line:Line,kind:CostKind){
    const {work:w}=line;
    const parts=w.parts.filter(part=>priceById.get(part.input)?.p.kind===kind);
    if(!parts.length)return 0;
    const header=d++,start=d;
    let complete=true,baseRate=0;
    parts.forEach((part,i)=>{
      const {p,r}=priceById.get(part.input)!;
      const n=part.usage*part.factor,price=subtotal(p);
      const quantity=w.quantity===null?null:n*w.quantity;
      const cost=price===null?null:n*price;
      if(cost===null)complete=false;
      else baseRate+=cost;
      usage.add(u,[u-5,w.code,w.name,textLink("C",r,p.name),
        fx(`IF(ISNUMBER('Giá tổng hợp'!E${q}),'Giá tổng hợp'!E${q},"")`,w.quantity),
        input(part.usage),input(part.factor),product(["F"+u,"G"+u,"E"+u],quantity),input(r-5,"ordinal"),
        fx(`IF(ISNUMBER(H${u}),0,1)`,quantity===null?1:0,"ordinal")]);
      const link=(col:string,v:number)=>fx(`IF(ISNUMBER('HaoPhiVatTu'!${col}${u}),'HaoPhiVatTu'!${col}${u},"")`,v);
      detail.add(d,[i+1,fx("'Giá tháng'!B"+r,p.code,"text"),textLink("C",r,p.name),textLink("D",r,p.unit),
        link("F",part.usage),fx("'Tổng hợp VT'!O"+r,price),link("G",part.factor),product(["E"+d,"G"+d,"F"+d],cost)]);
      u++;d++;
    });
    const range="H"+start+":H"+(d-1),valid=`COUNT(${range})=${parts.length}`;
    detail.add(d,[null,null,"Chi phí bổ sung","%",input(w.extra[kind]),null,null,
      fx(`IF(AND(${valid},ISNUMBER(E${d})),SUM(${range})*E${d}/100,"")`,complete?baseRate*w.extra[kind]/100:null)]);
    const value=complete?line.rates[kind]:null;
    detail.add(header,[null,w.code,labels[kind]+"  •  "+w.name,w.unit,null,null,null,
      fx(`IF(AND(${valid},ISNUMBER(E${d})),SUM(${range})*(1+E${d}/100),"")`,value)],"section",36);
    d++;
    return fx("'Đơn giá chi tiết'!H"+header,value);
  }

  const ends=report.groups.map(({group:g,rows,costs,direct})=>{
    const first=q;
    rows.forEach((line,i)=>{
      const {work:w,amount}=line;
      const vl=component(line,"material"),tb=component(line,"equipment");
      const nc=component(line,"labor"),may=component(line,"machine");
      const cost=(col:string,rate:ReturnType<typeof component>)=>{
        const value=typeof rate==="number"?rate:rate.v;
        const amount=w.quantity===null || typeof value!=="number"?null:w.quantity*value;
        return product(["E"+q,col+q],amount);
      };
      const valid=w.parts.length && w.parts.every(p=>priceById.has(p.input));
      const unit=`F${q}+M${q}+G${q}+H${q}`;
      const safe=`AND(ABS(${unit})<=9007199254740991,ABS((${unit})*E${q})<=9007199254740991)`;
      const formula=`IF(COUNT(E${q}:H${q},M${q})=5,IF(${safe},(${unit})*E${q},""),"")`;
      totals.add(q,[i+1,w.code,w.name,w.unit,input(w.quantity),vl,nc,may,cost("F",vl),cost("G",nc),
        cost("H",may),valid ? fx(formula,amount,"section") : null,
        tb,cost("M",tb)],undefined,38);
      q++;
    });
    const sum=(col:string,value:number)=>rows.length?
      fx(`IF(COUNT(L${first}:L${q-1})=${rows.length},SUM(${col}${first}:${col}${q-1}),"")`,direct===null?null:value):null;
    totals.add(q,[null,null,g.name,null,null,null,null,null,sum("I",costs.material),sum("J",costs.labor),
      sum("K",costs.machine),sum("L",direct ?? 0),null,sum("N",costs.equipment)],"section",36);
    return q++;
  });
  return {detail,usage,totals,ends,last:Math.max(6,u-1)};
}

/** Build a portable XLSX snapshot without project credentials, private links or active content. */
export function estimateExcel(data:EstimateData,project=""){
  const report=calculateEstimate(data);
  // Check the Excel row limit before allocating a large worksheet XML string.
  let detailRows=5;
  for(const work of data.works){
    const kinds=new Set(work.parts.map(part=>report.prices.get(part.input)?.kind));
    detailRows+=work.parts.length+2*kinds.size;
    if(detailRows>1048576)throw new RangeError("Excel worksheet row limit");
  }
  const {detail,usage,totals,ends,last}=works(data,report);
  const {summary,fees,sections}=budgetSheets(report,ends,project);
  const {monthly,resources,machine}=sources(data.prices,report,last);
  return writeExcel([summary,sections,totals,detail,usage,resources,monthly,machine,fees]);
}
