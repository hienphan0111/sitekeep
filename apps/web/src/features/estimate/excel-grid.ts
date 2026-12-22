import JSZip from "jszip";

// Small OOXML writer for the fixed Vietnamese estimate layout. Excel reads cached values
// even in preview mode. Only formulas constructed here from internal row numbers execute.
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const escape=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"")
  .replace(/_x([0-9a-f]{4})_/gi,"_x005F_x$1_").replace(/&/g,"&amp;").replace(/</g,"&lt;")
  .replace(/>/g,"&gt;").replace(/"/g,"&quot;");

const fonts=[["20364D",11],["FFFFFF",15,true],["FFFFFF",11,true],["134D75",11,true],["1453AD",11],["46657D",10]];
const fills=["0C3048","11665E","DFF1F4","EFF6FF","F2F6F9"];
// Style definitions are indexed in order below. Keep percentages as fractions only on HSXL.
const styles={
  text:[0,0,0],ordinal:[0,0,3],number:[0,0,164],input:[4,5,164],percent:[4,5,165],rate:[0,0,165],title:[1,2,0],
  heading:[2,3,0],section:[3,4,164],description:[5,6,0],total:[2,3,3],integer:[3,4,3]
};
type Style=keyof typeof styles;
const index=Object.keys(styles);
const styleXml=`${declaration}<styleSheet xmlns="${main}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00####"/><numFmt numFmtId="165" formatCode="0.00##%"/></numFmts>
<fonts count="${fonts.length}">${fonts.map(([color,size,bold])=>`<font>${bold?"<b/>":""}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`).join("")}</fonts>
<fills count="${fills.length+2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
${fills.map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFDCE7EE"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${index.length}">${Object.values(styles).map(([font,fill,num])=>
  `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyAlignment="1" applyNumberFormat="1" applyFill="1" applyFont="1" applyBorder="1"><alignment vertical="center" wrapText="1"${font===2 && !num?' horizontal="center"':""}/></xf>`).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

type Value=string|number|null;
type Cell=Value|{v:Value;f?:string;style?:Style};
export const input=(v:Value,style:Style="input")=>({v,style});
export const fx=(f:string,v:Value,style?:Style)=>({v,f,style});
const col=(i:number)=>String.fromCharCode(65+i);
function cell(value:Cell,address:string,defaultStyle?:Style){
  const {v,f,style}=typeof value==="object" && value ? value : {v:value};
  const number=typeof v==="number" && Number.isFinite(v);
  const attrs=`r="${address}" s="${index.indexOf(style ?? defaultStyle ?? (number || f ? "number" : "text"))}"`;
  const data=number ? v : typeof v==="string" ? escape(v) : "";
  if(f) return `<c ${attrs}${number ? "" : ' t="str"'}><f>${escape(f)}</f><v>${data}</v></c>`;
  if(v===null || v==="")return `<c ${attrs}/>`;
  return number ? `<c ${attrs}><v>${v}</v></c>` :
    `<c ${attrs} t="inlineStr"><is><t xml:space="preserve">${data}</t></is></c>`;
}

export class Sheet {
  private rows:string[]=[];
  private merged:string[]=[];
  constructor(readonly name:string,private widths:number[],hint:string,headers:string[],private frozen=4){
    this.banner(1,"NNI-CDE   /   BIM 5D     •     "+name.toUpperCase(),"title");
    this.banner(2,hint,"description");
    this.add(4,headers,"heading",36);
  }
  banner(row:number,title:string,style:Style="section"){
    this.merged.push(`A${row}:${col(this.widths.length-1)}${row}`);
    this.add(row,[title],style,32);
  }
  add(row:number,values:Cell[],style?:Style,height=28){
    const cells=values.map((v,i)=>{
      const text=typeof v==="object" && v?v.v:v;
      if(typeof text==="string"){
        const width=values.length===1?this.widths.reduce((s,n)=>s+n,0):this.widths[i];
        const lines=text.split(/\r?\n/).reduce((s,line)=>s+Math.max(1,Math.ceil(line.length/(width*0.89))),0);
        height=Math.max(height,16*lines+6);
      }
      return cell(v,col(i)+row,style ?? (i===0 && typeof v==="number"?"ordinal":undefined));
    });
    this.rows[row]=`<row r="${row}" ht="${Math.min(height,409)}" customHeight="1">${cells.join("")}</row>`;
  }
  xml(){
    return `${declaration}<worksheet xmlns="${main}">
<sheetPr><tabColor rgb="FF11665E"/><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="90"><pane xSplit="2" ySplit="${this.frozen}" topLeftCell="C${this.frozen+1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<cols>${this.widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${this.rows.join("")}</sheetData>
<mergeCells count="${this.merged.length}">${this.merged.map(range=>`<mergeCell ref="${range}"/>`).join("")}</mergeCells>
<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
}

export function writeExcel(sheets:Sheet[]){
  const zip=new JSZip();
  const relationships=(targets:string[])=>`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets.map((target,i)=>
    `<Relationship Id="rId${i+1}" Type="${rel}/${target.includes("workbook")?"officeDocument":target.includes("styles")?"styles":"worksheet"}" Target="${target}"/>`).join("")}</Relationships>`;
  const files=sheets.map((_,i)=>"worksheets/sheet"+(i+1)+".xml");
  zip.file("_rels/.rels",relationships(["xl/workbook.xml"]));
  zip.file("xl/_rels/workbook.xml.rels",relationships([...files,"styles.xml"]));
  zip.file("[Content_Types].xml",`${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${[...files,"styles.xml","workbook.xml"].map(file=>`<Override PartName="/xl/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${file.includes("workbook")?"sheet.main":file.includes("styles")?"styles":"worksheet"}+xml"/>`).join("")}</Types>`);
  zip.file("xl/workbook.xml",`${declaration}<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>
${sheets.map((s,i)=>`<sheet sheetId="${i+1}" name="${escape(s.name)}" r:id="rId${i+1}"/>`).join("")}</sheets><calcPr calcId="0" calcMode="auto" fullCalcOnLoad="1"/></workbook>`);
  zip.file("xl/styles.xml",styleXml);
  sheets.forEach((s,i)=>zip.file("xl/"+files[i],s.xml()));
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE",compressionOptions:{level:4}});
}
