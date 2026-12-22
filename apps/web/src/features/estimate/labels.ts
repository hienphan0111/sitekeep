import {i18n} from "../../i18n/instance";
import type dictionary from "../../i18n/locales/en/coordination.json";

export function tr(key:keyof typeof dictionary.estimate){
  return i18n.t(("coordination:estimate."+key) as `coordination:estimate.${keyof typeof dictionary.estimate}`);
}

export function costLabel(key:keyof typeof dictionary.costControl){
  return i18n.t(("coordination:costControl."+key) as `coordination:costControl.${keyof typeof dictionary.costControl}`);
}
