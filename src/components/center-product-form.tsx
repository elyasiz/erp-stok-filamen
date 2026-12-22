"use client";
import { useState } from "react";
import type { CenterStock } from "@/lib/center-data";
import type { SaveCenter } from "./center-import";

const movements = {
  PRODUCT_OPEN: "Saldo awal produk",
  PRODUCT_IN: "Produk masuk",
  PRODUCT_OUT: "Produk keluar",
} as const;

export default function CenterProductForm({products, staff, busy, save}: {
  products: CenterStock[]; staff: boolean; busy: boolean; save: SaveCenter;
}) {
  const [reason, setReason] = useState<keyof typeof movements>(staff && !products.length ? "PRODUCT_OPEN" : staff ? "PRODUCT_IN" : "PRODUCT_OUT");
  if (!staff && !products.length) return null;
  return <details className="acc-panel">
    <summary>Catat transaksi produk</summary>
    <form className="acc-form" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget, values = new FormData(form);
      if (await save({action:"product", reason, label:values.get("product"), quantity:Number(values.get("quantity")), note:values.get("note")}, "Transaksi produk tersimpan.")) {
        form.reset();
      }
    }}>
      <label>Jenis transaksi<select value={reason} disabled={busy} onChange={event => setReason(event.target.value as keyof typeof movements)}>
        {Object.entries(movements).filter(([key]) => staff || key === "PRODUCT_OUT").map(([key,title]) =>
          <option key={key} value={key}>{title}</option>)}
      </select></label>
      <label>Nama produk dan varian{reason === "PRODUCT_OUT"
        ? <select key={reason} name="product" required defaultValue=""><option value="">Pilih produk</option>
          {products.filter(p => p.quantity > 0).map(p => <option key={p.key} value={p.label}>{p.label} ({p.quantity} unit)</option>)}
        </select>
        : <input key={reason} name="product" required maxLength={90} list={reason === "PRODUCT_IN" ? "center-product-names" : undefined}/>}
      </label>
      <datalist id="center-product-names">{products.map(p => <option key={p.key} value={p.label}/>)}</datalist>
      <label>Jumlah unit<input name="quantity" type="number" required min={reason === "PRODUCT_OPEN" ? 0 : 1} max={1000000} step="1"/></label>
      <label>Keterangan<input name="note" required minLength={3} maxLength={300}/></label>
      <button className="button primary" disabled={busy}>Simpan transaksi produk</button>
    </form>
  </details>;
}
