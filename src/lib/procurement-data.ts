import { jakartaDay } from "./accessory-data";
import type { RequestStock } from "./center-data";

export const procurementLeadDays = 14;
export const procurementDateMessage = `Pilih tanggal kebutuhan minimal ${procurementLeadDays} hari kalender setelah tanggal pengajuan (H-${procurementLeadDays}, WIB).`;

export function earliestProcurementDate(now = new Date()) {
  const day = new Date(`${jakartaDay(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + procurementLeadDays);
  return day.toISOString().slice(0, 10);
}

export const categoryLabels = {
  ACCESSORY: "Perlengkapan",
  FILAMENT: "Filamen",
  PRODUCT: "Produk TIDIGO",
  GENERAL: "Barang umum",
} as const;

/** Untuk kelas apa barang diminta. Hanya mencatat alasan pembelian; stok center tetap satu rak. */
export const purposeLabels = {
  WORKSHOP: "Workshop",
  REGULAR: "Reguler",
  NON_CLASS: "Nonkelas",
} as const;
export const unsetPurpose = "Belum ditentukan";

export const statusLabels = {
  SUBMITTED: "Diajukan",
  APPROVED: "Disetujui",
  SENT: "Dikirim",
  DIRECT: "Menunggu kiriman",
  PARTIAL: "Diterima sebagian",
  RECEIVED: "Diterima lengkap",
  REJECTED: "Ditolak",
} as const;

/** Antrean kerja Owner/Admin. IN_TRANSIT dipakai Stok Center; WAITING juga memuat kiriman lama tanpa pengajuan. */
export const statusGroups = {
  IN_TRANSIT: ["SENT", "PARTIAL"],
  WAITING: ["SENT", "PARTIAL", "DIRECT"],
  HISTORY: ["RECEIVED", "REJECTED"],
} as const;
export const queueLabels = {
  SUBMITTED: "Perlu disetujui",
  APPROVED: "Perlu dikirim",
  WAITING: "Dalam perjalanan",
  HISTORY: "Riwayat",
} as const;

export const actionLabels = {
  submit: "Pengajuan dibuat",
  approve: "Disetujui",
  reject: "Ditolak",
  ship: "Dikirim ke center",
  receive: "Penerimaan dicatat",
  classify: "Kelas ditentukan",
} as const;

export type Category = keyof typeof categoryLabels;
export type Purpose = keyof typeof purposeLabels;
/** UNSET = pengajuan yang dibuat sebelum pilihan kelas tersedia. */
export type PurposeFilter = Purpose | "UNSET";
export type ProcurementStatus = keyof typeof statusLabels;
export type Queue = keyof typeof queueLabels;
export type StatusFilter = ProcurementStatus | keyof typeof statusGroups;
export type ProcurementAction = keyof typeof actionLabels;
export type ProcurementEvent = { action: ProcurementAction; actor: string; at: string; quantity: number | null; note: string };
export type ProcurementRow = {
  id: string; number: string; branch: string; centerColor: number; item: string; category: Category; purpose: Purpose | null; unit: string; quantity: number; received: number;
  status: ProcurementStatus; canConfirm: boolean; needsOpening: boolean; actor: string; at: string; neededOn: string | null; note: string; history: ProcurementEvent[];
  /** Hanya untuk Owner/Admin, pada pengajuan yang belum dikirim. */
  stock: RequestStock | null;
};
export type ShoppingRow = { item: string; unit: string; quantity: number; centers: { branch: string; quantity: number }[] };
export type ProcurementPage = { queues: Record<Queue, number> | null; shopping: ShoppingRow[]; counts: Record<PurposeFilter, number>; centers: string[]; rows: ProcurementRow[]; next: string | null };

export function isPurpose(value: unknown): value is Purpose {
  return typeof value === "string" && Object.hasOwn(purposeLabels, value);
}

/** Daftar belanja yang ditempel ke WhatsApp; satu baris per barang, dijumlahkan dari semua center. */
export function shoppingText(rows: ShoppingRow[], now = new Date()) {
  const number = new Intl.NumberFormat("id-ID"), day = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" }).format(now);
  return [`Daftar belanja TIDIGO, ${day}`, "", ...rows.map((row, i) => `${i + 1}. ${row.item}: ${number.format(row.quantity)} ${row.unit}`
    + ` (${row.centers.map(center => row.centers.length > 1 ? `${center.branch} ${number.format(center.quantity)}` : center.branch).join(", ")})`)].join("\n");
}

export function canReceive(status: ProcurementStatus) {
  return status === "SENT" || status === "PARTIAL" || status === "DIRECT";
}
