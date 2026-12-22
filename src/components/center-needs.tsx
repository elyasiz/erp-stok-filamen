"use client";
import { useState } from "react";
import type { LowReport, NeedKind, NeedRow } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";
import type { RequestItem } from "./procurement-view";

type Filter = "all" | "workshop" | "regular";
const filters: [Filter, string][] = [["all","Semua"],["workshop","Kebutuhan Workshop"],["regular","Kebutuhan Reguler"]];
const nf = new Intl.NumberFormat("id-ID");
const unit = (kind: NeedKind) => kind==="filament" ? "g" : "unit";
const title = (row: Pick<NeedRow,"kind"|"label">) => row.kind==="filament" ? "Filamen " + row.label : row.label;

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
    <h3>{row ? "Atur kebutuhan · " + title(row) : "Tambah barang kebutuhan"}</h3>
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
  const [filter,setFilter] = useState<Filter>("all"), [search,setSearch] = useState("");
  const [editing,setEditing] = useState("");
  const inClass = rows.filter(r=>filter==="all" || r[filter]!==null);
  const visible = inClass.filter(r=>title(r).toLowerCase().includes(search.toLowerCase()));
  const count = (status: NeedRow["status"]) => inClass.filter(r=>r.status===status).length;
  const id = (r: NeedRow) => r.kind+":"+r.key;
  const report = (r: NeedRow) => r.kind==="accessory" ? low.find(l=>l.key===r.key) : undefined;
  const amount = (value: number | null, r: NeedRow) => value===null ? "–" : value===0 ? "Belum diisi" : nf.format(value)+" "+unit(r.kind);
  const columns = (filter==="all" ? 4 : 3) + 2;
  return <section className="acc-panel">
    <div className="acc-section-head"><div><h2>Kebutuhan kelas</h2><p>Stok dipakai bersama. Status dihitung dari total kebutuhan Workshop dan Reguler.</p></div>
      {staff && <button className="button secondary" disabled={busy} onClick={()=>setEditing(editing==="new"?"":"new")}>Tambah barang kebutuhan</button>}</div>
    <div className="acc-tools center-need-filter" role="group" aria-label="Jenis kebutuhan">{filters.map(([key,label])=>
      <button key={key} type="button" className="button secondary" aria-pressed={filter===key} onClick={()=>{setFilter(key);setEditing("");}}>{label}</button>)}</div>
    <p role="status">{inClass.length} barang · {count("SHORT")} kurang · {count("UNLISTED")} belum didata · {count("UNSET")} kebutuhan belum diisi</p>
    {staff && editing==="new" && <NeedForm key={"new"+filter} row={null} filter={filter} busy={busy} save={save} onClose={()=>setEditing("")}/>}
    <label className="acc-form">Cari barang<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {visible.length ? <div className="acc-scroll"><table className="acc-table center-need-table"><thead><tr><th>Barang</th><th>Stok</th>
      {filter!=="regular" && <th>Workshop</th>}{filter!=="workshop" && <th>Reguler</th>}<th>Status</th><th>Tindakan</th></tr></thead>
      {visible.map(r=><tbody key={id(r)}><tr><td>{title(r)}{r.kind==="accessory" && r.items>1 && <small>Gabungan {r.items} jenis</small>}{report(r) && <small>Dilaporkan hampir habis oleh {report(r)!.actor}</small>}</td><td>{r.stock===null ? "–" : nf.format(r.stock)+" "+unit(r.kind)}</td>
        {filter!=="regular" && <td>{amount(r.workshop,r)}</td>}{filter!=="workshop" && <td>{amount(r.regular,r)}</td>}
        <td><span className={"center-need-status "+r.status.toLowerCase()}>{r.status==="SHORT" ? "Kurang "+nf.format(r.short)+" "+unit(r.kind) : r.status==="ENOUGH" ? "Cukup" : r.status==="UNLISTED" ? "Belum didata" : "Belum diisi"}</span></td>
        <td><div className="acc-tools">{staff && <button className="acc-text" disabled={busy} aria-label={"Atur kebutuhan "+title(r)} onClick={()=>setEditing(editing===id(r)?"":id(r))}>Atur</button>}
          {(r.status==="SHORT" || r.status==="UNLISTED") && <button className="acc-text" aria-label={"Minta "+title(r)} onClick={()=>onRequest({category:r.kind==="filament"?"FILAMENT":"ACCESSORY",label:title(r)})}>Minta</button>}
          {r.kind==="accessory" && r.stock!==null && <button className="acc-text" disabled={busy} aria-label={(report(r)?"Batalkan laporan ":"Laporkan hampir habis ")+title(r)} onClick={()=>void save({action:"low",key:r.key,active:!report(r)},report(r)?"Laporan dibatalkan.":title(r)+" dilaporkan hampir habis.")}>{report(r)?"Batalkan laporan":"Hampir habis"}</button>}</div></td></tr>
        {staff && editing===id(r) && <tr><td colSpan={columns}><NeedForm row={r} filter={filter} busy={busy} save={save} onClose={()=>setEditing("")}/></td></tr>}
      </tbody>)}</table></div>
      : <p className="acc-empty">{search ? "Tidak ada barang yang cocok." : filter==="regular" ? "Belum ada barang untuk kelas Reguler." : "Belum ada barang di center ini."}</p>}
  </section>;
}
