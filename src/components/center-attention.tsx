"use client";
import { useState } from "react";
import { needName, needPurpose, type AttentionRow } from "@/lib/center-data";
import type { RequestItem } from "./procurement-view";
import { Swatch } from "./center-spools";

const nf = new Intl.NumberFormat("id-ID"), limit = 6;

export default function CenterAttention({rows, listed, unset, onRequest, onNeeds}: {
  rows: AttentionRow[]; listed: number; unset: number; onRequest: (item: RequestItem) => void; onNeeds: () => void;
}) {
  const [all,setAll] = useState(false);
  return <section className="acc-panel"><div className="acc-section-head"><h2>Perlu perhatian{rows.length > 0 && <span className="center-count-badge">{rows.length}</span>}</h2>
    <button className="acc-text" onClick={onNeeds}>Lihat kebutuhan kelas</button></div>
    {rows.length ? <ul className="center-attention">{(all ? rows : rows.slice(0,limit)).map(({need,reporter}) => {
      const unit = need.kind === "filament" ? "g" : "unit", total = (need.workshop ?? 0) + (need.regular ?? 0);
      return <li key={need.kind + need.key}>
        <div className="center-item"><strong>{need.kind === "filament" && <Swatch name={need.label}/>}{needName(need)}</strong>
          <small>{need.stock === null ? "Belum ada di stok" : total > 0 ? "Stok " + nf.format(need.stock) + " dari kebutuhan " + nf.format(total) + " " + unit : "Sisa " + nf.format(need.stock) + " " + unit}{reporter && ", dilaporkan " + reporter}</small></div>
        <span className={"center-need-status " + (need.short > 0 || need.stock === 0 ? "short" : "low")}>{need.short > 0 ? "Kurang " + nf.format(need.short) + " " + unit : need.stock === 0 ? "Habis" : "Hampir habis"}</span>
        <button className="center-mini" aria-label={"Ajukan " + needName(need)} onClick={() => onRequest({category:need.kind === "filament" ? "FILAMENT" : "ACCESSORY",label:needName(need),purpose:needPurpose(need)})}>Ajukan</button>
      </li>;})}</ul> : <p className="acc-empty">{listed ? "Semua stok aman." : "Belum ada stok yang tercatat di center ini."}</p>}
    {rows.length > limit && <button className="acc-text" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Tampilkan lebih sedikit" : "Tampilkan " + (rows.length - limit) + " lainnya"}</button>}
    {unset > 0 && <p className="center-note">{unset} barang belum punya angka kebutuhan, jadi kekurangannya belum bisa dihitung.</p>}
  </section>;
}
