import { jakartaDay } from "./accessory-data";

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
export type ProcurementAction = keyof typeof actionLabels;
export type ProcurementEvent = { action: ProcurementAction; actor: string; at: string; quantity: number | null; note: string };
export type ProcurementRow = {
  id: string; number: string; branch: string; centerColor: number; item: string; category: Category; purpose: Purpose | null; unit: string; quantity: number; received: number;
  status: ProcurementStatus; canConfirm: boolean; needsOpening: boolean; actor: string; at: string; neededOn: string | null; note: string; history: ProcurementEvent[];
};
export type ProcurementPage = { counts: Record<PurposeFilter, number>; centers: string[]; rows: ProcurementRow[]; next: string | null };

export function isPurpose(value: unknown): value is Purpose {
  return typeof value === "string" && Object.hasOwn(purposeLabels, value);
}

export function canReceive(status: ProcurementStatus) {
  return status === "SENT" || status === "PARTIAL" || status === "DIRECT";
}
