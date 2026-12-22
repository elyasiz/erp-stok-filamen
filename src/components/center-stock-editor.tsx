"use client";
import { useState } from "react";
import { stockCategories, type CenterDetail, type CenterStock } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";

type Kind = CenterStock["kind"];
type Row = {kind: Kind | "manual"; key: string | number; label: string; color: string; quantity: number; title: string};

export default function CenterStockEditor({kind, data, busy, save}: {
  kind: Kind; data: CenterDetail; busy: boolean; save: SaveCenter;
}) {
  const [mode,setMode] = useState<"add"|"edit"|"remove">("add");
  const [selected,setSelected] = useState("");
  const [version,setVersion] = useState(0);
  const filament = kind==="filament";
  const unit = filament ? "g" : "unit";
  const rows: Row[] = data.stock.filter(s=>s.kind===kind).map(s=>({...s,title:[s.code,s.label,s.color].filter(Boolean).join(" · ")}));
  if (filament) data.snapshot?.spools.forEach((s,i)=>{
    if (!s.deleted && !data.linkedRows.includes(i+1)) rows.push({kind:"manual",key:i+1,label:s.brand,color:s.color,
      quantity:s.grams,title:`#${i+1} · ${s.brand} · ${s.color}`});
  });
  const row = rows.find(r=>String(r.key)===selected);
  return <details className="acc-panel"><summary>Kelola barang · {stockCategories[kind]}</summary>
    <form className="acc-form" onSubmit={async e=>{
      e.preventDefault();
      const f=new FormData(e.currentTarget);
      if (mode!=="add" && !row) return;
      const ok=await save({action:"manageItem", mode, kind:row?.kind ?? (filament?"manual":kind),
        key:row?.key,oldLabel:row?.label,oldColor:row?.color,oldQuantity:row?.quantity,
        label:f.get("label"),color:f.get("color"),quantity:Number(f.get("quantity"))},
        mode==="remove"?"Barang dihapus dari stok center.":"Barang tersimpan di stok center.");
      if(ok){setSelected("");setVersion(v=>v+1);}
    }}>
      <label>Tindakan<select value={mode} disabled={busy} onChange={e=>{
        setMode(e.target.value as typeof mode);setSelected("");
      }}><option value="add">Tambah barang</option><option value="edit">Edit barang</option><option value="remove">Hapus barang</option></select></label>
      {mode!=="add" && <label>Pilih barang<select required disabled={busy} value={selected} onChange={e=>setSelected(e.target.value)}>
        <option value="">Pilih barang</option>{rows.map(r=><option value={r.key} key={r.key}>{r.title} · {r.quantity} {unit}</option>)}
      </select></label>}
      {(mode==="add" || row) && <div className="acc-form" key={[mode,selected,version].join(":")}>
        {mode==="remove" ? <p>{row?.kind==="filament"?"Barcode akan dilepas dari center.":"Barang akan dihapus dari daftar stok aktif center."} Riwayat tersimpan.</p> : <>
          <label>{filament?"Merek atau nama filamen":"Nama barang dan varian"}<input required name="label" maxLength={filament?100:90} defaultValue={row?.label}/></label>
          {filament && <label>Warna<input required name="color" maxLength={60} defaultValue={row?.color}/></label>}
          <label>Saldo ({unit})<input required name="quantity" type="number" min="0" max={filament?100000:1000000}
            step={filament?"0.01":"1"} defaultValue={row?.quantity}/></label>
        </>}
        <button disabled={busy} className="button primary">{mode==="remove"?"Konfirmasi hapus barang":"Simpan barang"}</button>
      </div>}
    </form>
  </details>;
}
