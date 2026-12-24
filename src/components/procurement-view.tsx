"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, ClipboardList, Plus, RefreshCw, X } from "lucide-react";
import { isStaff } from "@/lib/account-types";
import { initialCatalog } from "@/lib/accessory-data";
import { actionLabels, canReceive, categoryLabels, procurementLeadDays, purposeLabels, statusLabels, unsetPurpose, type Category, type ProcurementPage, type ProcurementRow, type Purpose, type PurposeFilter } from "@/lib/procurement-data";
import { useAuth } from "./auth-provider";
import { ProcurementDateField } from "./procurement-date-field";
import { formatDate } from "./report-state";
import CenterTag from "./center-tag";
import "./accessories.css";
import "./procurement.css";

export type RequestItem = { category: Category; label: string; purpose?: Purpose | null };
type FormValues = Record<string, string | number>;
type Save = (values: FormValues) => Promise<void>;
type NextAction = "approve" | "reject" | "ship" | "receive" | "classify";
const buttons: Record<NextAction, string> = { approve: "Setujui", reject: "Tolak pengajuan", ship: "Catat pengiriman", receive: "Catat penerimaan", classify: "Tentukan kelas" };
const confirmations: Record<NextAction, string> = { approve: "Simpan persetujuan", reject: "Simpan penolakan", ship: "Simpan pengiriman", receive: "Simpan penerimaan", classify: "Simpan kelas" };
const number = new Intl.NumberFormat("id-ID");

const purposes = Object.entries(purposeLabels) as [Purpose, string][];
const purposeFilters: [PurposeFilter | "", string][] = [["", "Semua"], ...purposes, ["UNSET", unsetPurpose]];

function PurposeField({ initial, focus }: { initial?: Purpose | null; focus?: boolean }) {
  return <fieldset className="proc-purpose"><legend>Untuk kelas apa?</legend>
    <div>{purposes.map(([key, label], i) => <label key={key}><input type="radio" name="purpose" value={key} required defaultChecked={initial === key} autoFocus={focus && i === 0} /><span>{label}</span></label>)}</div>
    {!focus && <small>Kalau untuk Workshop dan Reguler, buat dua pengajuan. Stoknya tetap satu rak.</small>}</fieldset>;
}

const PurposeTag = ({ value }: { value: Purpose | null }) => <span className={value ? "proc-class" : "proc-class unset"}>{value ? purposeLabels[value] : unsetPurpose}</span>;

function RequestForm({ centers, center, fixed, manager, item, busy, onClose, save }: { fixed?: boolean; manager: boolean; item?: RequestItem; centers: string[]; center: string; busy: boolean; onClose: () => void; save: Save }) {
  const [category, setCategory] = useState<Category>(item?.category ?? "ACCESSORY");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ action: "submit", branch: String(form.get("branch")), purpose: String(form.get("purpose") || ""), category, label: String(form.get("label")),
      quantity: Number(form.get("quantity")), unit: String(form.get("unit") || "unit"), neededOn: String(form.get("neededOn") || ""), note: String(form.get("note")) });
  }
  return <section className="acc-panel"><div className="acc-section-head"><h2>Ajukan barang</h2>
    <button className="acc-icon" type="button" disabled={busy} onClick={onClose} aria-label="Tutup formulir"><X size={17} /></button></div>
    <form onSubmit={submit}><fieldset disabled={busy} className="acc-form proc-form">
      <PurposeField initial={item?.purpose} />
      <div className="acc-columns">
        <label>Center tujuan{manager || fixed ? <input autoFocus name="branch" readOnly={fixed} required maxLength={60} list="proc-centers" defaultValue={center} placeholder="Pilih atau ketik nama center" />
          : <select autoFocus name="branch" required defaultValue={center || (centers.length === 1 ? centers[0] : "")}><option value="">Pilih center</option>{centers.map(name => <option key={name}>{name}</option>)}</select>}</label>
        <datalist id="proc-centers">{centers.map(name => <option key={name} value={name} />)}</datalist>
        <label>Jenis barang<select value={category} onChange={e => setCategory(e.target.value as Category)}>
          {Object.entries(categoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </div>
      <label>Nama barang dan varian<input name="label" required maxLength={90} defaultValue={item?.label} list={category === "ACCESSORY" ? "proc-accessories" : undefined}
        placeholder={category === "ACCESSORY" ? "Misalnya ring besi biru atau NFC" : category === "FILAMENT" ? "Misalnya PLA Basic biru 1 kg" : category === "PRODUCT" ? "Nama produk TIDIGO dan variannya" : "Misalnya kotak penyimpanan ukuran M"} /></label>
      <datalist id="proc-accessories">{initialCatalog.map(item => <option key={item} value={item} />)}</datalist>
      <div className="acc-columns">
        <label>Jumlah yang diminta<input name="quantity" required type="number" min="1" max="1000000" step="1" placeholder="0" /></label>
        <label>Satuan{category === "ACCESSORY" || category === "PRODUCT" ? <input name="unit" value="unit" readOnly /> :
          <input key={category} name="unit" required maxLength={20} defaultValue={category === "FILAMENT" ? "spool" : "buah"} list="proc-units" />}</label>
        <datalist id="proc-units">{["buah", "pak", "kotak", "set", "spool", "refill", "rol"].map(unit => <option key={unit} value={unit} />)}</datalist>
      </div>
      <ProcurementDateField />
      <label>Alasan kebutuhan<textarea name="note" required minLength={3} maxLength={500} rows={2} placeholder="Untuk kegiatan apa barang ini dibutuhkan?" /></label>
      <button className="button primary" type="submit">{busy ? "Menyimpan…" : "Kirim pengajuan"}</button>
    </fieldset></form>
  </section>;
}

function RequestDetail({ row, manager, busy, save }: { row: ProcurementRow; manager: boolean; busy: boolean; save: Save }) {
  const [action, setAction] = useState<NextAction | null>(null);
  const remaining = row.quantity - row.received;
  const available: NextAction[] = [];
  if (manager && row.status === "SUBMITTED") available.push("approve", "reject");
  if (manager && row.status === "APPROVED") available.push("ship");
  if (row.canConfirm) available.push("receive");
  if (manager) available.push("classify");
  const title = (key: NextAction) => key === "classify" && row.purpose ? "Ubah kelas" : buttons[key];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const form = new FormData(event.currentTarget);
    void save({ action, requestId: row.id, note: String(form.get("note") || ""), ...(action === "classify" ? { purpose: String(form.get("purpose") || "") } : {}), ...(action === "receive" ? { quantity: Number(form.get("quantity")) } : {}),
      ...(action === "receive" && row.category === "FILAMENT" ? { brand: String(form.get("brand")), color: String(form.get("color")), grams: Number(form.get("grams")) } : {}) });
  }
  return <div className="proc-detail">
    <div className="proc-facts"><div><span>Alasan kebutuhan</span><p>{row.note}</p></div>
      <div><span>Untuk kelas</span><p>{row.purpose ? purposeLabels[row.purpose] : unsetPurpose}</p></div>
      <div><span>Dibutuhkan tanggal</span><p>{row.neededOn ? formatDate(row.neededOn + "T00:00:00+07:00", false) : "Belum ditentukan"}</p></div>
      <div><span>Sudah diterima</span><p>{number.format(row.received)} dari {number.format(row.quantity)} {row.unit}</p></div></div>
    <section className="proc-timeline"><h3>Riwayat pengajuan</h3><ol>{row.history.map((event, i) =>
      <li key={i}><strong>{actionLabels[event.action]}{event.quantity != null && ` · ${number.format(event.quantity)} ${row.unit}`}</strong>
        <span>{event.actor} · {formatDate(event.at)} WIB</span>{event.note && event.action !== "submit" && <p>{event.note}</p>}</li>)}</ol></section>
    {row.needsOpening && canReceive(row.status) && <div className="proc-handoff">
      {manager ? <span>Sebelum penerimaan pertama, buka <a className="acc-text" href="#stok-center">Stok Center</a>, pilih {row.branch}, lalu isi stok awal di Kebutuhan Kelas, bagian Kelola barang.</span> :
        <span>Minta Admin Stok atau Owner mengisi stok awal perlengkapan {row.branch} sebelum mengonfirmasi penerimaan.</span>}</div>}
    {action ? <form onSubmit={submit}><fieldset disabled={busy} className="acc-form proc-action">
      <h3>{title(action)} · {row.number}</h3>
      {action === "classify" && <PurposeField initial={row.purpose} focus />}
      {action === "receive" && <label>Jumlah yang tiba ({row.unit})<input autoFocus required name="quantity" type="number" min="1" max={remaining} step="1" defaultValue={remaining} />
        <small>Sisa pengajuan {number.format(remaining)} {row.unit}.{row.category === "ACCESSORY" ? " Jumlah yang dicatat akan menambah stok perlengkapan center." : row.category === "PRODUCT" ? " Penerimaan ini akan menambah Stok Produk TIDIGO di center." : row.category === "FILAMENT" ? " Isi jumlah gulungan. Tiap gulungan langsung masuk Stok Filamen center." : ""}</small></label>}
      {action === "receive" && row.category === "FILAMENT" && <><div className="acc-columns"><label>Merek<input name="brand" required maxLength={100} placeholder="Contoh: Elegoo" /></label>
        <label>Warna<input name="color" required maxLength={60} placeholder="Contoh: Hitam" /></label></div>
        <label>Berat bersih per gulungan (gram)<input name="grams" type="number" required min="0.01" max="100000" step="0.01" defaultValue={1000} /></label></>}
      {action !== "classify" && <label>{action === "reject" ? "Alasan penolakan" : action === "ship" ? "Referensi atau catatan pengiriman (opsional)" : "Catatan (opsional)"}
        <textarea autoFocus={action !== "receive"} name="note" required={action === "reject"} minLength={action === "reject" ? 3 : undefined} maxLength={500} rows={2} /></label>}
      <div className="proc-buttons"><button type="submit" className="button primary">{busy ? "Menyimpan…" : confirmations[action]}</button>
        <button type="button" className="button secondary" onClick={() => setAction(null)}>Batal</button></div>
    </fieldset></form> : available.length > 0 && <div className="proc-buttons">{available.map(key =>
      <button className={key === "reject" || key === "classify" ? "button secondary" : "button primary"} key={key} disabled={busy} onClick={() => setAction(key)}>{title(key)}</button>)}</div>}
  </div>;
}

export default function ProcurementView({ fixedCenter, initialAction, initialItem, onChanged }: { initialItem?: RequestItem; fixedCenter?: string; initialAction?: "submit" | "receive"; onChanged?: () => void }) {
  const { user } = useAuth();
  const manager = Boolean(user && isStaff(user));
  const [center, setCenter] = useState(fixedCenter ?? ""), [status, setStatus] = useState(initialAction === "receive" ? "IN_TRANSIT" : "");
  const [purpose, setPurpose] = useState<PurposeFilter | "">("");
  const [cursors, setCursors] = useState<string[]>([]), [revision, setRevision] = useState(0);
  const [centers, setCenters] = useState<string[]>([]), [entry, setEntry] = useState<{ key: string; page?: ProcurementPage; error?: string } | null>(null);
  const [form, setForm] = useState(initialAction === "submit"), [expanded, setExpanded] = useState(""), [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(""), [error, setError] = useState("");
  const inFlight = useRef(false), pending = useRef<{ fingerprint: string; id: string } | null>(null);
  const query = new URLSearchParams({ branch: center, status, purpose, before: cursors.at(-1) ?? "" }).toString();
  const key = `${query}#${revision}`;
  const current = entry?.key === key ? entry : null;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/v1/procurement?${query}`, { cache: "no-store", signal: controller.signal });
        const page = await response.json();
        if (!response.ok) throw new Error(page.message ?? "Pengajuan belum dapat dimuat.");
        if (!controller.signal.aborted) { setEntry({ key, page }); setCenters(page.centers); }
      } catch (err) {
        if (!controller.signal.aborted) setEntry({ key, error: err instanceof Error ? err.message : "Pengajuan belum dapat dimuat." });
      }
    }
    void load();
    return () => controller.abort();
  }, [key, query]);

  function resetSelection() { setCursors([]); setExpanded(""); setNotice(""); setError(""); }
  async function save(values: FormValues) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    const fingerprint = JSON.stringify(values);
    try {
      if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, id: crypto.randomUUID() };
      const id = pending.current.id;
      const response = await fetch("/api/v1/procurement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Pengadaan belum tersimpan.");
      pending.current = null;
      if (values.action === "submit") {
        setCenter(String(values.branch).trim().replace(/\s+/g, " ").toUpperCase());
        setStatus(""); setPurpose(""); setCursors([]); setExpanded(id); setForm(false); setNotice("Pengajuan tersimpan dan menunggu persetujuan.");
      } else {
        setNotice(values.action === "classify" ? "Kelas pengajuan tersimpan." : values.action === "receive" ? "Penerimaan tersimpan." : "Status pengajuan diperbarui.");
        setCursors([]);
      }
      setRevision(v => v + 1);
      onChanged?.();
    } catch (err) { setError(err instanceof Error ? err.message : "Penyimpanan belum terkonfirmasi. Coba lagi."); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const page = current?.page, counts = page?.counts ?? (entry?.page?.counts || null);
  return <div className="acc-workspace proc-workspace">
    <div className="module-heading"><div><h1>Pengadaan Barang</h1><p>Ajukan kebutuhan center paling lambat H-{procurementLeadDays}, yaitu {procurementLeadDays} hari kalender sebelum barang dibutuhkan.</p></div>
      {!form && <button className="button primary" disabled={busy} onClick={() => { setForm(true); setExpanded(""); setError(""); setNotice(""); }}><Plus size={17} />Ajukan barang</button>}</div>
    {notice && <div role="status" className="acc-message">{notice}</div>}
    {error && <div role="alert" className="acc-message acc-error">{error}</div>}
    {form && <RequestForm item={initialItem} manager={manager} fixed={!!fixedCenter} centers={centers} center={center} busy={busy} save={save} onClose={() => { setForm(false); setError(""); }} />}
    <section className="acc-panel">
      <div className="acc-section-head"><h2>{manager ? "Daftar pengajuan" : "Pengajuan saya"}</h2>
        <button type="button" disabled={busy} className="acc-icon" onClick={() => { setRevision(v => v + 1); setError(""); }} aria-label="Muat ulang daftar"><RefreshCw size={17} /></button></div>
      <div className="proc-filters"><label className="acc-inline-field">Center<select value={center} disabled={busy || !!fixedCenter} onChange={e => { setCenter(e.target.value); resetSelection(); }}>
        <option value="">Semua center</option>{Array.from(new Set([...centers, ...(center ? [center] : [])])).sort().map(name => <option key={name}>{name}</option>)}</select></label>
        <label className="acc-inline-field">Status<select value={status} disabled={busy} onChange={e => { setStatus(e.target.value); resetSelection(); }}>
          <option value="">Semua status</option><option value="IN_TRANSIT">Kiriman berjalan</option>{Object.entries(statusLabels).map(([code, label]) => <option value={code} key={code}>{label}</option>)}</select></label></div>
      <div className="proc-chips" role="group" aria-label="Saring menurut kelas">{purposeFilters.filter(([key]) => key !== "UNSET" || purpose === key || !!counts?.UNSET).map(([key, label]) =>
        <button key={key} type="button" disabled={busy} aria-pressed={purpose === key} onClick={() => { setPurpose(key); resetSelection(); }}>{label}{counts && <b>{number.format(key ? counts[key] : Object.values(counts).reduce((sum, n) => sum + n, 0))}</b>}</button>)}</div>
      {current?.error ? <p className="acc-message acc-error" role="alert">{current.error} <button className="acc-text" onClick={() => setRevision(v => v + 1)}>Coba lagi</button></p> :
        !page ? <p className="acc-empty" role="status">Memuat pengajuan…</p> : page.rows.length === 0 ? <div className="proc-empty"><ClipboardList size={26} />
          <strong>{center || status || purpose ? "Belum ada pengajuan yang sesuai filter." : "Belum ada pengajuan barang."}</strong>
          {(center || status || purpose) && <button className="acc-text" onClick={() => { setCenter(fixedCenter ?? ""); setStatus(""); setPurpose(""); resetSelection(); }}>Tampilkan semua pengajuan</button>}</div> :
        <div className="proc-list">{page.rows.map(row => <article className="proc-request" key={row.id}>
          <button className="proc-summary" type="button" disabled={busy} aria-expanded={expanded === row.id} aria-controls={`proc-${row.id}`}
            onClick={() => { setExpanded(expanded === row.id ? "" : row.id); setError(""); }}>
            <span className="proc-item"><small>{row.number} <CenterTag color={row.centerColor}>{row.branch}</CenterTag></small><strong>{row.item}</strong><small><PurposeTag value={row.purpose} />{row.actor} · {formatDate(row.at, false)}</small></span>
            <span className="proc-quantity"><strong>{number.format(row.quantity)} {row.unit}</strong><small>{categoryLabels[row.category]}</small></span>
            <span className={`proc-status s-${row.status.toLowerCase()}`}>{statusLabels[row.status]}</span><ChevronDown size={18} aria-hidden="true" /></button>
          <div id={`proc-${row.id}`} hidden={expanded !== row.id}>{expanded === row.id &&
            <RequestDetail key={`${row.id}-${revision}`} row={row} manager={manager} busy={busy} save={save} />}</div>
        </article>)}</div>}
      {(cursors.length > 0 || page?.next) && <div className="proc-pager">
        <button className="button secondary" disabled={busy || !cursors.length} onClick={() => { setCursors(p => p.slice(0, -1)); setExpanded(""); }}>Sebelumnya</button>
        <span>Halaman {cursors.length + 1}</span><button className="button secondary" disabled={busy || !page?.next} onClick={() => { if (page?.next) { setCursors([...cursors, page.next]); setExpanded(""); } }}>Berikutnya</button></div>}
    </section>
  </div>;
}
