"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { initialCatalog, movementLabels, outgoing, usageGroups, readWhatsAppReport, type AccessoryState, type BranchReport, type Reason, type SupplyRequest } from "@/lib/accessory-data";
import { ProcurementDateField } from "./procurement-date-field";

export type SubmitAction = (fields: Record<string, unknown>) => Promise<void>;
type FormActions = { save: SubmitAction; busy: boolean };
type ReportFields = { longCount: string; shortCount: string; note: string };

function asReport(value: ReportFields): BranchReport {
  return { longCount: value.longCount === "" ? null : Number(value.longCount),
    shortCount: value.shortCount === "" ? null : Number(value.shortCount), note: value.note };
}
function ReportInputs({ value, change }: { value: ReportFields; change: (next: ReportFields) => void }) {
  return <>
    <div className="acc-columns">
      <label>Workshop 8 sesi · murid<input type="number" min="0" max="1000000" step="1" placeholder="Belum diisi" value={value.longCount} onChange={e => change({ ...value, longCount: e.target.value })} /></label>
      <label>Workshop 1–2 sesi · murid<input type="number" min="0" max="1000000" step="1" placeholder="Belum diisi" value={value.shortCount} onChange={e => change({ ...value, shortCount: e.target.value })} /></label>
    </div>
    <label>Kendala pengambilan atau kebutuhan cabang<textarea rows={2} maxLength={1200} value={value.note} onChange={e => change({ ...value, note: e.target.value })} placeholder="Misalnya, beberapa keluarga menunggu pilihan warna ring lain." /></label>
  </>;
}
export function ReportForm({ report, save, busy }: FormActions & { report: NonNullable<AccessoryState["report"]> }) {
  const [value, change] = useState({ longCount: report.longCount?.toString() ?? "", shortCount: report.shortCount?.toString() ?? "", note: report.note });
  return <form className="acc-form" onSubmit={e => { e.preventDefault(); void save({ kind: "report", previousReport: report.id, report: asReport(value) }); }}>
    <ReportInputs value={value} change={change} /><button className="button primary" disabled={busy}>Simpan laporan cabang</button>
  </form>;
}
export function OpeningForm({ branch, save, busy }: FormActions & { branch: string }) {
  const [items, setItems] = useState(() => initialCatalog.map(label => ({ label, quantity: "" })));
  const [report, setReport] = useState<ReportFields>({ longCount: "", shortCount: "", note: "" });
  const [source, setSource] = useState("");
  const [importNote, setImportNote] = useState("");
  function importSource() {
    const parsed = readWhatsAppReport(source);
    if (!parsed.items.length || parsed.items.length > 40) {
      setImportNote("Belum terbaca 1–40 baris barang. Gunakan format “Nama barang => jumlah”, atau isi tabel di bawah."); return;
    }
    setItems(parsed.items);
    setReport({ longCount: parsed.longCount, shortCount: parsed.shortCount, note: parsed.note });
    setImportNote(`${parsed.items.length} baris terbaca. Periksa nama, jumlah, dan catatan sebelum menyimpan.${parsed.skipped.length ? " Periksa baris yang belum terbaca: " + parsed.skipped.join(" / ") : ""}`);
  }
  function edit(index: number, patch: { label?: string; quantity?: string }) {
    setItems(items.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  return <section className="acc-panel"><div className="acc-section-head"><div><h2>Saldo awal {branch}</h2><p>Isi jumlah fisik saat pencatatan dimulai. Riwayat pemakaian dimulai dari transaksi berikutnya.</p></div></div>
    <details className="acc-import"><summary>Isi dari laporan WhatsApp</summary><div className="acc-form">
      <label>Teks laporan<textarea rows={5} maxLength={16000} value={source} onChange={e => setSource(e.target.value)} placeholder={"Contoh laporan\nWorkshop 8 sesi (13 murid)\n1. Switch => 24"} /></label>
      <button className="button secondary" disabled={!source.trim() || busy} onClick={importSource}>Baca sebagai draf</button>
      {importNote && <p role="status">{importNote}</p>}
    </div></details>
    <form className="acc-form" onSubmit={e => { e.preventDefault(); void save({ kind: "setup", items: items.map(row => ({ ...row, quantity: Number(row.quantity) })), report: asReport(report) }); }}>
      <div className="acc-opening-rows">{items.map((row, index) => <div className="acc-opening-row" key={index}>
        <label>Barang dan varian<input required maxLength={90} value={row.label} onChange={e => edit(index, { label: e.target.value })} /></label>
        <label>Jumlah fisik<input required type="number" min="0" max="1000000" step="1" value={row.quantity} onChange={e => edit(index, { quantity: e.target.value })} /></label>
        <button className="acc-icon" type="button" disabled={items.length === 1} aria-label={`Hapus baris ${index + 1}`} onClick={() => setItems(items.filter((_, i) => i !== index))}><Trash2 size={17} /></button>
      </div>)}</div>
      <button className="button secondary" type="button" disabled={items.length >= 40} onClick={() => setItems([...items, { label: "", quantity: "" }])}><Plus size={16} /> Tambah baris</button>
      <h3>Laporan workshop</h3><ReportInputs value={report} change={setReport} />
      <button className="button primary" disabled={busy}>Konfirmasi saldo awal {branch}</button>
    </form>
  </section>;
}

export function MovementForm({ state, manager, selected, request, save, busy }: FormActions & {
  state: AccessoryState; manager: boolean; selected: string; request?: SupplyRequest;
}) {
  const [reason, setReason] = useState<Exclude<Reason, "OPEN">>(request ? "IN" : "CLASS8");
  const [label, setLabel] = useState(request?.label ?? selected);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const stock = state.stock.find(row => row.label.toLowerCase() === label.trim().toLowerCase());
  const current = stock?.quantity ?? 0;
  const count = Number(quantity);
  const out = outgoing.includes(reason);
  const after = reason === "COUNT" ? count : current + (out ? -count : count);
  const limit = request ? request.quantity - request.received : out ? current : 1_000_000;
  function changeReason(next: typeof reason) {
    setReason(next);
    if (next !== "IN" && !stock) setLabel("");
  }
  return <form className="acc-form" onSubmit={e => { e.preventDefault(); void save({ kind: "move", label, reason, quantity: count,
    note, expected: reason === "COUNT" ? current : null, requestId: request?.id ?? null }); }}>
    {request && <p className="acc-hint">Sisa pengajuan <strong>{limit} unit {request.label}</strong>. Isi jumlah yang benar-benar diterima.</p>}
    <label>Jenis transaksi<select value={reason} disabled={!!request} onChange={e => changeReason(e.target.value as typeof reason)}>
      {usageGroups.map(group => <optgroup key={group.label} label={`Barang keluar · ${group.label}`}>{group.reasons.map(code => <option key={code} value={code}>{movementLabels[code]}</option>)}</optgroup>)}
      {manager && <optgroup label="Pengelolaan stok"><option value="IN">Barang masuk</option><option value="COUNT">Koreksi stok opname</option></optgroup>}
    </select></label>
    <label>Barang dan varian{reason === "IN" ? <><input required readOnly={!!request} maxLength={90} list="acc-incoming-items" value={label} onChange={e => setLabel(e.target.value)} placeholder="Pilih barang, atau ketik varian baru" />
      <datalist id="acc-incoming-items">{state.stock.map(row => <option key={row.label} value={row.label} />)}</datalist></> :
      <select required value={label} onChange={e => setLabel(e.target.value)}><option value="">Pilih barang</option>{state.stock.map(row => <option key={row.label}>{row.label}</option>)}</select>}
    </label>
    <label>{reason === "COUNT" ? "Jumlah fisik hasil opname" : "Jumlah unit"}<input type="number" required min={reason === "COUNT" ? 0 : 1} max={limit} step="1" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
    <label>{reason === "COUNT" ? "Alasan koreksi" : "Keterangan kegiatan atau referensi"}<textarea required rows={2} minLength={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder={reason === "IN" ? "Contoh: kiriman pusat, surat jalan 012" : "Contoh: kelas Rabu, sesi 4 – proyek NFC Tag"} /></label>
    {label && quantity !== "" && <p className="acc-balance-preview">Saldo saat ini <strong>{current}</strong><span>Sesudah transaksi <strong>{after} unit</strong></span></p>}
    <button className="button primary" disabled={busy || after < 0 || !label.trim()}>{request ? "Simpan penerimaan" : "Simpan transaksi"}</button>
  </form>;
}
export function NeedForm({ state, save, busy }: FormActions & { state: AccessoryState }) {
  const [label, setLabel] = useState(""), [quantity, setQuantity] = useState(""), [note, setNote] = useState("");
  return <form className="acc-form" onSubmit={e => {
    e.preventDefault();
    const neededOn = new FormData(e.currentTarget).get("neededOn");
    void save({ kind: "need", label, quantity: Number(quantity), neededOn, note });
  }}>
    <label>Barang dan varian yang dibutuhkan<input required maxLength={90} list="acc-need-items" value={label} onChange={e => setLabel(e.target.value)} placeholder="Contoh: Ring besi · Biru" />
      <datalist id="acc-need-items">{state.stock.map(row => <option key={row.label} value={row.label} />)}</datalist></label>
    <label>Jumlah yang diminta<input type="number" required min="1" max="1000000" step="1" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
    <ProcurementDateField />
    <label>Alasan kebutuhan<textarea required minLength={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="Contoh: pengambilan hasil cetak tertunda karena warna ring." /></label>
    <button className="button primary" disabled={busy}>Simpan pengajuan</button>
  </form>;
}
