"use client";
import { useState } from "react";
import type { CenterDetail, NeedRow } from "@/lib/center-data";
import { ScanLine } from "lucide-react";
import { spoolProblem, type SpoolTarget } from "@/lib/spool-label";
import { Swatch } from "./center-spools";
import type { SaveCenter } from "./center-import";

const nf = new Intl.NumberFormat("id-ID");
const whole = (value: string | undefined) => value !== undefined && /^\d{1,9}$/.test(value) ? Number(value) : null;

export function CenterRecap({rows, week, busy, save, onDone}: {
  rows: NeedRow[]; week: { start: string; label: string }; busy: boolean; save: SaveCenter; onDone: () => void;
}) {
  const [left,setLeft] = useState<Record<string,string>>({}), [regular,setRegular] = useState<Record<string,string>>({});
  const lines = rows.map(row => {
    const book = row.stock ?? 0, physical = whole(left[row.key]);
    const used = physical === null ? null : Math.max(0, book - physical);
    const both = row.workshop !== null && row.regular !== null;
    const part = used === null ? null : !both ? (row.workshop === null ? used : 0) : used === 0 ? 0 : whole(regular[row.key]);
    const valid = used !== null && part !== null && part <= used;
    return { row, book, physical, used, both, part, valid };
  });
  const missing = lines.filter(line => !line.valid).length;
  return <form className="acc-form center-recap-form" onSubmit={async e => {
    e.preventDefault();
    if (missing) return;
    if (await save({action:"recap",week:week.start,items:lines.map(l => ({key:l.row.key,book:l.book,physical:l.physical,workshop:l.used!-l.part!,regular:l.part}))},
      "Rekap mingguan tersimpan.")) onDone();
  }}>
    <p><strong>Minggu {week.label}.</strong> Hitung barang di rak, lalu isi sisanya. Pemakaian dihitung otomatis. Barang rusak atau hilang dicatat dahulu lewat Catat pemakaian.</p>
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

export function SpoolUsage({data, staff, busy, save, start, onScan}: { data: CenterDetail; staff: boolean; busy: boolean; save: SaveCenter; start: SpoolTarget | null; onScan: () => void }) {
  // Diperiksa sekali saat form dibuka, supaya gulungan yang baru saja dihabiskan tidak dilaporkan sebagai masalah.
  const [problem,setProblem] = useState(() => start ? spoolProblem(data,start.row,start.code) : "");
  const [row,setRow] = useState(start && !problem ? String(start.row) : ""), [grams,setGrams] = useState("");
  const ready = data.printers.filter(p => !p.blocked);
  const spools = (data.snapshot?.spools ?? []).map((spool,i) => ({...spool,row:i+1})).filter(s => !s.deleted && s.grams > 0 && !data.linkedRows.includes(s.row));
  const spool = spools.find(s => String(s.row) === row), used = Number(grams);
  return <>
    <p>{staff ? "Catat sebelum filamen dipakai. Scan label QR di gulungan, atau pilih nomornya." : spool ? "Isi pemakaiannya, simpan, lalu mulai mencetak." : "Scan label QR di gulungan yang akan dipakai. Setelah terbaca, form pemakaiannya terbuka."}</p>
    {!staff && spool && <div className="spool-found" role="status"><Swatch name={spool.color}/><div><strong>Gulungan {spool.row} terdeteksi</strong><span>{spool.brand} {spool.color} · sisa {nf.format(spool.grams)} g</span></div><button type="button" className="acc-text" onClick={onScan}>Scan gulungan lain</button></div>}
    {spools.length > 0 && (staff || !spool) && <button type="button" className={"button spool-scan "+(staff ? "secondary" : "primary")} onClick={onScan}><ScanLine size={18}/>Scan label gulungan</button>}
    {problem && <p className="acc-message acc-error" role="alert">{problem}</p>}
    {!staff && !spool && spools.length > 0 && <p className="spool-help">Label belum ada atau rusak? Minta Admin mencetaknya di Stok Filamen.</p>}
    {spools.length ? (staff || spool) && <form className="acc-form" onSubmit={async e => {
      e.preventDefault();
      if (!spool) return;
      const form = e.currentTarget, f = new FormData(form);
      if (await save({action:"spool",row:spool.row,brand:spool.brand,color:spool.color,book:spool.grams,grams:used,purpose:f.get("purpose"),note:f.get("note"),...(staff ? {} : {code:start?.code}),...(f.get("printer") ? {printerId:f.get("printer")} : {})},"Pemakaian filamen tercatat.")) {
        form.reset(); setRow(""); setGrams("");
      }
    }}>
      {staff && <label>Gulungan<select required value={row} onChange={e => {setRow(e.target.value);setProblem("");}}><option value="">Pilih gulungan</option>{spools.map(s => <option key={s.row} value={s.row}>{s.row}. {s.brand} {s.color} · sisa {nf.format(s.grams)} g</option>)}</select></label>}
      <div className="acc-columns"><label>Perkiraan pemakaian dari Bambu Studio (g)<input type="number" required min="0.01" max={spool?.grams} step="0.01" value={grams} onChange={e => setGrams(e.target.value)}/></label>
        <label>Dipakai untuk<select name="purpose" required defaultValue=""><option value="">Pilih kelas</option><option value="WORKSHOP">Workshop</option><option value="REGULAR">Reguler</option><option value="NON_CLASS">Nonkelas</option></select></label></div>
      {data.printers.length > 0 && <label>Printer yang dipakai<select name="printer" required defaultValue={ready.length === 1 ? ready[0].id : ""}><option value="">Pilih printer</option>{data.printers.map(p => <option key={p.id} value={p.id} disabled={p.blocked}>{p.name}{p.blocked ? " (sedang bermasalah)" : ""}</option>)}</select></label>}
      <label>Nama kelas atau kegiatan<input name="note" required minLength={3} maxLength={300}/></label>
      {spool && used > 0 && <p role="status">{used > spool.grams ? "Melebihi sisa gulungan." : "Sisa setelah dipakai "+nf.format(Math.round((spool.grams-used)*100)/100)+" g"}</p>}
      <button className="button primary" disabled={busy}>Simpan pemakaian filamen</button>
    </form> : <p className="acc-empty">Tidak ada gulungan yang masih berisi di center ini.</p>}
  </>;
}
