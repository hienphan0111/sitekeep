import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it} from "vitest";
import {setLanguage} from "../../src/i18n";
import {AssistantSources} from "../../src/features/nni/AssistantSources";

it.each(["vi","en","tr"])("shows selected document version and folder while suppressing hidden snippet text in %s",async lang=>{
  await setLanguage(lang,{persist:false});
  const selected=[{id:"doc",name:"EIR.pdf",version:4,folder:"Shared",snippet:"indexed material"}];
  const html=renderToStaticMarkup(createElement(AssistantSources,{url:"/fixture",selected,change:()=>{},disabled:true}));
  expect(html).toContain("EIR.pdf · V4");
  expect(html).toContain("Shared");
  expect(html).not.toContain("indexed material");
  expect(html).not.toContain("nni.chooseSources");
  expect(html).toMatch(/<button(?=[^>]*nni-remove-document)(?=[^>]*disabled)/);
});
