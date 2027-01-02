"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Boxes, CalendarCheck, Layers, Package, PackagePlus, ClipboardCheck, ClipboardList, Disc3, History, MapPin, LayoutDashboard, Truck, Wrench, X } from "lucide-react";
import { useAuth } from "./auth-provider";
import { isStaff } from "@/lib/account-types";
import { attentionRows, centerLabel, classNeeds, recapRows, recapWeek, stockCategories, type Directory, type CenterDetail, type CenterStock } from "@/lib/center-data";
import { movementLabels, usageGroups } from "@/lib/accessory-data";
import { formatDate } from "./report-state";
import ProcurementView, { type RequestItem } from "./procurement-view";
import CenterAttention from "./center-attention";
import CenterNeeds from "./center-needs";
import SpoolShelf from "./center-spools";
import SpoolLabels from "./center-labels";
import { CameraBarcodeScanner } from "./receipt-view";
import { readSpoolCode, spoolHash, type SpoolTarget } from "@/lib/spool-label";
import { CenterRecap, SpoolUsage } from "./center-recap";
import { CenterHistory, CenterReport } from "./center-report";
import CenterImport, { type SaveCenter } from "./center-import";
import "./accessories.css";
import "./center.css";
import CenterStockEditor from "./center-stock-editor";
import CenterManagement from "./center-management";
import CoachAccess from "./coach-access";
import CenterTag, { centerTone } from "./center-tag";
import CenterProductForm from "./center-product-form";
import CenterFilamentOpening from "./center-filament-opening";

const tabs=[["Ringkasan",LayoutDashboard],[stockCategories.filament,Layers],["Kebutuhan Kelas",Boxes],[stockCategories.product,Package],["Riwayat Stok",History],["Stok Opname",ClipboardCheck]] as const;
const actions=[["Pakai filamen",Disc3,"Sebelum mencetak"],["Rekap mingguan",CalendarCheck,"Perlengkapan, sekali seminggu"],["Catat pemakaian",ClipboardList,"Rusak, hilang, atau terjual"],["Terima kiriman",Truck,"Barang sudah sampai"],["Ajukan barang",PackagePlus,"Minta stok baru"]] as const;
const nf=new Intl.NumberFormat("id-ID");
const unit=(s:CenterStock)=>s.kind==="filament"?"g":"unit";
const stockName=(s:CenterStock)=>s.kind==="filament"?s.code+" · "+s.label+" "+s.color:s.label;
const scanCopy={title:"Scan label gulungan",badge:"QR · GULUNGAN CENTER",guide:"Arahkan kamera ke kode QR di label gulungan.",manual:"Atau ketik kode di label",example:"Contoh: 7-A3F9"};
const unknownLabel="Label tidak dikenali. Scan label QR gulungan center, atau ketik kode lengkapnya, contoh 7-A3F9.";
/** Alamat dari label QR dipakai sekali, supaya memuat ulang halaman tidak membuka form yang sama lagi. */
function takeSpoolLink(){
  const hash=window.location.hash;
  if(!hash.startsWith(spoolHash))return null;
  window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search+"#stok-center");
  return {target:readSpoolCode(hash)};
}
async function read<T>(branch:string,signal:AbortSignal):Promise<T>{
  const r=await fetch("/api/v1/centers"+(branch?"?"+new URLSearchParams({branch}):""),{cache:"no-store",signal});
  const data=await r.json();if(!r.ok)throw new Error(data.message);return data;
}
function StockCountForm({stock,busy,save}:{stock:CenterStock[];busy:boolean;save:SaveCenter}){
  const [key,setKey]=useState(""),[value,setValue]=useState(""),[note,setNote]=useState("");
  const row=stock.find(s=>s.kind+":"+s.key===key);
  return <form className="acc-form" onSubmit={async e=>{e.preventDefault();if(row && await save({action:"count",kind:row.kind,key:row.key,book:row.quantity,physical:Number(value),note},"Hitungan dikirim untuk diperiksa.")){setValue("");setNote("");setKey("");}}}>
    <label>Barang yang dihitung<select required value={key} onChange={e=>{setKey(e.target.value);setValue("");}}><option value="">Pilih filamen, perlengkapan, atau produk</option>
    {stock.map(s=><option key={s.kind+s.key} disabled={["IN_USE","NEEDS_WEIGHING"].includes(s.status)} value={s.kind+":"+s.key}>{stockCategories[s.kind]} · {stockName(s)}</option>)}</select></label>
    {row && <><label>Jumlah fisik ({unit(row)})<input type="number" min="0" step={row.kind==="filament"?"0.01":"1"} required value={value} onChange={e=>setValue(e.target.value)}/></label>
    <p>Saldo sistem {nf.format(row.quantity)} {unit(row)}{value!=="" && " · Selisih "+nf.format(Number(value)-row.quantity)+" "+unit(row)}</p>
    <label>Catatan penghitungan<input required minLength={3} maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/></label>
    <button className="button primary" disabled={busy}>Kirim hasil hitung</button></>}
  </form>;
}
export default function CenterView(){
  const {user}=useAuth(), staff=!!user && isStaff(user);
  const [dir,setDir]=useState<Directory|null>(null),[branch,setBranch]=useState<string|null>(null),[entry,setEntry]=useState<{branch:string;data:CenterDetail}|null>(null);
  const [tab,setTab]=useState("Ringkasan"),[action,setAction]=useState(""),[ask,setAsk]=useState<RequestItem|undefined>(),[rev,setRev]=useState(0),[spool,setSpool]=useState<SpoolTarget|null>(null);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[search,setSearch]=useState("");
  const [turn,setTurn]=useState(0),[scanning,setScanning]=useState(false),[labels,setLabels]=useState(false);
  const pending=useRef({key:"",id:""}), flight=useRef(false);
  const panel=useRef<HTMLDivElement>(null);
  const nav=useRef<HTMLElement>(null);
  useEffect(()=>{
    const bar=nav.current,item=bar?.querySelector<HTMLElement>("[aria-current]");
    if(bar&&item)bar.scrollLeft+=item.getBoundingClientRect().left-bar.getBoundingClientRect().left-(bar.clientWidth-item.clientWidth)/2;
  },[tab]);
  const start=(name:string,item?:RequestItem,target:SpoolTarget|null=null)=>{setAsk(item);setSpool(target);setTurn(t=>t+1);setTab("Ringkasan");setAction(name);};
  const openSpool=useCallback((target:SpoolTarget|null,list:Directory["branches"])=>{
    setNotice("");
    if(!target || !list.some(b=>b.name===target.branch)){setError(target?"Label ini milik center yang tidak bisa Anda buka.":unknownLabel);return;}
    setError("");setSearch("");setLabels(false);setBranch(target.branch);setAsk(undefined);setSpool(target);setTurn(t=>t+1);setTab("Ringkasan");setAction("Pakai filamen");
  },[]);
  const displayName=(name:string)=>dir?.branches.find(b=>b.name===name)?.displayName || centerLabel(name);
  const tone=(name:string)=>dir?.branches.find(b=>b.name===name)?.color;
  const defaultCenter=dir?.branches.length===1 ? dir.branches[0].name : "";
  const selected=staff ? (branch??defaultCenter) : ((dir?.branches.find(b=>b.name===branch)??dir?.branches[0])?.name??"");
  const accessSaved=(message:string)=>{setNotice(message);setError("");setRev(v=>v+1);};
  const key=selected+"#"+rev,data=entry?.branch===selected?entry.data:null;
  // Form dari label QR baru muncul setelah stok center termuat, jadi posisi layar menunggu datanya juga.
  const loaded=!!data;
  useEffect(()=>{if(action&&loaded)panel.current?.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});},[action,ask,spool,turn,loaded]);
  useEffect(()=>{const c=new AbortController();read<Directory>("",c.signal).then(r=>{if(c.signal.aborted)return;setDir(r);const link=takeSpoolLink();if(link)openSpool(link.target,r.branches);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[rev,openSpool]);
  useEffect(()=>{if(!dir)return;const scan=()=>{const link=takeSpoolLink();if(link)openSpool(link.target,dir.branches);};window.addEventListener("hashchange",scan);return()=>window.removeEventListener("hashchange",scan);},[dir,openSpool]);
  useEffect(()=>{if(!selected)return;const c=new AbortController();read<CenterDetail>(selected,c.signal).then(r=>{if(!c.signal.aborted)setEntry({branch:selected,data:r});}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[key,selected]);
  function choose(v:string){setLabels(false);setBranch(v);setAction("");setTab("Ringkasan");setNotice("");setError("");setSearch("");}
  const save:SaveCenter=async(values,msg)=>{
    if(flight.current)return false;
    flight.current=true;setBusy(true);setNotice("");setError("");
    const body={branch:selected,...values},fingerprint=JSON.stringify(body);
    if(pending.current.key!==fingerprint)pending.current={key:fingerprint,id:crypto.randomUUID()};
    try{
      const r=await fetch("/api/v1/centers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,id:pending.current.id})});
      const result=await r.json();if(!r.ok)throw new Error(result.message);
      pending.current={key:"",id:""};setNotice(msg);setRev(v=>v+1);return true;
    }catch(ex){setError(ex instanceof Error?ex.message:"Gagal menyimpan data.");return false;}
    finally{setBusy(false);flight.current=false;}
  };
  const spools=data?.stock.filter(s=>s.kind==="filament")??[], accessories=data?.stock.filter(s=>s.kind==="accessory")??[];
  const products=data?.stock.filter(s=>s.kind==="product")??[];
  const unlinkedSpools = data?.snapshot?.spools.filter((s, i) => !s.deleted && !data.linkedRows.includes(i + 1)) ?? [];
  const filamentGrams = spools.reduce((sum, row) => sum + row.quantity, 0)
    + unlinkedSpools.reduce((sum, row) => sum + row.grams, 0);
  const category=(Object.keys(stockCategories) as CenterStock["kind"][]).find(kind=>(kind==="accessory"?"Kebutuhan Kelas":stockCategories[kind])===tab);
  const visibleStock=data?.stock.filter(s=>s.kind===category && stockName(s).toLowerCase().includes(search.toLowerCase()))??[];
  const needs=data?classNeeds(data):[];
  const week=recapWeek(), recapDue=!!data?.ready && accessories.length>0 && (data.recap?.week??"")<week.start;
  const careDue=data?.printers.filter(p=>p.blocked||p.due>0)??[];
  const last=data?.counts.filter(r=>r.state==="APPROVED").sort((a,b)=>b.at.localeCompare(a.at))[0];
  return <div className="acc-workspace center-workspace"><div className="module-heading"><h1>Stok Center</h1>
    {!staff && dir?.branches.length===1 ? <CenterTag color={tone(selected)}>{displayName(selected)}</CenterTag> : (staff || (dir?.branches.length??0)>1) && <label className={"acc-branch center-pick"+centerTone(tone(selected))}><MapPin size={17}/>Center<select aria-label="Pilih center" disabled={busy} value={selected} onChange={e=>choose(e.target.value)}>{staff && <option value="">Semua center</option>}{dir?.branches.map(b=><option key={b.name} value={b.name}>{displayName(b.name)}</option>)}</select></label>}</div>
    {error && <p className="acc-message acc-error" role="alert">{error} <button className="acc-text" onClick={()=>{setError("");setRev(v=>v+1);}}>Muat ulang</button></p>}
    {notice && <p className="acc-message" role="status">{notice}</p>}
    {!dir && !error && <p role="status">Memuat center…</p>}
    {dir && !selected && (staff?<><ul className="center-cards">{dir.branches.map(b=>{const due=b.ready && (b.recapWeek??"")<week.start;return <li key={b.name} className={"acc-panel"+centerTone(b.color)}>
      <div className="acc-section-head"><CenterTag color={b.color}>{displayName(b.name)}</CenterTag><button className="button secondary" aria-label={"Buka "+displayName(b.name)} onClick={()=>choose(b.name)}>Buka</button></div>
      <dl><div><dt>Filamen</dt><dd>{nf.format(b.grams)} g</dd></div><div><dt>Perlengkapan</dt><dd>{b.ready?nf.format(b.units)+" unit":"Belum diisi"}</dd></div><div><dt>Produk</dt><dd>{nf.format(b.productUnits)} unit</dd></div><div><dt>Kiriman</dt><dd>{b.shipping}</dd></div></dl>
      {!b.ready ? <p className="center-flag">Stok awal perlengkapan belum diisi</p> : due||b.low>0 ? <>{due && <p className="center-flag">Rekap {week.label} belum diisi</p>}{b.low>0 && <p className="center-flag">{b.low} barang dilaporkan hampir habis</p>}</> : <p className="center-flag ok">Rekap sudah diisi</p>}
    </li>;})}</ul>
    <section className="acc-panel"><h2>Coach per center</h2><CoachAccess dir={dir} displayName={displayName} onSaved={accessSaved}/></section>
    <details className="acc-panel"><summary>Tambah center</summary><form className="acc-form" onSubmit={async e=>{e.preventDefault();const name=String(new FormData(e.currentTarget).get("name")).trim().replace(/\s+/g," ").toUpperCase();if(await save({action:"create",branch:name},"Center tersedia."))choose(name);}}><label>Nama center<input required maxLength={60} name="name"/></label><button disabled={busy} className="button primary">Simpan center</button></form></details></>:<p className="acc-panel">Akun Anda belum terhubung ke center. Minta Admin Stok mengatur akses Anda di Stok Center, bagian Coach per center.</p>)}
    {selected && !data && !error && <p role="status">Memuat stok {displayName(selected)}…</p>}
    {data && <div key={selected} className="center-sections">
    <nav ref={nav} className="acc-tabs" aria-label="Bagian stok center">{tabs.map(([title,Icon])=><button key={title} aria-current={tab===title?"page":undefined} className={tab===title?"active":""} onClick={()=>{setTab(title);setAction("");setSearch("");setLabels(false);}}><Icon size={16}/>{title}</button>)}</nav>
    {tab==="Ringkasan" && <>{recapDue && action!=="Rekap mingguan" && <div className="center-recap-due" role="status"><span><strong>Rekap perlengkapan {week.label} belum diisi.</strong> Hitung sisa barang di rak, pemakaiannya dihitung otomatis.</span><button className="button primary" onClick={()=>start("Rekap mingguan")}>Isi rekap</button></div>}
      {careDue.length>0 && <p className="center-care"><Wrench size={18}/><span>{careDue.some(p=>p.blocked) ? careDue.filter(p=>p.blocked).map(p=>p.name).join(", ")+" sedang bermasalah dan belum boleh dipakai." : careDue.length===1 ? careDue[0].name+" waktunya dirawat." : careDue.length+" printer waktunya dirawat."}</span><a className="acc-text" href="#perawatan-printer">Buka Perawatan Printer</a></p>}
      <div className="center-actions" role="group" aria-label="Catat kegiatan center">{actions.map(([name,Icon,hint])=><button key={name} aria-pressed={action===name} onClick={()=>action===name?setAction(""):start(name)}><Icon size={20}/><strong>{name}</strong><small>{hint}</small></button>)}</div>
      {action && <div className="center-action-panel" ref={panel}>{(action==="Terima kiriman"||action==="Ajukan barang") ? <ProcurementView onChanged={()=>setRev(v=>v+1)} key={action+selected+(ask?.label??"")} initialItem={ask} fixedCenter={selected} initialAction={action==="Ajukan barang"?"submit":"receive"}/>
        : <section className="acc-panel"><div className="acc-section-head"><h2>{action}</h2><button className="acc-icon" aria-label="Tutup" onClick={()=>setAction("")}><X size={18}/></button></div>{action==="Pakai filamen" && <SpoolUsage key={turn} start={spool} staff={staff} data={data} busy={busy} save={save} onScan={()=>setScanning(true)}/>}
      {action==="Rekap mingguan" && (recapDue ? <CenterRecap key={week.start} rows={recapRows(data,needs)} week={week} busy={busy} save={save} onDone={()=>setAction("")}/>
        : <p>{!data.ready||!accessories.length ? "Admin perlu mengisi saldo awal perlengkapan dahulu." : "Rekap "+week.label+" sudah diisi oleh "+data.recap?.actor+" pada "+formatDate(data.recap!.at)+". Rekap berikutnya dibuka hari Sabtu."}</p>)}
      {action==="Catat pemakaian" && <><p>Untuk barang rusak, hilang, atau terjual. Pemakaian kelas cukup lewat rekap mingguan.</p>
      {accessories.length>0 && <form className="acc-form" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);if(await save({action:"use",label:f.get("label"),quantity:Number(f.get("quantity")),reason:f.get("reason"),note:f.get("note")},"Pemakaian perlengkapan tercatat."))form.reset();}}>
      <label>Perlengkapan<select required name="label">{accessories.map(s=><option key={s.key}>{s.label}</option>)}</select></label>
      <div className="acc-columns"><label>Jumlah unit<input type="number" name="quantity" min="1" step="1" required/></label><label>Dipakai untuk<select name="reason" required defaultValue=""><option value="">Pilih Workshop, Reguler, atau lainnya</option>{usageGroups.map(g=><optgroup key={g.label} label={g.label}>{g.reasons.map(r=><option key={r} value={r}>{movementLabels[r]}</option>)}</optgroup>)}</select></label></div>
      <label>Kegiatan atau proyek<input name="note" minLength={3} maxLength={300} required/></label><button className="button primary" disabled={busy}>Simpan pemakaian</button></form>}</>}</section>}</div>}
      <div className="acc-metrics"><button onClick={()=>setTab(stockCategories.filament)}><span>Filamen</span><strong>{nf.format(filamentGrams)} g</strong><small>{spools.length+unlinkedSpools.length} gulungan</small></button>
        <button onClick={()=>setTab("Kebutuhan Kelas")}><span>Perlengkapan</span><strong>{data.ready?nf.format(accessories.reduce((n,s)=>n+s.quantity,0))+" unit":"Belum diisi"}</strong><small>{data.ready?accessories.length+" jenis":"Stok awal menunggu Admin"}</small></button>
        <button onClick={()=>setTab(stockCategories.product)}><span>Produk TIDIGO</span><strong>{nf.format(products.reduce((n,s)=>n+s.quantity,0))} unit</strong><small>{products.length?products.length+" jenis":"Belum ada produk"}</small></button>
        <button onClick={()=>start("Terima kiriman")}><span>Kiriman berjalan</span><strong>{data.shipping}</strong><small>{data.shipping?"Terima setelah sampai":"Tidak ada kiriman"}</small></button></div>
      
      <CenterAttention rows={attentionRows(needs,data.low)} listed={needs.length} unset={needs.filter(n=>n.status==="UNSET").length} onNeeds={()=>setTab("Kebutuhan Kelas")} onRequest={item=>start("Ajukan barang",item)}/>
      <p className="center-note">Opname terakhir: {last?formatDate(last.at,false):data.snapshot?formatDate(data.snapshot.day+"T12:00:00+07:00",false):"belum pernah"}. <button className="acc-text" onClick={()=>setTab("Stok Opname")}>Hitung stok</button></p>
      {staff && <CenterManagement current={{name:selected,label:displayName(selected)}} choices={(dir?.branches??[]).map(b=>({name:b.name,label:displayName(b.name)}))} shipping={data.shipping} busy={busy} save={save} onRemoved={()=>choose("")}/>}
      {staff && dir && <details className="acc-panel"><summary>Coach center ini</summary><CoachAccess key={selected} dir={dir} center={selected} displayName={displayName} onSaved={accessSaved}/></details>}</>}
    {category==="accessory" && <CenterNeeds low={data.low} rows={needs} staff={staff} busy={busy} save={save} onRequest={item=>start("Ajukan barang",item)}/>}
    {category==="filament" && staff && labels && <SpoolLabels data={data} branch={selected} center={displayName(selected)} onClose={()=>setLabels(false)}/>}
    {category==="filament" && data.snapshot && <SpoolShelf data={data} busy={busy} onUse={staff?row=>start("Pakai filamen",undefined,{branch:selected,row,code:""}):undefined} onScan={staff?undefined:()=>setScanning(true)} onLabels={staff&&!labels?()=>setLabels(true):undefined}/>}
    {category && <>
      {(category==="product" || category==="filament" && spools.length>0) && <section className="acc-panel"><div className="acc-section-head"><h2>{category==="filament"?"Filamen TIGOLAB yang terhubung":stockCategories[category]}</h2>{data.stock.some(r=>r.kind===category) && <input className="center-search" type="search" aria-label="Cari barang" placeholder="Cari barang" value={search} onChange={e=>setSearch(e.target.value)}/>}</div>
        {visibleStock.length ? <div className="acc-scroll"><table className="acc-table"><thead><tr><th>{category==="filament"?"Barcode dan filamen":"Nama barang dan varian"}</th><th>Saldo</th></tr></thead><tbody>
          {visibleStock.map(s=><tr key={s.key}><td>{stockName(s)}</td><td>{nf.format(s.quantity)} {unit(s)}</td></tr>)}
        </tbody></table></div> : <p className="acc-empty">{search?"Tidak ada stok terdaftar yang cocok.":category==="product"?"Belum ada produk TIDIGO yang tercatat di center ini.":category==="filament"?"Belum ada barcode filamen yang terhubung.":"Belum ada saldo perlengkapan yang disahkan."}</p>}
      </section>}
      {category==="filament" && staff && !data.snapshot && <CenterFilamentOpening busy={busy} save={save}/>}
      {category==="product" && <CenterProductForm products={products} staff={staff} busy={busy} save={save}/>}
      {category==="accessory" && data.snapshot && data.snapshot.accessories.length > 0 && !data.ready && <section className="acc-panel"><h2>Perlengkapan dalam dokumen opname</h2>
        <p>Saldo awal menunggu pengesahan. Kiriman sebelumnya sudah termasuk dalam hitungan fisik.</p>
        <div className="acc-scroll"><table className="acc-table"><thead><tr><th>Perlengkapan</th><th>Stok Awal di Excel</th><th>Kiriman {data.snapshot.deliveryDay}</th></tr></thead>
        <tbody>{data.snapshot.accessories.filter(r=>r.label.toLowerCase().includes(search.toLowerCase())).map(r=><tr key={r.label}><td>{r.label}</td><td>{r.physical}</td><td>{r.delivery}</td></tr>)}</tbody></table></div></section>}
      
      {staff && <CenterStockEditor key={category} kind={category} data={data} busy={busy} save={save}/>}</>}
    {tab==="Riwayat Stok" && <><CenterHistory history={data.history}/>{staff && data.ready && <CenterReport key={selected} branch={selected}/>}</>}
    {tab==="Stok Opname" && <>{staff && <CenterImport snapshot={data.snapshot?.accessories.length ? data.snapshot : null} ready={data.ready} busy={busy} save={save}/>}
      <section className="acc-panel"><h2>Catat hasil hitung fisik</h2><StockCountForm stock={data.stock} busy={busy} save={save}/></section><section className="acc-panel"><h2>Pemeriksaan hasil opname</h2>
      {!data.counts.length && <p className="acc-empty">Belum ada hasil hitung yang diajukan.</p>}
      {data.counts.map(c=><article className="center-count" key={c.id}><strong>{c.label}</strong><p>Sistem {c.book} · Fisik {c.physical} · Selisih {nf.format(c.physical-c.book)} {c.unit}</p><small>{c.actor} · {formatDate(c.at)} · {c.note}</small>
      <p>{c.state==="PENDING"?"Menunggu pemeriksaan":(c.state==="APPROVED"?"Disetujui":"Ditolak")+" · "+c.reviewer}</p>{staff && c.state==="PENDING" && <div className="acc-tools">{[true,false].map(approve=><button key={String(approve)} disabled={busy} className="button secondary" onClick={()=>save({action:"review",countId:c.id,approve},approve?"Saldo opname disahkan.":"Hitungan ditolak.")}>{approve?"Setujui saldo":"Tolak hitungan"}</button>)}</div>}</article>)}</section></>}
    </div>}
    {scanning && dir && <CameraBarcodeScanner contextLabel="STOK CENTER" copy={scanCopy} onClose={()=>setScanning(false)} onDetected={text=>{setScanning(false);openSpool(readSpoolCode(text,selected),dir.branches);}}/>}</div>;
}
