// Vietnamese VND is integral. Keep blocks of three digits, including leading
// zeroes after a higher block and repeated billions for safe-integer amounts.
export function dongInWords(value:number){
  if(!Number.isSafeInteger(value)||value<0)throw new RangeError("Invalid VND");
  if(!value)return "Không đồng";
  const digits=["không","một","hai","ba","bốn","năm","sáu","bảy","tám","chín"];
  const groups=["","nghìn","triệu","tỷ","nghìn tỷ","triệu tỷ"];
  const parts:string[]=[];
  const blocks=String(value).padStart(Math.ceil(String(value).length/3)*3,"0").match(/.../g)!;
  blocks.forEach((block,index)=>{
    if(block==="000")return;
    const n=Number(block),hundreds=Math.floor(n/100),tens=Math.floor(n/10)%10,ones=n%10;
    if(hundreds||index)parts.push(digits[hundreds]!,"trăm");
    if(tens===1)parts.push("mười");
    else if(tens)parts.push(digits[tens]!,"mươi");
    else if((index||hundreds)&&ones)parts.push("lẻ");
    if(ones)parts.push(ones===1&&tens>1?"mốt":ones===5&&tens?"lăm":digits[ones]!);
    if(index<blocks.length-1)parts.push(groups[blocks.length-index-1]!);
  });
  const words=parts.join(" ");
  return words.charAt(0).toUpperCase()+words.slice(1)+" đồng";
}
