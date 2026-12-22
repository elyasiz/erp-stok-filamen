"use client";
import { useEffect, useRef, useState } from "react";
import { Boxes, Layers, Package, ClipboardCheck, History, MapPin, LayoutDashboard } from "lucide-react";
import { useAuth } from "./auth-provider";
import { isStaff } from "@/lib/account-types";
import { centerLabel, classNeeds, recapRows, recapWeek, stockCategories, type Directory, type CenterDetail, type CenterStock } from "@/lib/center-data";
import { movementLabels, usageGroups } from "@/lib/accessory-data";
import { formatDate } from "./report-state";
import ProcurementView, { type RequestItem } from "./procurement-view";
import CenterNeeds from "./center-needs";
import { CenterRecap, SpoolUsage } from "./center-recap";
import CenterImport, { type SaveCenter } from "./center-import";
import "./accessories.css";
import "./center.css";
import CenterStockEditor from "./center-stock-editor";
import CenterManagement from "./center-management";
import CenterProductForm from "./center-product-form";
import CenterFilamentOpening from "./center-filament-opening";

const tabs=[["Ringkasan",LayoutDashboard],[stockCategories.filament,Layers],["Kebutuhan Kelas",Boxes],[stockCategories.product,Package],["Riwayat Stok",History],["Stok Opname",ClipboardCheck]] as const;
const nf=new Intl.NumberFormat("id-ID");
const unit=(s:CenterStock)=>s.kind==="filament"?"g":"unit";
const stockName=(s:CenterStock)=>s.kind==="filament"?s.code+" · "+s.label+" "+s.color:s.label;
const eventLabels:Record<string,string>={...movementLabels,PRODUCT_OPEN:"Saldo awal produk",PRODUCT_IN:"Produk masuk",PRODUCT_OUT:"Produk keluar",PRODUCT_COUNT:"Opname produk",HISTORICAL_RECEIPT:"Kiriman historis",CENTER_STOCKTAKE:"Koreksi opname",GRAM:"Perubahan gram",USAGE_COMPLETED:"Pemakaian filamen",SPOOL_USED:"Pemakaian filamen",SPOOL_RECEIVED:"Filamen diterima",USAGE_CORRECTION_APPROVED:"Koreksi penggunaan",STOCK_UPDATED:"Perubahan stok",STOCK_DELETED:"Spool dihapus"};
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
  const [tab,setTab]=useState("Ringkasan"),[action,setAction]=useState(""),[ask,setAsk]=useState<RequestItem|undefined>(),[rev,setRev]=useState(0);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[search,setSearch]=useState("");
  const pending=useRef({key:"",id:""}), flight=useRef(false);
  const displayName=(name:string)=>dir?.branches.find(b=>b.name===name)?.displayName || centerLabel(name);
  const defaultCenter=dir?.branches.length===1 ? dir.branches[0].name : "";
  const selected=staff ? (branch??defaultCenter) : (dir?.branches[0]?.name??"");
  const key=selected+"#"+rev,data=entry?.branch===selected?entry.data:null;
  useEffect(()=>{const c=new AbortController();read<Directory>("",c.signal).then(r=>{if(!c.signal.aborted)setDir(r);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[rev]);
  useEffect(()=>{if(!selected)return;const c=new AbortController();read<CenterDetail>(selected,c.signal).then(r=>{if(!c.signal.aborted)setEntry({branch:selected,data:r});}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[key,selected]);
  function choose(v:string){setBranch(v);setAction("");setTab("Ringkasan");setNotice("");setError("");setSearch("");}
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
  const needs=data?classNeeds(data):[], shortages=needs.filter(n=>n.status==="SHORT"||n.status==="UNLISTED");
  const lowColors=needs.filter(n=>n.kind==="filament" && (n.stock??500)<500), lowItems=needs.filter(n=>n.kind==="accessory" && n.stock!==null && n.stock<=5);
  const week=recapWeek(), recapDue=!!data?.ready && accessories.length>0 && (data.recap?.week??"")<week.start;
  const last=data?.counts.filter(r=>r.state==="APPROVED").sort((a,b)=>b.at.localeCompare(a.at))[0];
  return <div className="acc-workspace center-workspace"><div className="module-heading"><div><h1>Stok Center</h1><p>{selected?displayName(selected):"Persediaan filamen, perlengkapan kelas, dan produk TIDIGO per center."}</p></div>
    {staff && <label className="acc-branch"><MapPin size={17}/>Center<select aria-label="Pilih center" disabled={busy} value={selected} onChange={e=>choose(e.target.value)}><option value="">Semua center</option>{dir?.branches.map(b=><option key={b.name} value={b.name}>{displayName(b.name)}</option>)}</select></label>}</div>
    {error && <p className="acc-message acc-error" role="alert">{error} <button className="acc-text" onClick={()=>{setError("");setRev(v=>v+1);}}>Muat ulang</button></p>}
    {notice && <p className="acc-message" role="status">{notice}</p>}
    {!dir && !error && <p role="status">Memuat center…</p>}
    {dir && !selected && (staff?<><section className="acc-panel"><h2>Semua center</h2><div className="acc-scroll"><table className="acc-table"><thead><tr><th>Center</th><th>Stok filamen</th><th>Perlengkapan kelas</th><th>Produk TIDIGO</th><th>Kiriman berjalan</th></tr></thead><tbody>
    {dir.branches.map(b=><tr key={b.name}><td><button className="acc-text" onClick={()=>choose(b.name)}>{displayName(b.name)}</button></td><td>{nf.format(b.grams)} g{b.unlinked>0 && <small>{b.unlinked} gulungan</small>}</td><td>{b.ready?nf.format(b.units)+" unit":"Belum disahkan"}{b.low>0 && <small>{b.low} barang dilaporkan hampir habis</small>}{b.ready && (b.recapWeek??"")<week.start && <small>Rekap {week.label} belum diisi</small>}</td><td>{b.productItems ? nf.format(b.productUnits)+" unit" : "Belum ada produk"}</td><td>{b.shipping}</td></tr>)}</tbody></table></div></section>
    <details className="acc-panel"><summary>Tambah center</summary><form className="acc-form" onSubmit={async e=>{e.preventDefault();const name=String(new FormData(e.currentTarget).get("name")).trim().replace(/\s+/g," ").toUpperCase();if(await save({action:"create",branch:name},"Center tersedia."))choose(name);}}><label>Nama center<input required maxLength={60} name="name"/></label><button disabled={busy} className="button primary">Simpan center</button></form></details></>:<p className="acc-panel">Akun Anda belum terhubung ke center. Minta Admin Stok memilih akun Anda di Penugasan coach.</p>)}
    {selected && !data && !error && <p role="status">Memuat stok {displayName(selected)}…</p>}
    {data && <div key={selected} className="center-sections">
    <nav className="acc-tabs" aria-label="Bagian stok center">{tabs.map(([title,Icon])=><button key={title} aria-current={tab===title?"page":undefined} className={tab===title?"active":""} onClick={()=>{setTab(title);setAction("");setSearch("");}}><Icon size={16}/>{title}</button>)}</nav>
    {tab==="Ringkasan" && <>{recapDue && <div className="acc-message center-recap-due" role="status"><span>Rekap perlengkapan minggu {week.label} belum diisi.</span><button className="button primary" onClick={()=>{setAsk(undefined);setAction("Rekap mingguan");}}>Isi rekap</button></div>}<div className="acc-metrics"><div><span>Stok filamen</span><strong>{nf.format(filamentGrams)} g</strong><small>{spools.length+unlinkedSpools.length} gulungan di center ini</small></div>
      <div><span>Perlengkapan kelas</span><strong>{data.ready ? nf.format(accessories.reduce((n,s)=>n+s.quantity,0))+" unit" : data.snapshot ? data.snapshot.accessories.length+" jenis" : "Belum ada saldo awal"}</strong><small>{data.ready ? accessories.length+" jenis terdaftar" : "Saldo awal menunggu pengesahan"}</small></div>
      <div><span>Produk TIDIGO</span><strong>{products.length ? nf.format(products.reduce((n,s)=>n+s.quantity,0))+" unit" : "Belum ada produk"}</strong><small>{products.length} jenis terdaftar</small></div>
      <div><span>Kiriman berjalan</span><strong>{data.shipping}</strong><small>Dikirim atau diterima sebagian</small></div></div>
      {data.snapshot && <section className="acc-panel"><h2>Hasil hitung fisik · {formatDate(data.snapshot.day+"T12:00:00+07:00",false)}</h2>
        <p>{data.snapshot.spools.filter(s=>!s.deleted).length} baris filamen dengan sisa <strong>{nf.format(data.snapshot.spools.reduce((n,s)=>n+s.grams,0))} g</strong>.</p>
        <p>{data.snapshot.accessories.length} jenis perlengkapan · {data.ready?"Saldo operasional tersedia.":"Saldo awal menunggu pemeriksaan Admin."}</p><button className="acc-text" onClick={()=>setTab(stockCategories.filament)}>Lihat filamen</button> <button className="acc-text" onClick={()=>setTab("Kebutuhan Kelas")}>Lihat perlengkapan</button></section>}
      <div className="acc-panel"><div className="acc-section-head"><h2>Operasional center</h2></div><div className="acc-tools">{["Pakai filamen","Rekap mingguan","Catat pemakaian","Terima kiriman","Ajukan barang"].map(a=><button className="button secondary" key={a} onClick={()=>{setAsk(undefined);setAction(a===action?"":a);}}>{a}</button>)}</div>
      {action==="Pakai filamen" && <SpoolUsage data={data} busy={busy} save={save}/>}
      {action==="Rekap mingguan" && (recapDue ? <CenterRecap key={week.start} rows={recapRows(data,needs)} week={week} busy={busy} save={save} onDone={()=>setAction("")}/>
        : <p>{!data.ready||!accessories.length ? "Admin perlu mengisi saldo awal perlengkapan dahulu." : "Rekap "+week.label+" sudah diisi oleh "+data.recap?.actor+" pada "+formatDate(data.recap!.at)+". Rekap berikutnya dibuka hari Sabtu."}</p>)}
      {action==="Catat pemakaian" && <><p>Opsional. Perlengkapan kelas cukup direkap seminggu sekali; gunakan ini untuk barang rusak, hilang, atau terjual.</p>
      {accessories.length>0 && <form className="acc-form" onSubmit={async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);if(await save({action:"use",label:f.get("label"),quantity:Number(f.get("quantity")),reason:f.get("reason"),note:f.get("note")},"Pemakaian perlengkapan tercatat."))form.reset();}}>
      <label>Perlengkapan<select required name="label">{accessories.map(s=><option key={s.key}>{s.label}</option>)}</select></label>
      <div className="acc-columns"><label>Jumlah unit<input type="number" name="quantity" min="1" step="1" required/></label><label>Dipakai untuk<select name="reason" required defaultValue=""><option value="">Pilih Workshop, Reguler, atau lainnya</option>{usageGroups.map(g=><optgroup key={g.label} label={g.label}>{g.reasons.map(r=><option key={r} value={r}>{movementLabels[r]}</option>)}</optgroup>)}</select></label></div>
      <label>Kegiatan atau proyek<input name="note" minLength={3} maxLength={300} required/></label><button className="button primary" disabled={busy}>Simpan pemakaian</button></form>}</>}</div>
      {(action==="Terima kiriman"||action==="Ajukan barang") && <ProcurementView onChanged={()=>setRev(v=>v+1)} key={action+selected+(ask?.label??"")} initialItem={ask} fixedCenter={selected} initialAction={action==="Ajukan barang"?"submit":"receive"}/>}
      <section className="acc-panel"><h2>Perlu perhatian</h2><p>Kurang dari kebutuhan kelas · {shortages.length?shortages.map(n=>n.label+(n.stock===null?" (belum didata)":" (kurang "+nf.format(n.short)+(n.kind==="filament"?" g)":" unit)"))).join(", "):needs.some(n=>n.status==="ENOUGH")?"Tidak ada":"Kebutuhan belum diisi"} <button className="acc-text" onClick={()=>setTab("Kebutuhan Kelas")}>Lihat kebutuhan</button></p>
      <p>Warna di bawah 500 g · {lowColors.length?lowColors.map(n=>n.label+" ("+nf.format(n.stock??0)+" g)").join(", "):"Tidak ada pada stok terdaftar"}</p>
      <p>Dilaporkan hampir habis · {data.low.length?data.low.map(l=>(needs.find(n=>n.kind==="accessory" && n.key===l.key)?.label??l.key)+" ("+l.actor+")").join(", "):"Tidak ada"}</p>
      <p>Perlengkapan tersisa 5 unit atau kurang · {lowItems.length?lowItems.map(s=>s.label+" ("+s.stock+")").join(", "):"Tidak ada pada stok terdaftar"}</p>
      <p>Opname terakhir · {last?formatDate(last.at):data.snapshot?data.snapshot.day+" (dokumen awal)":"Belum ada"}</p></section>
      {staff && <CenterManagement current={{name:selected,label:displayName(selected)}} choices={(dir?.branches??[]).map(b=>({name:b.name,label:displayName(b.name)}))} shipping={data.shipping} busy={busy} save={save} onRemoved={()=>choose("")}/>}
      {staff && <details className="acc-panel"><summary>Penugasan coach</summary><form className="acc-form" onSubmit={async e=>{e.preventDefault();await save({action:"assign",userId:new FormData(e.currentTarget).get("coach")},"Penugasan coach diperbarui.");}}><label>Coach untuk {displayName(selected)}<select required name="coach" defaultValue=""><option value="">Pilih akun coach</option>{dir?.coaches.map(c=><option value={c.id} key={c.id}>{c.name} · {c.branch?displayName(c.branch):"Belum ditugaskan"}</option>)}</select></label><button className="button secondary" disabled={busy}>Simpan penugasan</button></form></details>}</>}
    {category==="accessory" && <CenterNeeds low={data.low} rows={needs} staff={staff} busy={busy} save={save} onRequest={item=>{setAsk(item);setAction("Ajukan barang");setTab("Ringkasan");}}/>}
    {category && <>{staff && <CenterStockEditor key={category} kind={category} data={data} busy={busy} save={save}/>}{category!=="accessory" && <label className="acc-form">Cari {category==="filament"?"filamen":"produk TIDIGO"}<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
      {(category==="product" || category==="filament" && spools.length>0) && <section className="acc-panel"><h2>{category==="filament"?"Filamen TIGOLAB yang terhubung":stockCategories[category]}</h2>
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
      {category==="filament" && data.snapshot && <section className="acc-panel"><h2>Gulungan di center</h2><p>Tulis nomor gulungan di spool supaya coach memilih gulungan yang benar.</p><div className="acc-scroll"><table className="acc-table"><thead><tr><th>Gulungan</th><th>Merek / warna</th><th>Sisa</th><th>Status</th></tr></thead><tbody>{data.snapshot.spools.map((s,i)=>!s.deleted && (s.brand+" "+s.color).toLowerCase().includes(search.toLowerCase()) && <tr key={i}><td>{i+1}</td><td>{s.brand} · {s.color}</td><td>{nf.format(s.grams)} g</td><td>{data.linkedRows.includes(i+1)?"Terhubung ke TIGOLAB":s.grams===0?"Habis":s.grams<500?"Hampir habis":"Tersedia"}</td></tr>)}</tbody></table></div></section>}</>}
    {tab==="Riwayat Stok" && <section className="acc-panel"><h2>Riwayat stok center</h2>{data.history.length?<div className="acc-scroll"><table className="acc-table"><thead><tr><th>Waktu WIB / PIC</th><th>Barang / kegiatan</th><th>Perubahan</th><th>Saldo akhir</th></tr></thead><tbody>{data.history.map((r,i)=><tr key={i}><td>{formatDate(r.at)}<small>{r.actor}</small></td><td>{r.label}<small>{eventLabels[r.reason]??r.reason} · {r.note}</small></td><td>{r.delta==null?"Sudah termasuk opname":nf.format(r.delta)+" "+r.unit}</td><td>{r.balance==null?"—":nf.format(r.balance)+" "+r.unit}</td></tr>)}</tbody></table></div>:<p className="acc-empty">Belum ada riwayat stok.</p>}</section>}
    {tab==="Stok Opname" && <>{staff && <CenterImport snapshot={data.snapshot?.accessories.length ? data.snapshot : null} ready={data.ready} busy={busy} save={save}/>}
      <section className="acc-panel"><h2>Catat hasil hitung fisik</h2><StockCountForm stock={data.stock} busy={busy} save={save}/></section><section className="acc-panel"><h2>Pemeriksaan hasil opname</h2>
      {!data.counts.length && <p className="acc-empty">Belum ada hasil hitung yang diajukan.</p>}
      {data.counts.map(c=><article className="center-count" key={c.id}><strong>{c.label}</strong><p>Sistem {c.book} · Fisik {c.physical} · Selisih {nf.format(c.physical-c.book)} {c.unit}</p><small>{c.actor} · {formatDate(c.at)} · {c.note}</small>
      <p>{c.state==="PENDING"?"Menunggu pemeriksaan":(c.state==="APPROVED"?"Disetujui":"Ditolak")+" · "+c.reviewer}</p>{staff && c.state==="PENDING" && <div className="acc-tools">{[true,false].map(approve=><button key={String(approve)} disabled={busy} className="button secondary" onClick={()=>save({action:"review",countId:c.id,approve},approve?"Saldo opname disahkan.":"Hitungan ditolak.")}>{approve?"Setujui saldo":"Tolak hitungan"}</button>)}</div>}</article>)}</section></>}
    </div>}</div>;
}
