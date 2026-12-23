"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Copy } from "lucide-react";
import { branchSummary, jakartaDay, movementLabels, type AccessoryState } from "@/lib/accessory-data";
import type { CenterEvent } from "@/lib/center-data";
import { formatDate } from "./report-state";

const nf = new Intl.NumberFormat("id-ID");
const eventLabels: Record<string,string> = {...movementLabels,PRODUCT_OPEN:"Saldo awal produk",PRODUCT_IN:"Produk masuk",PRODUCT_OUT:"Produk keluar",PRODUCT_COUNT:"Opname produk",HISTORICAL_RECEIPT:"Kiriman historis",CENTER_STOCKTAKE:"Koreksi opname",GRAM:"Perubahan gram",USAGE_COMPLETED:"Pemakaian filamen",SPOOL_USED:"Pemakaian filamen",SPOOL_RECEIVED:"Filamen diterima",USAGE_CORRECTION_APPROVED:"Koreksi penggunaan",STOCK_UPDATED:"Perubahan stok",STOCK_DELETED:"Spool dihapus"};

export function CenterHistory({history}: {history: CenterEvent[]}) {
  const [from,setFrom] = useState(""), [to,setTo] = useState(""), [item,setItem] = useState("");
  const labels = [...new Set(history.map(r => r.label))].sort((a,b) => a.localeCompare(b,"id"));
  const rows = history.filter(r => {
    const day = jakartaDay(new Date(r.at));
    return (!from || day >= from) && (!to || day <= to) && (!item || r.label === item);
  });
  return <section className="acc-panel"><h2>Riwayat stok center</h2>
    {history.length > 0 && <div className="acc-period">
      <label>Dari<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)}/></label>
      <label>Sampai<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)}/></label>
      <label>Barang<select value={item} onChange={e => setItem(e.target.value)}><option value="">Semua barang</option>{labels.map(name => <option key={name}>{name}</option>)}</select></label>
      {(from || to || item) && <button className="button secondary" onClick={() => {setFrom("");setTo("");setItem("");}}>Hapus saringan</button>}
    </div>}
    {rows.length ? <div className="acc-scroll"><table className="acc-table"><thead><tr><th>Waktu WIB / PIC</th><th>Barang / kegiatan</th><th>Perubahan</th><th>Saldo akhir</th></tr></thead><tbody>
      {rows.map((r,i) => <tr key={i}><td>{formatDate(r.at)}<small>{r.actor}</small></td><td>{r.label}<small>{eventLabels[r.reason] ?? r.reason} · {r.note}</small></td><td>{r.delta == null ? "Sudah termasuk opname" : nf.format(r.delta) + " " + r.unit}</td><td>{r.balance == null ? "—" : nf.format(r.balance) + " " + r.unit}</td></tr>)}
    </tbody></table></div> : <p className="acc-empty">{history.length ? "Tidak ada riwayat untuk saringan ini." : "Belum ada riwayat stok."}</p>}
  </section>;
}

/** Laporan cabang untuk Owner dan Admin: jumlah murid workshop, kendala, dan ringkasan WhatsApp. */
export function CenterReport({branch}: {branch: string}) {
  const [from,setFrom] = useState(jakartaDay()), [to,setTo] = useState(jakartaDay());
  const [state,setState] = useState<AccessoryState | null>(null), [revision,setRevision] = useState(0);
  const [editing,setEditing] = useState(false), [busy,setBusy] = useState(false);
  const [error,setError] = useState(""), [notice,setNotice] = useState(""), [text,setText] = useState("");
  const query = new URLSearchParams({branch,from,to}).toString();
  useEffect(() => {
    if (!from || !to) return;
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/v1/accessories?" + query,{cache:"no-store",signal:request.signal});
        const result = await response.json();
        if (!response.ok) throw new Error(result.message);
        if (!request.signal.aborted) { setState(result); setError(""); }
      } catch (failure) { if (!request.signal.aborted) { setState(null); setError(failure instanceof Error ? failure.message : "Laporan belum dapat dimuat."); } }
    })();
    return () => request.abort();
  },[query,revision,from,to]);
  const change = (set: (value: string) => void) => (value: string) => { set(value); setState(null); setNotice(""); setText(""); };
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state?.report) return;
    const form = new FormData(event.currentTarget), count = (name: string) => form.get(name) === "" ? null : Number(form.get(name));
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/v1/accessories",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:crypto.randomUUID(),branch,kind:"report",
        previousReport:state.report.id,report:{longCount:count("longCount"),shortCount:count("shortCount"),note:String(form.get("note"))}})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      setEditing(false); setText(""); setNotice("Laporan cabang tersimpan."); setRevision(v => v + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Laporan belum tersimpan. Coba lagi."); }
    finally { setBusy(false); }
  }
  async function copy() {
    if (!state) return;
    const message = branchSummary(branch,state,from,to);
    try { await navigator.clipboard.writeText(message); setNotice("Laporan disalin. Tempelkan ke WhatsApp."); setText(""); }
    catch { setText(message); }
  }
  const report = state?.report;
  return <section className="acc-panel"><div className="acc-section-head"><div><h2>Laporan cabang</h2>{report && <p>Diperbarui {formatDate(report.at)} WIB oleh {report.actor}</p>}</div>
    {report && !editing && <button className="button secondary" onClick={() => {setEditing(true);setNotice("");}}>Perbarui data</button>}</div>
    {notice && <p className="acc-message" role="status">{notice}</p>}
    {error && <p className="acc-message acc-error" role="alert">{error} <button className="acc-text" onClick={() => {setError("");setRevision(v => v + 1);}}>Muat ulang</button></p>}
    {editing && report ? <form className="acc-form" onSubmit={save}><div className="acc-columns">
      <label>Workshop 8 sesi · murid<input name="longCount" type="number" min="0" max="1000000" step="1" placeholder="Belum diisi" defaultValue={report.longCount ?? ""}/></label>
      <label>Workshop 1–2 sesi · murid<input name="shortCount" type="number" min="0" max="1000000" step="1" placeholder="Belum diisi" defaultValue={report.shortCount ?? ""}/></label></div>
      <label>Kendala dan kebutuhan cabang<textarea name="note" rows={2} maxLength={1200} defaultValue={report.note}/></label>
      <div className="acc-tools"><button className="button primary" disabled={busy}>{busy ? "Menyimpan…" : "Simpan laporan cabang"}</button><button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(false)}>Batal</button></div></form>
      : report && <><p>Workshop 8 sesi: <strong>{report.longCount ?? "belum diisi"}{report.longCount != null && " murid"}</strong> · Workshop 1–2 sesi: <strong>{report.shortCount ?? "belum diisi"}{report.shortCount != null && " murid"}</strong></p>
        <p className="acc-notes">{report.note || "Belum ada catatan kendala."}</p></>}
    <h3>Ringkasan untuk WhatsApp</h3><p>Pilih periode barang keluar. Saldo stok dan pengajuan mengikuti kondisi terkini.</p>
    <div className="acc-period"><label>Dari<input type="date" required value={from} max={to || undefined} onChange={e => change(setFrom)(e.target.value)}/></label>
      <label>Sampai<input type="date" required value={to} min={from || undefined} onChange={e => change(setTo)(e.target.value)}/></label>
      <button className="button primary" disabled={!state || !from || !to} onClick={() => void copy()}><Copy size={16}/>Salin laporan</button></div>
    {text && <label className="acc-inline-field">Salin teks laporan<textarea readOnly rows={10} value={text} onFocus={e => e.target.select()}/></label>}
  </section>;
}
