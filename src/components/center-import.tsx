"use client";
import { useState } from "react";
import type { Snapshot } from "@/lib/center-data";
import { jakartaDay } from "@/lib/accessory-data";
import { readCenterWorkbook } from "@/lib/center-workbook";
export type SaveCenter = (data:Record<string,unknown>,message:string)=>Promise<boolean>;
export default function CenterImport({snapshot,ready,busy,save}:{snapshot:Snapshot|null;ready:boolean;busy:boolean;save:SaveCenter}) {
  const [draft,setDraft]=useState<Pick<Snapshot,"accessories"|"spools">|null>(null);
  const [day,setDay]=useState(""),[deliveryDay,setDeliveryDay]=useState(""),[err,setErr]=useState("");
  const [physical,setPhysical]=useState<Record<string,string>>({}),[confirmed,setConfirmed]=useState(false);
  const data=snapshot??draft;
  return <details className="acc-panel"><summary>{snapshot?"Dokumen opname awal":"Impor opname awal dari Excel"}</summary>
    {!snapshot && <div className="acc-form"><label>Workbook stock opname (.xlsx)<input type="file" accept=".xlsx" disabled={busy} onChange={async e=>{
      const file=e.target.files?.[0];setDraft(null);setErr("");if(!file)return;
      try{setDraft(await readCenterWorkbook(file));}catch(ex){setErr(ex instanceof Error?ex.message:"Excel gagal dibaca.");}
    }}/></label></div>}
    {err && <p role="alert" className="acc-message acc-error">{err}</p>}
    {data && <><p>{data.spools.length} baris filamen · {data.spools.reduce((sum,r)=>sum+r.grams,0).toLocaleString("id-ID")} g · {data.accessories.length} jenis perlengkapan</p>
    <div className="acc-scroll"><table className="acc-table"><thead><tr><th>Perlengkapan</th><th>Stok Awal di Excel</th><th>Kiriman sebelumnya</th>{snapshot && !ready && <th>Fisik disahkan</th>}</tr></thead>
    <tbody>{data.accessories.map(r=><tr key={r.label}><td>{r.label}</td><td>{r.physical}</td><td>{r.delivery}</td>{snapshot && !ready && <td><input type="number" aria-label={"Jumlah fisik "+r.label} min="0" step="1" value={physical[r.label]??String(r.physical)} onChange={e=>{setConfirmed(false);setPhysical({...physical,[r.label]:e.target.value});}}/></td>}</tr>)}</tbody></table></div>
    {!snapshot ? <form className="acc-form" onSubmit={async e=>{e.preventDefault();await save({action:"snapshot",...data,day,deliveryDay},"Dokumen tersimpan. Kiriman historis tidak menambah saldo.");}}>
      <div className="acc-columns"><label>Tanggal hitung fisik<input type="date" required max={jakartaDay()} value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Tanggal kiriman yang sudah termasuk<input type="date" required max={day||jakartaDay()} value={deliveryDay} onChange={e=>setDeliveryDay(e.target.value)}/></label></div>
      <button disabled={busy} className="button primary">Simpan dokumen dan riwayat kiriman</button></form> : <>
      <p>Hitung fisik {snapshot.day} · Kiriman {snapshot.deliveryDay} sudah termasuk.</p>
      {!ready && <form className="acc-form" onSubmit={async e=>{e.preventDefault();const items=data.accessories.map(r=>({label:r.label,quantity:Number(physical[r.label]??r.physical)}));
        if(Object.values(physical).some(v=>v.trim()==="") || items.some(r=>!Number.isSafeInteger(r.quantity)||r.quantity<0)){setErr("Periksa jumlah fisik pada setiap baris.");return;}
        await save({action:"opening",items},"Saldo awal perlengkapan disahkan.");}}>
        <label><span><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Saya telah memeriksa jumlah fisik setiap barang setelah kiriman.</span></label>
        <button disabled={busy||!confirmed} className="button primary">Sahkan saldo awal perlengkapan</button></form>}
      {ready && <p>Saldo operasional sudah tersedia. Gunakan Stok Opname untuk memeriksa perbedaan.</p>}
    </>}</>}
  </details>;
}
