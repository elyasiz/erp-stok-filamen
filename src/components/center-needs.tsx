"use client";
import { useState } from "react";
import { needName as title, needPurpose, type LowReport, type NeedKind, type NeedRow } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";
import type { RequestItem } from "./procurement-view";
import { Swatch } from "./center-spools";

type Filter = "all" | "workshop" | "regular";
const filters: [Filter, string][] = [["all","Semua kelas"],["workshop","Workshop"],["regular","Reguler"]];
const states = [["","Semua"],["SHORT","Kurang"],["ENOUGH","Cukup"],["UNSET","Belum diisi"],["UNLISTED","Belum ada di stok"]] as const;
const nf = new Intl.NumberFormat("id-ID");
const unit = (kind: NeedKind) => kind==="filament" ? "g" : "unit";

function NeedForm({row, filter, busy, save, onClose}: {
  row: NeedRow | null; filter: Filter; busy: boolean; save: SaveCenter; onClose: () => void;
}) {
  const [kind,setKind] = useState<NeedKind>(row?.kind ?? "accessory");
  const [workshop,setWorkshop] = useState(row ? row.workshop!==null : filter!=="regular");
  const [regular,setRegular] = useState(row ? row.regular!==null : filter!=="workshop");
  return <form className="acc-form center-need-form" onSubmit={async e=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    if(await save({action:"need",kind,label:row?.label ?? f.get("label"),
      workshop:workshop ? Number(f.get("workshop")) : null, regular:regular ? Number(f.get("regular")) : null},"Kebutuhan kelas tersimpan.")) onClose();
  }}>
    <h3>{row ? "Jumlah minimal yang harus tersedia" : "Tambah barang kebutuhan"}</h3>
    {!row && <div className="acc-columns"><label>Jenis<select value={kind} onChange={e=>setKind(e.target.value as NeedKind)}><option value="accessory">Perlengkapan</option><option value="filament">Filamen (per warna)</option></select></label>
      <label>{kind==="filament"?"Warna":"Nama barang dan varian"}<input autoFocus required name="label" maxLength={kind==="filament"?60:90}/></label></div>}
    <div className="acc-columns">
      {([["workshop","Workshop",workshop,setWorkshop,row?.workshop],["regular","Reguler",regular,setRegular,row?.regular]] as const).map(([name,label,on,set,value])=><div className="center-need-class" key={name}>
        <label className="center-need-check"><input type="checkbox" checked={on} onChange={e=>set(e.target.checked)}/> Dipakai kelas {label}</label>
        {on && <label>Kebutuhan {label} ({unit(kind)})<input required name={name} type="number" min="0" max="1000000" step="1" defaultValue={value ?? 0}/></label>}
      </div>)}
    </div>
    {!workshop && !regular && <p role="alert">Pilih Workshop, Reguler, atau keduanya.</p>}
    <div className="acc-tools"><button className="button primary" disabled={busy || (!workshop && !regular)}>Simpan kebutuhan</button>
      <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Batal</button>
      {row?.stock===null && <button type="button" className="acc-text" disabled={busy} onClick={async()=>{
        if(await save({action:"need",kind:row.kind,label:row.label,remove:true},"Barang dikeluarkan dari daftar kebutuhan.")) onClose();
      }}>Hapus dari daftar</button>}</div>
  </form>;
}

export default function CenterNeeds({rows, low, staff, busy, save, onRequest}: {
  rows: NeedRow[]; low: LowReport[]; staff: boolean; busy: boolean; save: SaveCenter; onRequest: (item: RequestItem) => void;
}) {
  const [filter,setFilter] = useState<Filter>("all"), [state,setState] = useState<string>(""), [search,setSearch] = useState("");
  const [editing,setEditing] = useState("");
  const inClass = rows.filter(r=>filter==="all" || r[filter]!==null);
  const count = (status: string) => inClass.filter(r=>!status || r.status===status).length;
  const active = count(state) ? state : "";
  const visible = inClass.filter(r=>(!active || r.status===active) && title(r).toLowerCase().includes(search.toLowerCase()));
  const id = (r: NeedRow) => r.kind+":"+r.key;
  const split = (r: NeedRow) => ([["Workshop",r.workshop],["Reguler",r.regular]] as const).flatMap(([name,value])=>value ? [name+" "+nf.format(value)] : []).join(", ");
  const item = (r: NeedRow) => {
    const report = r.kind==="accessory" ? low.find(l=>l.key===r.key) : undefined, total = (r.workshop ?? 0) + (r.regular ?? 0);
    return <li key={id(r)}><div className="center-need-row">
      <div className="center-item"><strong>{r.kind==="filament" && <Swatch name={r.label}/>}{r.label}</strong>
        {r.kind==="accessory" && r.items>1 && <small>Gabungan {r.items} jenis</small>}{report && <small className="center-flag">Dilaporkan hampir habis oleh {report.actor}</small>}</div>
      <div className="center-level"><span><b>{r.stock===null ? "–" : nf.format(r.stock)}</b>{total>0 && " dari "+nf.format(total)} {unit(r.kind)}</span>
        {total>0 && <><i className={r.short>0 ? "short" : undefined}><i style={{width:Math.min(100,(r.stock ?? 0)/total*100)+"%"}}/></i><small>{split(r)}</small></>}</div>
      <span className={"center-need-status "+r.status.toLowerCase()}>{r.status==="SHORT" ? "Kurang "+nf.format(r.short)+" "+unit(r.kind) : r.status==="ENOUGH" ? "Cukup" : r.status==="UNLISTED" ? "Belum ada di stok" : "Belum diisi"}</span>
      <div className="center-need-actions">
        {(r.status==="SHORT" || r.status==="UNLISTED") && <button className="center-mini strong" aria-label={"Ajukan "+title(r)} onClick={()=>onRequest({category:r.kind==="filament"?"FILAMENT":"ACCESSORY",label:title(r),purpose:filter==="workshop"?"WORKSHOP":filter==="regular"?"REGULAR":needPurpose(r)})}>Ajukan</button>}
        {staff && <button className="center-mini" disabled={busy} aria-expanded={editing===id(r)} aria-label={"Atur kebutuhan "+title(r)} onClick={()=>setEditing(editing===id(r)?"":id(r))}>Atur</button>}
        {r.kind==="accessory" && r.stock!==null && <button className="center-mini" disabled={busy} aria-label={(report?"Batalkan laporan ":"Laporkan hampir habis ")+title(r)} onClick={()=>void save({action:"low",key:r.key,active:!report},report?"Laporan dibatalkan.":title(r)+" dilaporkan hampir habis.")}>{report?"Batalkan laporan":"Lapor menipis"}</button>}</div></div>
      {staff && editing===id(r) && <NeedForm row={r} filter={filter} busy={busy} save={save} onClose={()=>setEditing("")}/>}
    </li>;
  };
  return <section className="acc-panel">
    <div className="acc-section-head"><div><h2>Kebutuhan kelas</h2><p>Stok dipakai bersama. Status dihitung dari total kebutuhan Workshop dan Reguler.</p></div>
      {staff && <button className="button secondary" disabled={busy} onClick={()=>setEditing(editing==="new"?"":"new")}>Tambah barang</button>}</div>
    {staff && editing==="new" && <NeedForm key={"new"+filter} row={null} filter={filter} busy={busy} save={save} onClose={()=>setEditing("")}/>}
    <div className="center-need-tools"><div className="center-segment" role="group" aria-label="Jenis kelas">{filters.map(([key,label])=>
      <button key={key} type="button" aria-pressed={filter===key} onClick={()=>{setFilter(key);setEditing("");}}>{label}</button>)}</div>
      <input className="center-search" type="search" aria-label="Cari barang" placeholder="Cari barang" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <div className="center-chips" role="group" aria-label="Status kebutuhan">{states.filter(([key])=>!key || count(key)>0).map(([key,label])=>
      <button key={key} type="button" aria-pressed={active===key} onClick={()=>{setState(key);setEditing("");}}>{label} <b>{count(key)}</b></button>)}</div>
    {([["accessory","Perlengkapan"],["filament","Filamen per warna"]] as const).map(([kind,label])=>{
      const list=visible.filter(r=>r.kind===kind);
      return list.length>0 && <div key={kind}><h3>{label}</h3><ul className="center-need-list">{list.map(item)}</ul></div>;
    })}
    {!visible.length && <p className="acc-empty">{search ? "Tidak ada barang yang cocok." : filter==="regular" ? "Belum ada barang untuk kelas Reguler." : "Belum ada barang di center ini."}</p>}
  </section>;
}
