export type AssistantSource={id:string;name:string;version:number;folder:string;snippet?:string;page?:number};
export const sourcePins=(sources:AssistantSource[])=>sources.length?sources.map(({id,version})=>({id,version})):undefined;

export function addSource(list:AssistantSource[],source:AssistantSource){
  if(list.length>=6||list.some(s=>s.id===source.id))return list;
  return [...list,source];
}

export function copyWithCitations(answer:string,sources:AssistantSource[],label:string,page:string){
  const refs=sources.map((s,i)=>"["+(i+1)+"] "+s.name+" · V"+s.version+(s.page?" · "+page+" "+s.page:"")+" · "+s.folder);
  return [answer,"",label,...refs].join("\n");
}
