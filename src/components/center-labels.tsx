"use client";
import { useEffect, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
import type { CenterDetail } from "@/lib/center-data";
import { labelSheet, labelSizes, qrCode, spoolLink, type LabelSize, type Qr } from "@/lib/spool-label";

/** Label QR untuk ditempel di gulungan. Khusus Owner dan Admin. */
export default function SpoolLabels({ data, branch, center, onClose }: { data: CenterDetail; branch: string; center: string; onClose: () => void }) {
  const spools = (data.snapshot?.spools ?? []).map((spool, i) => ({ ...spool, row: i + 1 })).filter(s => !s.deleted && s.grams > 0 && !data.linkedRows.includes(s.row));
  const [picked, setPicked] = useState<number[]>(() => spools.map(s => s.row)), [size, setSize] = useState<LabelSize>("a4");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [sample, setSample] = useState<Qr | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const chosen = spools.filter(s => picked.includes(s.row)), first = chosen[0], firstRow = first?.row, firstCode = data.codes[(firstRow ?? 0) - 1];
  useEffect(() => () => frame.current?.remove(), []);
  useEffect(() => {
    if (!firstRow) return;
    let stopped = false;
    qrCode(spoolLink(window.location.origin, { branch, row: firstRow, code: firstCode })).then(qr => { if (!stopped) setSample(qr); }).catch(() => {});
    return () => { stopped = true; };
  }, [branch, firstRow, firstCode]);

  async function print() {
    setBusy(true); setError("");
    try {
      const labels = await Promise.all(chosen.map(async ({ row, color, brand }) => ({ row, code: data.codes[row - 1], color, brand, center, qr: await qrCode(spoolLink(window.location.origin, { branch, row, code: data.codes[row - 1] })) })));
      frame.current?.remove();
      const page = document.createElement("iframe");
      page.title = "Label gulungan"; page.className = "spool-print-frame"; page.setAttribute("aria-hidden", "true"); page.tabIndex = -1;
      const loaded = new Promise<void>(resolve => page.addEventListener("load", () => resolve(), { once: true }));
      page.srcdoc = labelSheet(labels, size);
      document.body.append(page); frame.current = page;
      await loaded;
      page.contentWindow!.focus(); page.contentWindow!.print();
    } catch { setError("Label belum bisa dibuat. Muat ulang halaman, lalu coba lagi."); }
    finally { setBusy(false); }
  }

  return <section className="acc-panel spool-labels"><div className="acc-section-head"><div><h2>Cetak label QR</h2><p>Tempel di gulungan sesuai nomornya. Coach baru bisa mencatat pemakaian setelah scan label ini. Label tetap berlaku sampai gulungan habis.</p></div>
    <button className="acc-icon" aria-label="Tutup" onClick={onClose}><X size={18} /></button></div>
    {spools.length ? <>
      <fieldset><legend>Gulungan yang dicetak</legend>
        <div className="acc-tools"><button type="button" className="acc-text" onClick={() => setPicked(spools.map(s => s.row))}>Pilih semua</button><button type="button" className="acc-text" onClick={() => setPicked([])}>Kosongkan</button></div>
        <div className="spool-picks">{spools.map(s => <label key={s.row}><input type="checkbox" checked={picked.includes(s.row)} onChange={e => setPicked(list => e.target.checked ? [...list, s.row] : list.filter(row => row !== s.row))} /><span><b>{s.row}</b> {s.color}</span></label>)}</div></fieldset>
      <div className="spool-print"><label className="acc-inline-field">Ukuran<select value={size} onChange={e => setSize(e.target.value as LabelSize)}>{Object.entries(labelSizes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        {first && sample && <div className="spool-sample" aria-label={`Contoh label gulungan ${first.row}`}><svg viewBox={`0 0 ${sample.size} ${sample.size}`} shapeRendering="crispEdges" aria-hidden="true"><path d={sample.path} /></svg><div><b>{first.row}</b><strong>{first.color}</strong><small>{first.brand}</small><small>{center}</small><small>Kode {first.row}-{firstCode}</small></div></div>}
        <button type="button" className="button primary" disabled={busy || !chosen.length} onClick={() => void print()}><Printer size={17} />{busy ? "Menyiapkan…" : chosen.length ? `Cetak ${chosen.length} label` : "Pilih gulungan"}</button></div>
      {error && <p role="alert">{error}</p>}
    </> : <p className="acc-empty">Tidak ada gulungan yang masih berisi di center ini.</p>}
  </section>;
}
