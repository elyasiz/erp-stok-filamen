"use client";

import { useState } from "react";
import { jakartaDay } from "@/lib/accessory-data";
import type { Snapshot } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";

function parseRows(text: string) {
  const spools: Snapshot["spools"] = [];
  const lines = text.trim().split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const fields = line.split(/\t|\|/).map(field => field.trim());
    const [brand, color, amount] = fields;
    if (fields.length !== 3 || !brand || brand.length > 100 || !color || color.length > 60 ||
        !/^\d+(?:[.,]\d{1,2})?$/.test(amount) || Number(amount.replace(",", ".")) > 100000) {
      return {spools, error: `Periksa baris ${index + 1}. Isi merek, warna, dan berat dalam gram.`};
    }
    spools.push({brand, color, grams: Number(amount.replace(",", "."))});
  }
  return {spools, error: spools.length > 100 ? "Maksimal 100 baris per opname." : ""};
}

export default function CenterFilamentOpening({busy, save}: {busy: boolean; save: SaveCenter}) {
  const [text, setText] = useState("");
  const [day, setDay] = useState(jakartaDay);
  const [saved, setSaved] = useState(false);
  const {spools, error} = parseRows(text);
  const grams = spools.reduce((sum, spool) => sum + spool.grams, 0);
  return <details className="acc-panel"><summary>Input manual stok filamen</summary>
    <form className="acc-form" onSubmit={async event => {
      event.preventDefault();
      if (error || !spools.length || saved) return;
      if (await save({action: "filamentOpening", day, spools}, "Opname awal filamen tersimpan.")) setSaved(true);
    }}>
      <label>Tanggal opname filamen<input required type="date" max={jakartaDay()} value={day}
        onChange={event => setDay(event.target.value)}/></label>
      <label>Merek, warna, dan berat per spool
        <textarea required rows={7} value={text} onChange={event => setText(event.target.value)}
          placeholder="Elegoo | Biru | 100" aria-describedby="filament-row-help"/>
      </label>
      <small id="filament-row-help">Tulis satu spool per baris. Pisahkan kolom dengan tanda | atau tab.</small>
      {error && <p role="alert">{error}</p>}
      {!error && spools.length > 0 && <p>{spools.length} spool · {grams.toLocaleString("id-ID")} g</p>}
      <button className="button primary" disabled={busy || saved || !!error || !spools.length}>
        Simpan opname filamen
      </button>
    </form>
  </details>;
}
