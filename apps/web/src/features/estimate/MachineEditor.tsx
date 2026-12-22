import {machineAmount,shiftBreakdown,type InputPrice,type MachineShift} from "@sitekeep/shared";
import {money} from "./calculate";
import {Num} from "./Controls";
import {costLabel as t} from "./labels";

const initial:MachineShift={cost:0,shifts:0,salvageThreshold:0,salvage:0,depreciation:0,repair:0,other:0,
  fuel:"",fuelUnit:"",usage:0,fuelPrice:0,factor:1,operators:0,wage:0};

export function MachineEditor({price,patch}:{price:InputPrice;patch:(d:Partial<InputPrice>)=>void}){
  const m=price.machine;
  const costs=m&&shiftBreakdown(m);
  const save=(machine:MachineShift)=>patch({machine,unit:"ca",price:machineAmount(machine)});
  const field=(key:Exclude<keyof MachineShift,"fuel"|"fuelUnit">,max?:number)=>m&&
    <label data-testid={"shift-"+key}>{t(key)}
      <Num value={m[key]} label={t(key)} max={max} set={n=>save({...m,[key]:n??0})}/>
    </label>;
  return <>
    <label className="ce-check"><input type="checkbox" data-testid="shift-enable" checked={!!m}
      onChange={e=>e.target.checked?save(initial):patch({machine:undefined})}/>{t("shift")}</label>
    {m&&costs&&<>
      <div className="ce-tip">{t("shiftGuide")}</div>
      <h3>{t("basis")}</h3>
      <div className="ce-grid">{field("cost")}{field("shifts")}{field("salvageThreshold")}{field("salvage",100)}
        {field("depreciation",1000)}{field("repair",1000)}{field("other",1000)}</div>
      <h3>{t("operating")}</h3>
      <div className="ce-grid">
        <label>{t("fuel")}<input maxLength={150} value={m.fuel} onChange={e=>save({...m,fuel:e.target.value})}/></label>
        <label>{t("fuelUnit")}<input maxLength={50} value={m.fuelUnit} onChange={e=>save({...m,fuelUnit:e.target.value})}/></label>
        {field("usage")}{field("fuelPrice")}{field("factor")}{field("operators")}{field("wage")}
      </div>
      {price.price===null?<p className="ce-warning">{t("shiftInvalid")}</p>:
        <div className="ce-tip"><div>{t("fixed")} · {money(costs.depreciation+costs.repair+costs.other)} đ</div>
          <div>{t("fuel")} · {money(costs.fuel)} đ</div><div>{t("labor")} · {money(costs.labor)} đ</div>
          <strong data-testid="shift-price">{t("shiftTotal")} · {money(price.price)} đ</strong>
        </div>}
    </>}
  </>;
}
