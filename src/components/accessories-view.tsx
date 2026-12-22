"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardList, Copy, History, MapPin, Package, PackagePlus, Plus, RefreshCw, X } from "lucide-react";
import { useAuth } from "./auth-provider";
import { formatDate } from "./report-state";
import { MovementForm, NeedForm, OpeningForm, ReportForm, type SubmitAction } from "./accessory-forms";
import { branchSummary, jakartaDay, movementLabels, outgoing, summarizeUsage, type AccessoryState, type SupplyRequest } from "@/lib/accessory-data";
import { isStaff } from "@/lib/account-types";
import { canReceive, statusLabels } from "@/lib/procurement-data";
import "./accessories.css";

type Tab = "stock" | "history" | "needs" | "report";
const tabs = [
  { id: "stock", label: "Saldo stok", icon: Package }, { id: "history", label: "Riwayat", icon: History },
  { id: "needs", label: "Kebutuhan", icon: PackagePlus }, { id: "report", label: "Laporan cabang", icon: ClipboardList },
] as const;
type Form = { type: "move"; label: string; request?: SupplyRequest } | { type: "need" | "report" };
type Period = { from: string; to: string };

function PeriodFilter({ value, change }: { value: Period; change: (value: Period) => void }) {
  const [draft, setDraft] = useState(value);
  const [periodError, setPeriodError] = useState("");
  return <form className="acc-period" onSubmit={e => {
    e.preventDefault();
    if (Date.parse(draft.to) - Date.parse(draft.from) > 365 * 86400000) { setPeriodError("Pilih periode maksimal satu tahun."); return; }
    setPeriodError(""); change(draft);
  }}>
    <label>Dari<input type="date" required value={draft.from} max={draft.to || undefined} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
    <label>Sampai<input type="date" required min={draft.from || undefined} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
    <button className="button secondary">Terapkan</button>
    {periodError && <span role="alert">{periodError}</span>}
  </form>;
}

function StockHistory({ state, manager, filter, changeFilter }: { state: AccessoryState; manager: boolean; filter: string; changeFilter: (value: string) => void }) {
  const [pageSize, setPageSize] = useState(25);
  const rows = state.ledger.filter(row => !filter || row.label === filter);
  const usage = summarizeUsage(rows);
  return <>
    <div className="acc-section-head"><div><h2>{manager ? "Riwayat transaksi" : "Riwayat transaksi saya"}</h2><p>Waktu pencatatan menggunakan WIB.</p></div>
      <label className="acc-inline-field">Barang<select value={filter} onChange={e => { changeFilter(e.target.value); setPageSize(25); }}><option value="">Semua barang</option>
        {state.stock.map(row => <option key={row.label}>{row.label}</option>)}</select></label></div>
    {usage.length > 0 && <div className="acc-breakdown"><h3>Penyebab barang keluar</h3><ul>{usage.map(row =>
      <li key={row.label + ":" + row.reason}><span>{row.label} · {movementLabels[row.reason]}</span><strong>{row.units} unit</strong></li>)}</ul></div>}
    {rows.length ? <><div className="acc-scroll" tabIndex={0} aria-label="Riwayat lengkap"><table className="acc-table">
      <thead><tr><th>Waktu / pencatat</th><th>Barang</th><th>Alasan dan kegiatan</th><th>Perubahan</th><th>Saldo awal → akhir</th></tr></thead>
      <tbody>{rows.slice(0, pageSize).map(row => <tr key={row.id}><td>{formatDate(row.at)}<small>{row.actor}</small></td><td>{row.label}</td>
        <td><strong>{movementLabels[row.reason]}</strong><small>{row.note}</small></td><td className={row.delta < 0 ? "acc-minus" : "acc-plus"}>{row.delta > 0 ? "+" : ""}{row.delta}</td><td>{row.after - row.delta} → {row.after}</td></tr>)}</tbody>
    </table></div>{pageSize < rows.length && <button className="button secondary" onClick={() => setPageSize(pageSize + 25)}>Tampilkan lebih banyak</button>}</> :
      <p className="acc-empty">Belum ada transaksi untuk pilihan barang dan periode ini.</p>}
  </>;
}

export default function AccessoriesView() {
  const { user } = useAuth();
  const manager = !!user && isStaff(user);
  const [picked, setBranch] = useState(manager ? "BSD 2" : "");
  const [choices, setChoices] = useState<string[]>([]);
  const [adding, setAdding] = useState(false), [newBranch, setNewBranch] = useState("");
  const [period, setPeriod] = useState<Period>(() => ({ from: jakartaDay(), to: jakartaDay() }));
  const [tab, setTab] = useState<Tab>("stock"), [filter, setFilter] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data?: AccessoryState; error?: string } | null>(null);
  const [notice, setNotice] = useState(""), [error, setError] = useState(""), [copyText, setCopyText] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef<{ fingerprint: string; id: string } | null>(null);
  // Coach mulai dari center utamanya, yang ditentukan server.
  const branch = picked || loaded?.data?.branch || "";
  const query = new URLSearchParams({ ...(picked && { branch: picked }), ...period }).toString();
  const key = `${query}&revision=${revision}`;
  const state = loaded?.key === key ? loaded.data : undefined;
  const readError = loaded?.key === key ? loaded.error : "";

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const resp = await fetch(`/api/v1/accessories?${query}`, { cache: "no-store", signal: controller.signal });
        const result = await resp.json();
        if (!resp.ok) throw new Error(result.message ?? "Gagal memuat stok aksesori.");
        if (!controller.signal.aborted) { setLoaded({ key, data: result }); setChoices(result.branches); }
      } catch (err) {
        if (!controller.signal.aborted) setLoaded({ key, error: err instanceof Error ? err.message : "Gagal memuat stok aksesori." });
      }
    }
    void read();
    return () => controller.abort();
  }, [key, query]);

  const show = (next: Tab) => { setTab(next); setForm(null); setError(""); setNotice(""); setCopyText(""); };
  const selectBranch = (next: string) => {
    setBranch(next); setAdding(false); setNewBranch(""); setFilter(""); show("stock"); pending.current = null;
  };
  const open = (next: Form) => { setForm(next); setError(""); setNotice(""); setCopyText(""); };
  const save: SubmitAction = async fields => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const isNeed = fields.kind === "need";
      const body = isNeed ? { ...fields, branch, action: "submit", category: "ACCESSORY" } : { ...fields, branch };
      const fingerprint = JSON.stringify(body);
      if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, id: crypto.randomUUID() };
      const resp = await fetch(isNeed ? "/api/v1/procurement" : "/api/v1/accessories", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, id: pending.current.id }) });
      const result = await resp.json();
      if (!resp.ok) throw new Error(result.message ?? "Pencatatan belum berhasil.");
      pending.current = null; setForm(null); setCopyText(""); setRevision(v => v + 1);
      if (fields.kind === "setup") { setTab("stock"); setNotice(`Saldo awal ${branch} tersimpan.`); }
      else if (fields.kind === "move") { setTab(fields.requestId ? "needs" : "stock"); setNotice("Transaksi tersimpan. Saldo dan riwayat barang sudah diperbarui."); }
      else if (fields.kind === "need") { setTab("needs"); setNotice("Pengajuan tersimpan dan menunggu persetujuan di Pengadaan Barang."); }
      else { setTab("report"); setNotice("Laporan workshop dan kendala cabang tersimpan."); }
    } catch (err) { setError(err instanceof Error ? err.message : "Penyimpanan belum terkonfirmasi. Coba kembali."); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const copy = async () => {
    if (!state) return;
    const message = branchSummary(branch, state, period.from, period.to);
    try { await navigator.clipboard.writeText(message); setNotice("Laporan disalin. Tempelkan ke WhatsApp saat diperlukan."); setCopyText(""); }
    catch { setCopyText(message); }
  };
  const refresh = () => { setForm(null); setError(""); setCopyText(""); setRevision(v => v + 1); };
  const switchPeriod = (next: Period) => { setPeriod(next); setCopyText(""); setNotice(""); };
  const openNeeds = state?.needs.filter(row => row.received < row.quantity && row.status !== "REJECTED").length ?? 0;
  const dayOut = state?.ledger.reduce((sum, row) => sum + (outgoing.includes(row.reason) ? -row.delta : 0), 0) ?? 0;

  return <div className="acc-workspace">
    <div className="module-heading"><div><h1>Stok aksesori</h1><p>Pemakaian, saldo, dan kebutuhan barang workshop per cabang.</p></div>
      <div className="acc-tools"><label className="acc-branch"><MapPin size={17} /><span>Cabang</span><select value={branch} disabled={busy}
        onChange={e => e.target.value === "" ? setAdding(true) : selectBranch(e.target.value)}>
        {[...new Set([branch, ...choices])].filter(Boolean).sort().map(name => <option key={name}>{name}</option>)}{manager && <option value="">Tambah cabang…</option>}
      </select></label><button className="acc-icon" onClick={refresh} disabled={busy} aria-label="Muat ulang data"><RefreshCw size={17} /></button></div>
    </div>
    {adding && <form className="acc-panel acc-period" onSubmit={e => { e.preventDefault(); const value = newBranch.trim().replace(/\s+/g, " ").toUpperCase(); if (value) selectBranch(value); }}>
      <label>Nama cabang<input autoFocus required maxLength={60} value={newBranch} onChange={e => setNewBranch(e.target.value)} /></label><button className="button primary">Buka cabang</button><button type="button" className="button secondary" onClick={() => setAdding(false)}>Batal</button>
    </form>}
    {notice && <div className="acc-message" role="status">{notice}</div>}
    {readError && <div className="acc-message acc-error" role="alert">{readError} <button className="acc-text" onClick={refresh}>Coba lagi</button></div>}
    {error && <div className="acc-message acc-error" role="alert">{error}</div>}
    {!state && !readError && <div className="acc-panel" role="status">Memuat data {branch}…</div>}
    {state && !state.ready && (manager ? <OpeningForm key={branch} branch={branch} save={save} busy={busy} /> :
      <p className="acc-panel">Saldo awal {branch} belum dikonfirmasi oleh Admin Stok atau Owner.</p>)}
    {state?.ready && <>
      <div className="acc-tabs" role="group" aria-label="Bagian stok aksesori">{tabs.filter(t => manager || t.id !== "report").map(t =>
        <button key={t.id} className={tab === t.id ? "active" : ""} aria-pressed={tab === t.id} disabled={busy} onClick={() => show(t.id)}><t.icon size={17} />{t.label}</button>)}</div>
      {form && <section className="acc-panel acc-editor"><div className="acc-section-head"><h2>{form.type === "move" ? (form.request ? "Terima pengajuan" : "Catat transaksi") : form.type === "need" ? "Ajukan kebutuhan" : "Perbarui laporan workshop"}</h2>
        <button className="acc-icon" disabled={busy} onClick={() => { setForm(null); setError(""); }} aria-label="Tutup formulir"><X size={17} /></button></div>
        <fieldset disabled={busy}>
          {form.type === "move" && <MovementForm key={form.request?.id ?? form.label} state={state} manager={manager} selected={form.label} request={form.request} save={save} busy={busy} />}
          {form.type === "need" && <NeedForm state={state} save={save} busy={busy} />}
          {form.type === "report" && state.report && <ReportForm report={state.report} save={save} busy={busy} />}
        </fieldset>
      </section>}
      {tab === "stock" && !form && <>
        <div className="acc-metrics"><div><span>Jenis dan varian</span><strong>{state.stock.length}</strong></div>
          <div><span>{manager ? "Barang keluar" : "Barang keluar saya"}</span><strong>{dayOut} <small>unit</small></strong><small>{period.from} s.d. {period.to}</small></div>
          <div><span>{manager ? "Pengajuan terbuka" : "Pengajuan saya terbuka"}</span><strong>{openNeeds}</strong></div></div>
        <section className="acc-panel"><div className="acc-section-head"><div><h2>Saldo per barang</h2><p>{branch} · jumlah terkini dalam unit</p></div>
          <button className="button primary" onClick={() => open({ type: "move", label: "" })}><Plus size={17} />Catat transaksi</button></div>
          <div className="acc-scroll"><table className="acc-table"><thead><tr><th>Barang dan varian</th><th>Stok tersisa</th><th>Rincian</th></tr></thead><tbody>{state.stock.map(row =>
            <tr key={row.label}><td><strong>{row.label}</strong></td><td><span className={row.quantity === 0 ? "acc-qty empty" : "acc-qty"}>{row.quantity}</span></td>
              <td><button className="acc-text" onClick={() => { setFilter(row.label); show("history"); }} aria-label={`Lihat riwayat ${row.label}`}>Lihat riwayat</button></td></tr>)}</tbody></table></div>
        </section></>}
      {tab === "history" && <section className="acc-panel"><PeriodFilter value={period} change={switchPeriod} />
        <StockHistory state={state} manager={manager} filter={filter} changeFilter={setFilter} /></section>}
      {tab === "needs" && !form && <section className="acc-panel"><div className="acc-section-head"><div><h2>{manager ? "Pengajuan kebutuhan" : "Pengajuan kebutuhan saya"}</h2><p>Lacak persetujuan dan pengiriman di <a className="acc-text" href="#pengadaan-barang">Pengadaan Barang</a>.</p></div>
        <button className="button primary" onClick={() => open({ type: "need" })}><Plus size={17} />Ajukan kebutuhan</button></div>
        {state.needs.length ? <div className="acc-need-list">{state.needs.map(row =>
          <article className="acc-need" key={row.id}><div><strong>{row.label}</strong><p>{row.note}</p><small>{row.actor} · {formatDate(row.at)} WIB</small></div>
            <div><strong>{row.received} / {row.quantity} unit diterima</strong><small>{statusLabels[row.status]}</small></div>
            {manager && canReceive(row.status) && <button className="button secondary" onClick={() => open({ type: "move", label: row.label, request: row })}>Terima barang</button>}
          </article>)}</div> : <p className="acc-empty">Belum ada pengajuan kebutuhan.</p>}
      </section>}
      {tab === "report" && !form && <section className="acc-panel"><div className="acc-section-head"><div><h2>Laporan workshop {branch}</h2>
        {state.report && <p>Diperbarui {formatDate(state.report.at)} WIB oleh {state.report.actor}</p>}</div>
        {manager && <button className="button secondary" onClick={() => open({ type: "report" })}>Perbarui data</button>}</div>
        <div className="acc-metrics acc-report-metrics"><div><span>Workshop 8 sesi</span><strong>{state.report?.longCount ?? "—"} <small>murid</small></strong></div>
          <div><span>Workshop 1–2 sesi</span><strong>{state.report?.shortCount ?? "—"} <small>murid</small></strong></div></div>
        <h3>Kendala dan kebutuhan cabang</h3><p className="acc-notes">{state.report?.note || "Belum ada catatan."}</p>
        <div className="acc-report-copy"><h3>Ringkasan untuk WhatsApp</h3><p>Pilih periode barang keluar. Saldo stok dan pengajuan mengikuti kondisi terkini.</p>
        <PeriodFilter value={period} change={switchPeriod} /><button className="button primary" onClick={() => void copy()}><Copy size={16} />Salin laporan</button>
        {copyText && <label className="acc-inline-field">Salin teks laporan<textarea readOnly rows={10} value={copyText} onFocus={e => e.target.select()} /></label>}</div>
      </section>}
    </>}
  </div>;
}
