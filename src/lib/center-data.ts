import { jakartaDay } from "./accessory-data";

export function centerLabel(branch: string) {
  return branch === "BSD 2" ? "BSD West Village (BSD 2)" : branch;
}
export type Snapshot = {
  day: string; deliveryDay: string;
  accessories: { label: string; physical: number; delivery: number }[];
  spools: { brand: string; color: string; grams: number; deleted?: boolean }[];
};
export const stockCategories = {filament:"Stok Filamen", accessory:"Perlengkapan Kelas", product:"Stok Produk TIDIGO"} as const;
export type CenterStock = { kind: keyof typeof stockCategories; key: string; label: string; code: string; color: string; quantity: number; status: string };
export type CenterCount = { id: string; label: string; unit: string; book: number; physical: number; note: string; actor: string; at: string; state: string; reviewer: string | null };
export type CenterEvent = { at: string; label: string; reason: string; delta: number | null; balance: number | null; unit: string; actor: string; note: string };
export type Directory = { branches: { name: string; displayName?: string | null; grams: number; units: number; productUnits: number; productItems: number; shipping: number; ready: boolean; unlinked: number; low: number; recapWeek: string | null }[]; coaches: { id: string; name: string; branch: string | null }[] };
export type CenterDetail = { stock: CenterStock[]; counts: CenterCount[]; history: CenterEvent[]; shipping: number; ready: boolean; snapshot: Snapshot | null; linkedRows: number[]; needs: ClassNeed[]; recap: Recap | null; low: LowReport[] };

export type Recap = { week: string; actor: string; at: string };
export type LowReport = { key: string; actor: string; at: string };

const dayFormat = new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short" });
/** Minggu (Senin–Minggu, WIB) yang harus direkap: dibuka setiap Sabtu dan tetap bisa diisi sampai Jumat berikutnya. */
export function recapWeek(now = new Date()) {
  const date = new Date(jakartaDay(now) + "T00:00:00Z"), index = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - index - (index < 5 ? 7 : 0));
  const end = new Date(date); end.setUTCDate(end.getUTCDate() + 6);
  return { start: date.toISOString().slice(0, 10), label: dayFormat.format(date) + " – " + dayFormat.format(end) };
}

// Kebutuhan = jumlah minimal yang harus tersedia per jenis kelas. null = tidak dipakai di kelas itu.
export type NeedKind = "accessory" | "filament";
export type ClassNeed = { kind: NeedKind; key: string; label: string; workshop: number | null; regular: number | null };
export type NeedStatus = "UNSET" | "UNLISTED" | "SHORT" | "ENOUGH";
export type NeedRow = ClassNeed & { stock: number | null; short: number; status: NeedStatus };

/** Satu baris per perlengkapan dan per warna filamen; stoknya dipakai bersama oleh kedua kelas. */
export function classNeeds(detail: Pick<CenterDetail, "stock" | "snapshot" | "linkedRows" | "needs">): NeedRow[] {
  const rows = new Map<string, { kind: NeedKind; key: string; label: string; stock: number | null }>();
  const add = (kind: NeedKind, name: string, quantity: number) => {
    const label = name.trim().replace(/\s+/g, " "), key = label.toLowerCase(), id = kind + ":" + key;
    const row = rows.get(id) ?? { kind, key, label, stock: 0 };
    row.stock = Math.round(((row.stock ?? 0) + quantity) * 100) / 100;
    rows.set(id, row);
  };
  for (const s of detail.stock) {
    if (s.kind === "accessory") add("accessory", s.label, s.quantity);
    else if (s.kind === "filament") add("filament", s.color, ["DAMAGED", "INACTIVE"].includes(s.status) ? 0 : s.quantity);
  }
  detail.snapshot?.spools.forEach((s, i) => {
    if (!s.deleted && !detail.linkedRows.includes(i + 1)) add("filament", s.color, s.grams);
  });
  const saved = new Map(detail.needs.map(n => [n.kind + ":" + n.key, n]));
  for (const [id, n] of saved) if (!rows.has(id)) rows.set(id, { kind: n.kind, key: n.key, label: n.label, stock: null });
  return [...rows].map(([id, row]) => {
    // Belum diatur: perlengkapan lama adalah barang Workshop, filamen dipakai kedua kelas.
    const need = saved.get(id) ?? { workshop: 0, regular: row.kind === "filament" ? 0 : null };
    const total = (need.workshop ?? 0) + (need.regular ?? 0);
    const short = Math.max(0, Math.round((total - (row.stock ?? 0)) * 100) / 100);
    const status: NeedStatus = row.stock === null ? "UNLISTED" : total === 0 ? "UNSET" : short > 0 ? "SHORT" : "ENOUGH";
    return { ...row, workshop: need.workshop, regular: need.regular, short, status };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, "id"));
}
