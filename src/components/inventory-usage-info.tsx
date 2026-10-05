"use client";

import { AlertCircle, LoaderCircle, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import type { getInventoryDetail } from "@/lib/inventory-db";
import type { InventoryItem } from "./modules";
import { formatDate } from "./report-state";

type InventoryDetail = NonNullable<Awaited<ReturnType<typeof getInventoryDetail>>>;

export default function InventoryUsageInfo({ itemId, onLoaded }: { itemId: string; onLoaded: (item: InventoryItem) => void }) {
  const [detail, setDetail] = useState<InventoryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/inventory/${encodeURIComponent(itemId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? "Informasi pengguna belum dapat dimuat.");
        if (!controller.signal.aborted) { setDetail(body.item); onLoaded(body.item); }
      })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Informasi pengguna belum dapat dimuat."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [itemId, onLoaded, revision]);

  if (loading) return <p className="inventory-usage-loading" role="status"><LoaderCircle className="spin" size={17} /> Memuat pengguna filamen...</p>;
  if (error) return <div className="inventory-usage-error" role="alert"><p><AlertCircle size={17} />{error}</p><button className="button secondary" onClick={() => { setError(""); setLoading(true); setRevision((value) => value + 1); }}>Coba lagi</button></div>;
  const usage = detail?.activeUsage;
  if (!usage) return detail?.status === "IN_USE" ? <div className="warning-strip"><AlertCircle size={18} /><span>Filamen berstatus Digunakan, tetapi sesi aktif belum ditemukan. Periksa menu Penggunaan aktif.</span></div> : null;

  return <section className="inventory-usage-info" aria-label="Pengguna filamen saat ini">
    <div className="inventory-usage-person"><UserRound size={23} /><div><h3>Sedang digunakan oleh</h3><strong>{usage.userName || "Nama tidak tercatat"}</strong></div></div>
    <dl><div><dt>Nomor sesi</dt><dd>{usage.number}</dd></div><div><dt>Kelas / kegiatan</dt><dd>{usage.activityName || "Tidak tercatat"}</dd></div><div><dt>Mulai penggunaan (WIB)</dt><dd>{formatDate(usage.startedAt)}</dd></div></dl>
  </section>;
}
