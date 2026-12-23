import { BIM_RULE_KEYS, BIM_STAGES, bimSuggestionPrompt, type BimSection } from "@sitekeep/shared";
import { cliStructured, type Cli } from "../modules/documents/cli.js";

const item = {
  sectionId: {type:"string"}, key: {type:"string",enum:BIM_RULE_KEYS},
  stage: {type:"string",enum:BIM_STAGES}, value: {type:"string"}, quote: {type:"string"},
};
const schema = {
  type:"object", required:["suggestions"], additionalProperties:false,
  properties:{ suggestions:{type:"array", items:{
    type:"object", properties:item, required:Object.keys(item), additionalProperties:false,
  }}},
};

export function runBimCli(provider: Cli, sections: BimSection[]) {
  return cliStructured(provider, bimSuggestionPrompt(sections), schema);
}
