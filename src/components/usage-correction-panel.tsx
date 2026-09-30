"use client";

import { AlertCircle, CheckCircle2, History, LoaderCircle, Pencil } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./auth-provider";
import { formatDate, formatNumber } from "./report-state";
import type { ViewId } from "./modules";

export type CorrectionSession = {
  id: string;
  number: string;
  status: string;
  needsWeighing?: boolean;
  items: Array<{
    inventoryItemId: string;
    code: string;
    product: string | null;
    color: string | null;
    startingGrams: number;
    usedGrams: number | null;
    measurementStatus?: "MEASURED" | "PENDING";
  }>;
};

type Correction = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string;
  requestedByName: string;
  reviewedByName: string | null;
  reviewNote: string;
  createdAt: string;
  reviewedAt: string | null;
  items: Array<{ inventoryItemId: string; code: string; beforeUsedGrams: number; afterUsedGrams: number; stockDeltaGrams: number }>;
};

const statusLabel = { PENDING: "Menunggu peninjauan", APPROVED: "Disetujui", REJECTED: "Ditolak" } as const;
const validAmount = (value: string, maximum: number) => {
  const amount = Number(value);
  return value.trim() !== "" && Number.isFinite(amount) && amount >= 0 && amount <= maximum && Math.abs(amount * 100 - Math.round(amount * 100)) < 0.000001;
};

export default function UsageCorrectionPanel({ session, onChanged, onNavigate }: { session: CorrectionSession; onChanged?: () => void; onNavigate?: (view: ViewId) => void }) {
  const { user } = useAuth();
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true); setLoadFailed(false);
    try {
      const response = await fetch(`/api/v1/usages/${encodeURIComponent(session.id)}/corrections`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Riwayat koreksi belum dapat dimuat.");
      setCorrections(body.corrections);
    } catch (failure) { setLoadFailed(true); setError(failure instanceof Error ? failure.message : "Riwayat koreksi belum dapat dimuat."); }
    finally { setLoading(false); }
  }, [session.id]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const pending = corrections.find((item) => item.status === "PENDING");
  const awaitingWeighing = Boolean(session.needsWeighing || session.items.some((item) => item.measurementStatus === "PENDING"));
  const editableItems = session.items.filter((item) => item.usedGrams !== null && item.measurementStatus !== "PENDING");
  const allValid = editableItems.length > 0 && editableItems.every((item) => validAmount(amounts[item.inventoryItemId] ?? "", item.startingGrams));
  const changed = allValid && editableItems.some((item) => Number(amounts[item.inventoryItemId]) !== item.usedGrams);
  const stockDelta = allValid ? editableItems.reduce((total, item) => total + (item.usedGrams ?? 0) - Number(amounts[item.inventoryItemId]), 0) : 0;
  const openForm = () => {
    setAmounts(Object.fromEntries(editableItems.map((item) => [item.inventoryItemId, String(item.usedGrams ?? "")])))
    setReason(""); setError(""); setNotice(""); setEditing(true);
  };
  const submit = async () => {
    if (saving || loading || loadFailed || pending || !allValid || !changed || reason.trim().length < 3) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/v1/usages/${encodeURIComponent(session.id)}/corrections`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, items: editableItems.map((item) => ({ inventoryItemId: item.inventoryItemId, usedGrams: Number(amounts[item.inventoryItemId]) })) }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Koreksi belum dapat disimpan.");
      setEditing(false);
      setNotice(body.correction.status === "APPROVED" ? "Koreksi diterapkan dan saldo stok sudah diperbarui." : "Permintaan dikirim kepada Admin/Owner untuk ditinjau.");
      await load();
      onChanged?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Koreksi belum dapat disimpan."); await load(); }
    finally { setSaving(false); }
  };

  if (session.status !== "COMPLETED") return null;
  if (awaitingWeighing) return <section className="usage-correction-panel" aria-labelledby={`correction-${session.id}`}>
    <div className="section-title"><div><h3 id={`correction-${session.id}`}>Koreksi gram penggunaan</h3><p>Koreksi tersedia setelah hasil timbang disahkan.</p></div><History size={20} /></div>
    <div className="warning-strip"><AlertCircle size={18} /><span>Gram pada sesi ini masih berupa cadangan. Admin/Owner perlu menyelesaikan <strong>Verifikasi gram</strong> terlebih dahulu.</span></div>
    {user?.role !== "COACH" && onNavigate ? <button className="button secondary" onClick={() => onNavigate("weighings")}>Buka Verifikasi gram</button> : null}
  </section>;
  return <section className="usage-correction-panel" aria-labelledby={`correction-${session.id}`}>
    <div className="section-title"><div><h3 id={`correction-${session.id}`}>Edit gram pemakaian filamen</h3><p>{user?.role === "OWNER" ? "Super Admin dapat langsung memperbaiki gram terpakai pada sesi ini. Sisa stok dan laporan ikut disesuaikan." : "Perbaiki gram terpakai pada sesi ini. Angka lama tetap tersimpan dalam riwayat audit."}</p></div><History size={20} /></div>
    {loading ? <p className="correction-loading"><LoaderCircle className="spin" size={17} /> Memuat riwayat koreksi...</p> : null}
    {pending ? <div className="correction-pending"><strong>Menunggu peninjauan Admin/Owner</strong><span>Diajukan oleh {pending.requestedByName} · {formatDate(pending.createdAt)}</span><p>{pending.reason}</p>{pending.items.map((item) => <small key={item.inventoryItemId}>{item.code}: {formatNumber(item.beforeUsedGrams)} g → {formatNumber(item.afterUsedGrams)} g · stok {item.stockDeltaGrams > 0 ? "+" : ""}{formatNumber(item.stockDeltaGrams)} g</small>)}</div> : null}
    {pending && user?.role !== "COACH" && onNavigate ? <button className="button secondary" onClick={() => onNavigate("corrections")}>Tinjau koreksi yang menunggu</button> : null}
    {!loading && !loadFailed && !pending && !editing ? <button className={`button ${user?.role === "OWNER" ? "primary" : "secondary"}`} type="button" onClick={openForm}><Pencil size={16} /> {user?.role === "COACH" ? "Ajukan koreksi" : "Edit gram filamen"}</button> : null}
    {editing ? <div className="correction-form">
      <p className="report-note">Isi jumlah gram yang benar-benar terpakai untuk setiap filamen. Contoh: salah input 200 g, seharusnya 20 g; stok akan bertambah kembali 180 g.</p>
      <div className="usage-gram-fields">{editableItems.map((item) => {
        const value = amounts[item.inventoryItemId] ?? "";
        const valid = validAmount(value, item.startingGrams);
        const delta = valid ? (item.usedGrams ?? 0) - Number(value) : null;
        return <article className="usage-gram-field" key={item.inventoryItemId}><div><strong>{item.product ?? "Filamen"} · {item.color ?? "—"}</strong><small>{item.code}</small></div><p>Terpakai sebelumnya: <strong>{formatNumber(item.usedGrams ?? 0)} g</strong></p><label className="stack-field"><span>Gram terpakai yang benar *</span><input aria-label={`Gram terpakai yang benar ${item.code}`} type="number" min="0" max={item.startingGrams} step="0.01" inputMode="decimal" value={value} disabled={saving || loading || loadFailed || Boolean(pending)} aria-invalid={!valid} onChange={(event) => setAmounts((current) => ({ ...current, [item.inventoryItemId]: event.target.value }))} /></label><small>Isi 0–{formatNumber(item.startingGrams)} g, maksimal 2 angka desimal.</small><p className={delta !== null && delta >= 0 ? "positive-copy" : "negative-copy"}>Penyesuaian stok: <strong>{delta === null ? "—" : `${delta > 0 ? "+" : ""}${formatNumber(delta)} g`}</strong></p></article>;
      })}</div>
      <label className="stack-field"><span>Alasan koreksi *</span><textarea required minLength={3} maxLength={500} value={reason} disabled={saving} onChange={(event) => setReason(event.target.value)} placeholder="Contoh: salah ketik setelah penimbangan" /></label>
      <div className="correction-preview"><CheckCircle2 size={18} /><span>{allValid ? `Dampak pada stok saat ini: ${stockDelta > 0 ? "+" : ""}${formatNumber(stockDelta)} gram.` : "Lengkapi gram sebenarnya untuk seluruh unit."}</span></div>
      <div className="dialog-actions"><button className="button secondary" type="button" disabled={saving} onClick={() => setEditing(false)}>Batal</button><button className="button primary" type="button" disabled={saving || loading || loadFailed || Boolean(pending) || !allValid || !changed || reason.trim().length < 3} onClick={() => void submit()}>{saving ? <LoaderCircle className="spin" size={17} /> : null}{user?.role === "COACH" ? "Kirim permintaan" : "Simpan koreksi gram"}</button></div>
    </div> : null}
    {notice ? <div className="info-strip" role="status"><CheckCircle2 size={17} />{notice}</div> : null}
    {error ? <div className="inventory-form-error" role="alert"><AlertCircle size={17} />{error}</div> : null}
    {loadFailed ? <button className="button secondary" disabled={loading} onClick={() => { setError(""); void load(); }}>Muat ulang riwayat koreksi</button> : null}
    {corrections.filter((item) => item.status !== "PENDING").length ? <details className="correction-history"><summary>Riwayat koreksi ({corrections.filter((item) => item.status !== "PENDING").length})</summary>{corrections.filter((item) => item.status !== "PENDING").map((item) => <article key={item.id}><span className={`status ${item.status === "APPROVED" ? "success" : "warning"}`}><i />{statusLabel[item.status]}</span><strong>{item.reason}</strong><small>{item.requestedByName} · {formatDate(item.createdAt)}{item.reviewedByName ? ` · Ditinjau ${item.reviewedByName}` : ""}</small>{item.reviewNote ? <p>Catatan: {item.reviewNote}</p> : null}</article>)}</details> : null}
  </section>;
}
