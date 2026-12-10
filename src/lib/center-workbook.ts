import type { Snapshot } from "./center-data";

// Read the three worksheets from the center's Excel template. Ignore charts, formulas' totals and pictures.
export async function readCenterWorkbook(file:File):Promise<Pick<Snapshot,"accessories"|"spools">> {
  if(file.size>15_000_000) throw new Error("Ukuran Excel maksimal 15 MB.");
  const bytes=await file.arrayBuffer(), view=new DataView(bytes);
  const entries=new Map<string,{start:number;size:number;length:number;method:number}>();
  let end=view.byteLength-22;
  while(end>=Math.max(0,view.byteLength-65557) && view.getUint32(end,true)!==0x06054b50) end--;
  if(end<0 || view.getUint32(end,true)!==0x06054b50) throw new Error("Pilih file Excel .xlsx.");
  let pos=view.getUint32(end+16,true);
  for(let j=0;j<view.getUint16(end+10,true);j++) {
    if(view.getUint32(pos,true)!==0x02014b50) throw new Error("Daftar isi Excel tidak dapat dibaca.");
    const n=view.getUint16(pos+28,true),local=view.getUint32(pos+42,true);
    const name=new TextDecoder().decode(new Uint8Array(bytes,pos+46,n));
    entries.set(name,{start:local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true),size:view.getUint32(pos+20,true),length:view.getUint32(pos+24,true),method:view.getUint16(pos+10,true)});
    pos+=46+n+view.getUint16(pos+30,true)+view.getUint16(pos+32,true);
  }
  async function xml(path:string) {
    const e=entries.get(path);
    if(!e || e.length>5_000_000 || ![0,8].includes(e.method)) throw new Error("Struktur workbook berbeda dari template stock opname.");
    const blob=new Blob([bytes.slice(e.start,e.start+e.size)]);
    const stream=e.method===8?blob.stream().pipeThrough(new DecompressionStream("deflate-raw")):blob.stream();
    const reader=stream.getReader(), chunks:Uint8Array<ArrayBuffer>[]=[];
    let length=0;
    for(;;){const part=await reader.read();if(part.done) break;length+=part.value.byteLength;if(length>e.length){await reader.cancel();throw new Error("Ukuran isi worksheet tidak valid.");}chunks.push(new Uint8Array(part.value));}
    const doc=new DOMParser().parseFromString(await new Blob(chunks).text(),"application/xml");
    if(doc.getElementsByTagName("parsererror").length) throw new Error("XML worksheet tidak valid.");
    return doc;
  }
  const shared=entries.has("xl/sharedStrings.xml")?Array.from((await xml("xl/sharedStrings.xml")).getElementsByTagName("si"),el=>el.textContent??""):[];
  const workbook=await xml("xl/workbook.xml"), rels=await xml("xl/_rels/workbook.xml.rels");
  async function sheet(name:string) {
    const sheet=Array.from(workbook.getElementsByTagName("sheet")).find(s=>s.getAttribute("name")===name);
    const link=Array.from(rels.getElementsByTagName("Relationship")).find(r=>r.getAttribute("Id")===sheet?.getAttribute("r:id"));
    const target=link?.getAttribute("Target");
    if(!target) throw new Error("Sheet "+name+" tidak ditemukan.");
    const doc=await xml(target.startsWith("/")?target.slice(1):"xl/"+target);
    return Array.from(doc.getElementsByTagName("row"),row=>{
      const fields:Record<string,string>={};
      for(const c of Array.from(row.getElementsByTagName("c"))) {
        const key=c.getAttribute("r")?.replace(/[0-9]/g,"")??"", type=c.getAttribute("t");
        const v=c.getElementsByTagName("v")[0]?.textContent??"";
        fields[key]=(type==="s"?shared[Number(v)]:type==="inlineStr"?c.getElementsByTagName("is")[0]?.textContent:v)?.trim()??"";
      }
      return fields;
    });
  }
  const [fil,acc,del]=await Promise.all([sheet("STOCK-FILAMEN"),sheet("REKAP-PERLENGKAPAN"),sheet("REKAP-BARANG MASUK")]);
  const incoming=new Map<string,number>();
  for(const row of del) if(row.C && row.D && Number.isFinite(Number(row.D))) incoming.set(row.C,(incoming.get(row.C)??0)+Number(row.D));
  const accessories=acc.filter(r=>r.B && r.C?.toLowerCase()==="unit" && r.D!=="" && Number.isInteger(Number(r.D))).map(r=>({label:r.B,physical:Number(r.D),delivery:incoming.get(r.B)??0}));
  if([...incoming.keys()].some(label=>!accessories.some(a=>a.label===label))) throw new Error("Ada barang masuk yang belum tercantum di rekap perlengkapan.");
  const spools=fil.filter(r=>r.B && r.C && r.E && Number.isFinite(Number(r.E))).map(r=>({brand:r.B,color:r.C,grams:Number(r.E)}));
  if(!spools.length || !accessories.length) throw new Error("Rincian stok kosong. Periksa format workbook.");
  return {accessories,spools};
}
