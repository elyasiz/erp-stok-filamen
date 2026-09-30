"use client";

import { AlertCircle, CheckCircle2, LoaderCircle, Scale, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatNumber } from "./report-state";
import type { ViewId } from "./modules";

type StockUnit = { id: string; code: string; product: string; color: string; remainingGrams: number; status: string };

export default function StockGramCorrection({ item, onClose, onSaved, onNavigate }: {
  item: StockUnit;
  onClose: () => void;
  onSaved: (remainingGrams: number) => void;
  onNavigate: (view: ViewId) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState(String(item.remainingGrams));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [current, setCurrent] = useState(item);
  const pending = current.status === "NEEDS_WEIGHING";
  const blocked = pending || current.status === "IN_USE";
  const grams = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(grams) && grams >= 0 && grams <= 100000 && Math.abs(grams * 100 - Math.round(grams * 100)) < 0.000001;
  const difference = valid ? Math.round((grams - current.remainingGrams) * 100) / 100 : 0;

  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, []);

  const reload = async () => {
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/v1/inventory/${encodeURIComponent(item.id)}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Stok belum dapat dimuat.");
      setCurrent(body.item); setAmount(String(body.item.remainingGrams)); setStale(false);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Stok belum dapat dimuat."); }
    finally { setSaving(false); }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (blocked || stale || !valid || !difference || reason.trim().length < 3 || saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/v1/inventory/${encodeURIComponent(item.id)}/grams`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remainingGrams: grams, expectedRemainingGrams: current.remainingGrams, reason }),
      });
      const body = await response.json();
      if (!response.ok) { if (response.status === 409) setStale(true); throw new Error(body.message ?? "Koreksi gram belum dapat disimpan."); }
      onSaved(body.item.remainingGrams);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Koreksi gram belum dapat disimpan."); }
    finally { setSaving(false); }
  };

  return <dialog ref={dialog} className="stock-gram-dialog" aria-labelledby="stock-gram-title" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <div className="dialog-head"><div><span className="eyebrow">SUPER ADMIN · KOREKSI STOK</span><h2 id="stock-gram-title">Koreksi gram filamen</h2></div><button className="icon-button" type="button" onClick={onClose} disabled={saving} aria-label="Tutup koreksi gram"><X size={20} /></button></div>
    <div className="stock-gram-identity"><Scale size={23} /><div><strong>{current.product} · {current.color}</strong><small>{current.code}</small></div></div>
    {blocked ? <>
      <div className="warning-strip"><AlertCircle size={19} /><span>{pending ? "Filamen menunggu hasil timbang setelah print gagal. Perbarui gram melalui Verifikasi gram agar pemakaian dan stok dihitung bersama." : "Filamen masih berada dalam sesi aktif. Selesaikan penggunaan terlebih dahulu agar koreksi sisa stok tidak mengubah hitungan pemakaian sesi."}</span></div>
      <div className="dialog-actions"><button className="button secondary" onClick={onClose}>Tutup</button><button className="button primary" onClick={() => onNavigate(pending ? "weighings" : "usage-active")}>{pending ? "Buka Verifikasi gram" : "Buka penggunaan aktif"}</button></div>
    </> : <form onSubmit={(event) => void submit(event)}>
      <p className="report-note">Masukkan sisa filamen bersih yang benar saat ini. Untuk kesalahan gram pemakaian pada sesi, gunakan koreksi dari detail penggunaan.</p>
      <div className="stock-gram-amounts"><div><span>Gram tercatat</span><strong>{formatNumber(current.remainingGrams)} g</strong></div><div><span>Selisih koreksi</span><strong className={difference < 0 ? "negative-copy" : "positive-copy"}>{valid ? `${difference > 0 ? "+" : ""}${formatNumber(difference)} g` : "—"}</strong></div></div>
      <label className="stack-field"><span>Sisa gram yang benar *</span><input autoFocus required type="number" min="0" max="100000" step="0.01" inputMode="decimal" value={amount} disabled={saving || stale} aria-invalid={amount !== "" && !valid} onChange={(event) => setAmount(event.target.value)} /></label>
      {amount !== "" && !valid ? <p className="warning-copy">Isi 0–100.000 gram, maksimal 2 angka desimal.</p> : null}
      <label className="stack-field"><span>Alasan koreksi *</span><textarea required minLength={3} maxLength={500} disabled={saving} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Contoh: salah mengetik 100 gram, seharusnya 1.000 gram" /></label>
      <div className="summary-note safe"><CheckCircle2 size={18} /><span>Saldo stok diperbarui setelah disimpan. Gram sebelum dan sesudah, alasan, serta nama Super Admin tercatat di Aktivitas pengguna.</span></div>
      {error ? <div className="inventory-form-error" role="alert">{error}</div> : null}
      <div className="dialog-actions"><button className="button secondary" type="button" disabled={saving} onClick={onClose}>Batal</button>{stale ? <button className="button secondary" type="button" disabled={saving} onClick={() => void reload()}>Muat ulang stok</button> : null}<button className="button primary" type="submit" disabled={saving || stale || !valid || !difference || reason.trim().length < 3}>{saving ? <LoaderCircle className="spin" size={17} /> : <CheckCircle2 size={17} />}Simpan koreksi gram</button></div>
    </form>}
  </dialog>;
}
