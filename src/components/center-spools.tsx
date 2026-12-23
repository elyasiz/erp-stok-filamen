"use client";
import { useState } from "react";
import type { CenterDetail } from "@/lib/center-data";
import { filamentColor } from "@/lib/filament-color";

const nf = new Intl.NumberFormat("id-ID");
const filters = [["all","Semua"],["low","Hampir habis"],["empty","Habis"]] as const;

export function Swatch({name}: {name: string}) {
  const color = filamentColor(name);
  return <span className={"center-swatch" + (color ? "" : " unknown")} style={color ? {background:color} : undefined} aria-hidden="true"/>;
}

/** Gulungan dilihat dari samping: tebal lilitan mengikuti sisa gram dari 1 kg. */
function Spool({number, color, grams}: {number: number; color: string; grams: number}) {
  const hub = 21, winding = 24 * Math.min(1, Math.max(0, grams) / 1000), fill = filamentColor(color);
  return <svg className="center-spool-art" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="48" className="flange"/>
    {winding > 0 && <><circle cx="50" cy="50" r={hub + winding} fill={fill ?? "#b9bfb4"} className="winding"/>
      {[.34,.67].map(step => <circle key={step} cx="50" cy="50" r={hub + winding * step} className="turn"/>)}</>}
    <circle cx="50" cy="50" r={hub} className="hub"/>
    <text x="50" y="51" textAnchor="middle" dominantBaseline="middle">{number}</text>
  </svg>;
}

export default function SpoolShelf({data, busy, onUse}: {data: CenterDetail; busy: boolean; onUse: (row: number) => void}) {
  const [filter,setFilter] = useState<typeof filters[number][0]>("all"), [search,setSearch] = useState("");
  const spools = (data.snapshot?.spools ?? []).map((spool,i) => ({...spool,row:i+1,linked:data.linkedRows.includes(i+1)})).filter(s => !s.deleted);
  const inFilter = (s: typeof spools[number], key: string) => key === "all" || !s.linked && (key === "empty" ? s.grams <= 0 : s.grams > 0 && s.grams < 500);
  const visible = spools.filter(s => inFilter(s,filter) && (s.row + " " + s.brand + " " + s.color).toLowerCase().includes(search.toLowerCase()));
  return <section className="acc-panel">
    <div className="acc-section-head"><div><h2>Gulungan di center</h2><p>Tulis nomor ini di spool supaya coach memilih gulungan yang benar.</p></div>
      <input className="center-search" type="search" aria-label="Cari gulungan" placeholder="Cari warna atau nomor" value={search} onChange={e => setSearch(e.target.value)}/></div>
    <div className="center-chips" role="group" aria-label="Saring gulungan">{filters.map(([key,label]) =>
      <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <b>{spools.filter(s => inFilter(s,key)).length}</b></button>)}</div>
    {visible.length ? <ul className="center-spools">{visible.map(s => <li key={s.row} className={s.grams <= 0 ? "empty" : undefined}>
      <Spool number={s.row} color={s.color} grams={s.grams}/>
      <div><strong>{s.color}</strong><small>{s.brand}</small>
        <p>{s.linked ? "Terhubung ke TIGOLAB" : s.grams <= 0 ? "Habis" : <><b>{nf.format(s.grams)} g</b>{s.grams < 500 && <span className="center-low">Hampir habis</span>}</>}</p>
        {!s.linked && s.grams > 0 && <button className="center-mini" disabled={busy} aria-label={"Pakai gulungan " + s.row + " " + s.color} onClick={() => onUse(s.row)}>Pakai</button>}</div>
    </li>)}</ul> : <p className="acc-empty">{spools.length ? "Tidak ada gulungan yang cocok." : "Belum ada gulungan di center ini."}</p>}
  </section>;
}
