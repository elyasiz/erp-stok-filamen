"use client";
import { useState, type ReactNode } from "react";
import type { Directory } from "@/lib/center-data";
import CenterTag from "./center-tag";

type Coach = Directory["coaches"][number];

function AccessForm({coach, branches, displayName, onSaved, onClose}: {
  coach: Coach; branches: string[]; displayName: (name: string) => string; onSaved: (message: string) => void; onClose: () => void;
}) {
  const [home,setHome] = useState(coach.branch ?? ""), [centers,setCenters] = useState(coach.centers);
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const others = branches.filter(name => name !== home);
  return <form className="acc-form coach-access-form" onSubmit={async e => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/centers",{method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({userId:coach.id,home:home || null,centers:home ? centers.filter(name => name !== home) : []})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      onSaved("Akses " + coach.name + " tersimpan."); onClose();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Akses belum tersimpan. Coba lagi."); setBusy(false); }
  }}>
    <label>Center utama {coach.name}<select value={home} disabled={busy} onChange={e => setHome(e.target.value)}><option value="">Belum ditugaskan</option>
      {branches.map(name => <option key={name} value={name}>{displayName(name)}</option>)}</select></label>
    {home && others.length > 0 && <fieldset disabled={busy}><legend>Bisa akses juga</legend>{others.map(name => <label className="center-need-check" key={name}>
      <input type="checkbox" checked={centers.includes(name)} onChange={e => setCenters(e.target.checked ? [...centers,name] : centers.filter(c => c !== name))}/> {displayName(name)}</label>)}</fieldset>}
    {!home && <p>Tanpa center utama, coach ini tidak bisa membuka stok center mana pun.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="acc-tools"><button className="button primary" disabled={busy}>{busy ? "Menyimpan…" : "Simpan akses"}</button>
      <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Batal</button></div>
  </form>;
}

/** Coach dikelompokkan menurut center utama; center = hanya kelompok center itu. */
export default function CoachAccess({dir, center, displayName, onSaved}: {
  dir: Directory; center?: string; displayName: (name: string) => string; onSaved: (message: string) => void;
}) {
  const [editing,setEditing] = useState("");
  const branches = dir.branches.map(b => b.name);
  const free = dir.coaches.filter(c => !c.branch);
  const tag = (name: string) => <CenterTag key={name} color={dir.branches.find(b => b.name === name)?.color}>{displayName(name)}</CenterTag>;
  const row = (coach: Coach, group: string, note: ReactNode) => {
    const id = group + ":" + coach.id;
    return <li key={id}><div className="coach-access-row"><div><strong>{coach.name}</strong><small>{note}</small></div>
      <button className="acc-text" aria-label={"Atur akses " + coach.name} aria-expanded={editing === id} onClick={() => setEditing(editing === id ? "" : id)}>Atur</button></div>
      {editing === id && <AccessForm coach={coach} branches={branches} displayName={displayName} onSaved={onSaved} onClose={() => setEditing("")}/>}</li>;
  };
  const also = (coach: Coach) => coach.centers.length ? <>Bisa akses juga {coach.centers.map(tag)}</> : "Hanya center ini";
  return <div className="coach-access">
    <p>Center utama terbuka pertama saat coach masuk. Coach hanya bisa membuka center utama dan center tambahan yang dicentang.</p>
    {branches.filter(name => !center || name === center).map(name => {
      const main = dir.coaches.filter(c => c.branch === name), extra = dir.coaches.filter(c => c.branch !== name && c.centers.includes(name));
      return <section key={name}><h3>{tag(name)} <small>{main.length} coach</small></h3>
        {main.length + extra.length ? <ul>{main.map(c => row(c,name,also(c)))}{extra.map(c => row(c,name,<>Akses tambahan · center utama {c.branch ? tag(c.branch) : "belum ada"}</>))}</ul>
          : <p>Belum ada coach di center ini.</p>}</section>;
    })}
    {free.length > 0 && <section><h3>Belum punya center <small>{free.length} coach</small></h3><ul>{free.map(c => row(c,"","Belum bisa membuka stok center"))}</ul></section>}
    {!dir.coaches.length && <p>Belum ada akun coach yang aktif.</p>}
  </div>;
}
