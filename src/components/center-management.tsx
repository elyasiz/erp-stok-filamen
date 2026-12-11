"use client";
import { useState } from "react";
import type { SaveCenter } from "./center-import";

type Choice = {name: string; label: string};

export default function CenterManagement({current, choices, shipping, busy, save, onRemoved}: {
  current: Choice; choices: Choice[]; shipping: number; busy: boolean;
  save: SaveCenter; onRemoved: () => void;
}) {
  const [label, setLabel] = useState(current.label);
  const [destination, setDestination] = useState("");
  const [moveOpen,setMoveOpen] = useState(false);
  return <details className="acc-panel"><summary>Kelola center</summary>
    <form className="acc-form" onSubmit={async event => {
      event.preventDefault();
      await save({action:"rename", label:label.trim()}, "Nama tampilan center diperbarui.");
    }}>
      <label>Nama tampilan center<input required maxLength={60} value={label} onChange={e=>setLabel(e.target.value)}/></label>
      <button className="button secondary" disabled={busy || !label.trim() || label.trim()===current.label}>Simpan nama center</button>
    </form>
    <details><summary>Hapus dari daftar center</summary>
      <form className="acc-form" onSubmit={async event=>{
        event.preventDefault();
        if (await save({action:"archive", destination:destination || null, moveOpen}, "Center dihapus dari daftar.")) onRemoved();
      }}>
        <p>Riwayat transaksi tetap tersimpan. Center yang memiliki stok atau penugasan aktif perlu diselesaikan terlebih dahulu.</p>
        <label><span><input type="checkbox" checked={moveOpen} onChange={e=>setMoveOpen(e.target.checked)}/> Pindahkan juga semua pengajuan terbuka ke center tujuan</span></label>
        {(shipping>0 || moveOpen) && <label>Center tujuan pengadaan ({shipping} kiriman berjalan)<select required value={destination} onChange={e=>setDestination(e.target.value)}>
          <option value="">Pilih center tujuan</option>
          {choices.filter(item=>item.name!==current.name).map(item=><option key={item.name} value={item.name}>{item.label}</option>)}
        </select></label>}
        <button className="button secondary" disabled={busy || ((shipping>0 || moveOpen) && !destination)}>Hapus {current.label} dari daftar</button>
      </form>
    </details>
  </details>;
}
