"use client";
import { useEffect, useRef, useState } from "react";
import type { CenterDetail, NeedRow } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";

const nf = new Intl.NumberFormat("id-ID");
const whole = (value: string | undefined) => value !== undefined && /^\d{1,9}$/.test(value) ? Number(value) : null;

export function CenterRecap({rows, week, busy, save, onDone}: {
  rows: NeedRow[]; week: { start: string; label: string }; busy: boolean; save: SaveCenter; onDone: () => void;
}) {
  const [left,setLeft] = useState<Record<string,string>>({}), [regular,setRegular] = useState<Record<string,string>>({});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: "start" }); }, []);
  const lines = rows.map(row => {
    const book = row.stock ?? 0, physical = whole(left[row.key]);
    const used = physical === null ? null : Math.max(0, book - physical);
    const both = row.workshop !== null && row.regular !== null;
    const part = used === null ? null : !both ? (row.workshop === null ? used : 0) : used === 0 ? 0 : whole(regular[row.key]);
    const valid = used !== null && part !== null && part <= used;
    return { row, book, physical, used, both, part, valid };
  });
  const missing = lines.filter(line => !line.valid).length;
  return <form ref={form} className="acc-form center-recap-form" onSubmit={async e => {
    e.preventDefault();
    if (missing) return;
    if (await save({action:"recap",week:week.start,items:lines.map(l => ({key:l.row.key,book:l.book,physical:l.physical,workshop:l.used!-l.part!,regular:l.part}))},
      "Rekap mingguan tersimpan.")) onDone();
  }}>
    <h3>Rekap mingguan · {week.label}</h3>
    <p>Hitung barang di rak, lalu isi sisanya. Pemakaian dihitung otomatis. Barang rusak atau hilang dicatat dahulu lewat Catat pemakaian.</p>
    <div className="center-recap">{lines.map(({row,book,physical,used,both,part}) => <div className="center-recap-row" key={row.key}>
      <div><strong>{row.label}</strong><small>Stok ERP {nf.format(book)} unit</small></div>
      <label>Sisa sekarang<input type="number" inputMode="numeric" min="0" step="1" required value={left[row.key] ?? ""} onChange={e => setLeft({...left,[row.key]:e.target.value})}/></label>
      {both && !!used && <label>Dipakai Reguler<input type="number" inputMode="numeric" min="0" max={used} step="1" required value={regular[row.key] ?? ""} onChange={e => setRegular({...regular,[row.key]:e.target.value})}/></label>}
      <p>{physical === null ? "Belum diisi" : physical > book ? "Lebih "+nf.format(physical-book)+", diperiksa Admin" : !used ? "Tidak ada pemakaian"
        : part === null ? "Terpakai "+nf.format(used)+". Isi bagian Reguler." : part > used ? "Bagian Reguler melebihi "+nf.format(used)
        : "Terpakai "+nf.format(used)+" · "+[used-part ? "Workshop "+nf.format(used-part) : "", part ? "Reguler "+nf.format(part) : ""].filter(Boolean).join(", ")}</p>
    </div>)}</div>
    {missing > 0 && <p role="status">{missing} barang belum lengkap.</p>}
    <button className="button primary" disabled={busy || missing > 0}>Simpan rekap minggu ini</button>
  </form>;
}

export function SpoolUsage({data, busy, save}: { data: CenterDetail; busy: boolean; save: SaveCenter }) {
  const [row,setRow] = useState(""), [grams,setGrams] = useState("");
  const spools = (data.snapshot?.spools ?? []).map((spool,i) => ({...spool,row:i+1})).filter(s => !s.deleted && s.grams > 0 && !data.linkedRows.includes(s.row));
  const spool = spools.find(s => String(s.row) === row), used = Number(grams);
  return <>
    <p>Catat sebelum filamen dipakai. Pilih sesuai nomor yang tertulis di gulungan.</p>
    {spools.length ? <form className="acc-form" onSubmit={async e => {
      e.preventDefault();
      if (!spool) return;
      const form = e.currentTarget, f = new FormData(form);
      if (await save({action:"spool",row:spool.row,brand:spool.brand,color:spool.color,book:spool.grams,grams:used,purpose:f.get("purpose"),note:f.get("note")},"Pemakaian filamen tercatat.")) {
        form.reset(); setRow(""); setGrams("");
      }
    }}>
      <label>Gulungan<select required value={row} onChange={e => setRow(e.target.value)}><option value="">Pilih gulungan</option>{spools.map(s => <option key={s.row} value={s.row}>{s.row}. {s.brand} {s.color} · sisa {nf.format(s.grams)} g</option>)}</select></label>
      <div className="acc-columns"><label>Perkiraan pemakaian dari Bambu Studio (g)<input type="number" required min="0.01" max={spool?.grams} step="0.01" value={grams} onChange={e => setGrams(e.target.value)}/></label>
        <label>Dipakai untuk<select name="purpose" required defaultValue=""><option value="">Pilih kelas</option><option value="WORKSHOP">Workshop</option><option value="REGULAR">Reguler</option><option value="NON_CLASS">Nonkelas</option></select></label></div>
      <label>Nama kelas atau kegiatan<input name="note" required minLength={3} maxLength={300}/></label>
      {spool && used > 0 && <p role="status">{used > spool.grams ? "Melebihi sisa gulungan." : "Sisa setelah dipakai "+nf.format(Math.round((spool.grams-used)*100)/100)+" g"}</p>}
      <button className="button primary" disabled={busy}>Simpan pemakaian filamen</button>
    </form> : <p className="acc-empty">Tidak ada gulungan yang masih berisi di center ini.</p>}
  </>;
}
