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
export type Directory = { branches: { name: string; color: number; displayName?: string | null; grams: number; units: number; productUnits: number; productItems: number; shipping: number; ready: boolean; unlinked: number; low: number; recapWeek: string | null }[]; coaches: { id: string; name: string; branch: string | null; centers: string[] }[] };
export type CenterDetail = { stock: CenterStock[]; counts: CenterCount[]; history: CenterEvent[]; shipping: number; ready: boolean; snapshot: Snapshot | null; linkedRows: number[]; codes: string[]; printers: CenterPrinter[]; needs: ClassNeed[]; recap: Recap | null; low: LowReport[] };

/** due = jumlah perawatan yang perlu dikerjakan akun yang sedang membuka. */
export type CenterPrinter = { id: string; name: string; blocked: boolean; due: number };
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
export type NeedRow = ClassNeed & { stock: number | null; items: number; short: number; status: NeedStatus };

/** Ring dihitung sebagai satu kebutuhan, bukan per warna. Aturan yang sama ada di tidigo_need_key (center-schema). */
export function needLabel(name: string) {
  const label = name.trim().replace(/\s+/g, " ");
  return /^ring besi(?![a-z0-9])/i.test(label) ? "Ring Besi" : /^ring (dari )?3d(?![a-z0-9])/i.test(label) ? "Ring 3D" : label;
}

/** Satu baris per perlengkapan (semua warna Ring Besi dan Ring 3D digabung) dan per warna filamen; stoknya dipakai bersama oleh kedua kelas. */
export function classNeeds(detail: Pick<CenterDetail, "stock" | "snapshot" | "linkedRows" | "needs">): NeedRow[] {
  const rows = new Map<string, { kind: NeedKind; key: string; label: string; stock: number | null; items: number }>();
  const add = (kind: NeedKind, name: string, quantity: number) => {
    const label = kind === "accessory" ? needLabel(name) : name.trim().replace(/\s+/g, " "), key = label.toLowerCase(), id = kind + ":" + key;
    const row = rows.get(id) ?? { kind, key, label, stock: 0, items: 0 };
    row.items++;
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
  // Angka yang terlanjur diisi per warna dijumlahkan sampai kebutuhan gabungannya diatur.
  const sum = (a: number | null, b: number | null) => a === null ? b : a + (b ?? 0);
  for (const n of detail.needs) {
    const label = n.kind === "accessory" ? needLabel(n.label) : n.label, key = label.toLowerCase(), id = n.kind + ":" + key;
    if (n.kind !== "accessory" || key === n.key || key === n.label.toLowerCase()) continue;
    saved.delete(n.kind + ":" + n.key);
    if (detail.needs.some(other => other.kind === n.kind && other.key === key)) continue;
    const total = saved.get(id);
    saved.set(id, { kind: n.kind, key, label, workshop: sum(total?.workshop ?? null, n.workshop), regular: sum(total?.regular ?? null, n.regular) });
  }
  for (const [id, n] of saved) if (!rows.has(id)) rows.set(id, { kind: n.kind, key: n.key, label: n.label, stock: null, items: 0 });
  return [...rows].map(([id, row]) => {
    // Belum diatur: perlengkapan lama adalah barang Workshop, filamen dipakai kedua kelas.
    const need = saved.get(id) ?? { workshop: 0, regular: row.kind === "filament" ? 0 : null };
    const total = (need.workshop ?? 0) + (need.regular ?? 0);
    const short = Math.max(0, Math.round((total - (row.stock ?? 0)) * 100) / 100);
    const status: NeedStatus = row.stock === null ? "UNLISTED" : total === 0 ? "UNSET" : short > 0 ? "SHORT" : "ENOUGH";
    return { ...row, workshop: need.workshop, regular: need.regular, short, status };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, "id"));
}

/** Rekap tetap menghitung sisa per barang di rak, dengan pembagian kelas dari kebutuhan gabungannya. */
export function recapRows(detail: Pick<CenterDetail, "stock">, needs: NeedRow[]): NeedRow[] {
  return detail.stock.filter(s => s.kind === "accessory").map(s => ({
    ...needs.find(n => n.kind === "accessory" && n.key === needLabel(s.label).toLowerCase())!, key: s.key, label: s.label, stock: s.quantity, items: 1,
  })).sort((a, b) => a.label.localeCompare(b.label, "id"));
}

export const needName = (row: Pick<NeedRow, "kind" | "label">) => row.kind === "filament" ? "Filamen " + row.label : row.label;

export type AttentionRow = { need: NeedRow; reporter: string | null };
/** Satu baris per barang yang kurang, menipis (filamen < 500 g, perlengkapan <= 5 unit), atau dilaporkan coach; yang terberat di atas. */
/** Kelas yang sudah pasti dari angka kebutuhan; null berarti pengaju memilih sendiri. */
export function needPurpose(need: NeedRow): "WORKSHOP" | "REGULAR" | null {
  if (need.status === "UNSET" || (need.workshop === null) === (need.regular === null)) return null;
  return need.workshop === null ? "REGULAR" : "WORKSHOP";
}

/** Keadaan stok center untuk satu pengajuan, supaya Owner tidak perlu membuka Stok Center dahulu. */
export type RequestStock = { state: "FOUND"; group: string | null; quantity: number; need: number | null; variant: number | null; unit: "unit" | "g" } | { state: "UNKNOWN" | "NOT_READY" };
const words = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const same = (a: string, b: string) => words(a).join(" ") === words(b).join(" ");
const colorWords: Record<string, string> = { yellow: "kuning", red: "merah", blue: "biru", black: "hitam", white: "putih", green: "hijau", orange: "oranye", purple: "ungu", grey: "abu", gray: "abu", brown: "cokelat", coklat: "cokelat" };
const colors = (value: string) => words(value).map(word => colorWords[word] ?? word);

export function requestStock(category: string, label: string, detail: Pick<CenterDetail, "stock" | "snapshot" | "linkedRows" | "needs" | "ready">): RequestStock | null {
  if (category === "GENERAL") return null;
  const sum = (rows: CenterStock[]) => rows.reduce((total, row) => total + row.quantity, 0);
  if (category === "PRODUCT") {
    const rows = detail.stock.filter(row => row.kind === "product" && same(row.label, label));
    return rows.length ? { state: "FOUND", group: null, quantity: sum(rows), need: null, variant: null, unit: "unit" } : { state: "UNKNOWN" };
  }
  if (category === "ACCESSORY" && !detail.ready) return { state: "NOT_READY" };
  const rows = classNeeds(detail).filter(row => row.kind === (category === "FILAMENT" ? "filament" : "accessory"));
  const asked = colors(label);
  const row = category === "ACCESSORY" ? rows.find(item => same(item.label, needLabel(label)))
    // Warna paling lengkap yang seluruh katanya ada di nama pengajuan, misalnya "Sky Blue" sebelum "Biru".
    : rows.filter(item => colors(item.label).length > 0 && colors(item.label).every(word => asked.includes(word))).sort((a, b) => colors(b.label).length - colors(a.label).length)[0];
  if (!row) return { state: "UNKNOWN" };
  const variants = detail.stock.filter(item => item.kind === "accessory" && same(item.label, label));
  const grouped = row.kind === "accessory" && row.items > 1;
  return { state: "FOUND", group: grouped ? row.label : null, quantity: row.stock ?? 0, need: (row.workshop ?? 0) + (row.regular ?? 0) || null,
    variant: grouped && variants.length ? sum(variants) : null, unit: row.kind === "filament" ? "g" : "unit" };
}

export function attentionRows(needs: NeedRow[], low: LowReport[]): AttentionRow[] {
  const weight = ({ need }: AttentionRow) => need.short > 0 ? 0 : need.stock === 0 ? 1 : 2;
  return needs.map(need => ({ need, reporter: need.kind === "accessory" ? low.find(l => l.key === need.key)?.actor ?? null : null }))
    .filter(({ need, reporter }) => need.status === "SHORT" || need.status === "UNLISTED" || !!reporter
      || (need.kind === "filament" ? (need.stock ?? 500) < 500 : (need.stock ?? 6) <= 5))
    .sort((a, b) => weight(a) - weight(b));
}
