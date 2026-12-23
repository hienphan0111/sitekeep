import {
  BIM_AI_MAX_CHARS, parseBimSuggestions, validateBimRules,
  type BimAiJob, type BimDraftInput, type BimSection, type BimSuggestion,
} from "@sitekeep/shared";

export function importDraft(draft:BimDraftInput, incoming:BimSection[], mode:"new"|"append") {
  const sections = mode==="append" ? [...draft.sections] : [];
  if (!incoming.length || sections.length+incoming.length>40 || (mode==="new" && draft.id)) throw new Error("import_sections");
  const used = new Set(sections.map(s=>s.id));
  for (const clause of incoming) {
    let id = clause.id;
    while (used.has(id)) id = crypto.randomUUID();
    used.add(id);
    sections.push({...clause,id});
  }
  return {...draft,sections,rules:mode==="new" ? [] : draft.rules};
}

export function addSuggestions(draft:BimDraftInput, choices:BimSuggestion[]):BimDraftInput {
  const rules = [...draft.rules];
  for (const {sectionId,stage,key,value,quote} of choices) {
    if (!draft.sections.some(c=>c.id===sectionId && c.body.includes(quote))) throw new Error("stale_quote");
    rules.push({sectionId,stage,key,value});
  }
  if (rules.length>64 || !validateBimRules(draft.sections,rules)) throw new Error("duplicate");
  return {...draft,rules};
}

/** Keep original IDs and never silently truncate large documents to the first model context. */
export function sectionGroups(sections:BimSection[]) {
  const groups:BimSection[][] = [];
  let length = 0;
  for (const section of sections) {
    if (!section.body.trim()) continue;
    const n = section.title.length+section.body.length;
    if (!groups.length || length+n>BIM_AI_MAX_CHARS) {
      groups.push([]);
      length=0;
    }
    groups[groups.length-1].push(section);
    length+=n;
  }
  return groups;
}

export function readDesktopResult(job:BimAiJob, text:string, source:BimSection[]) {
  if (text.length>100_000) throw new Error("invalid_result");
  const data = JSON.parse(text);
  if (data?.type!=="nni-bep-result/1" || data.id!==job.id || data.provider!==job.provider) throw new Error("different_job");
  const valid = parseBimSuggestions(JSON.stringify({suggestions:data.suggestions}),job.sections);
  return parseBimSuggestions(JSON.stringify({suggestions:valid}),source);
}
