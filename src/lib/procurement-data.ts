import { jakartaDay } from "./accessory-data";

export const procurementLeadDays = 14;
export const procurementDateMessage = `Pilih tanggal kebutuhan minimal ${procurementLeadDays} hari kalender setelah tanggal pengajuan (H-${procurementLeadDays}, WIB).`;

export function earliestProcurementDate(now = new Date()) {
  const day = new Date(`${jakartaDay(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + procurementLeadDays);
  return day.toISOString().slice(0, 10);
}

export const categoryLabels = {
  ACCESSORY: "Aksesori workshop",
  FILAMENT: "Filamen",
  PRODUCT: "Produk TIDIGO",
  GENERAL: "Barang umum",
} as const;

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
} as const;

export type Category = keyof typeof categoryLabels;
export type ProcurementStatus = keyof typeof statusLabels;
export type ProcurementAction = keyof typeof actionLabels;
export type ProcurementEvent = { action: ProcurementAction; actor: string; at: string; quantity: number | null; note: string };
export type ProcurementRow = {
  id: string; number: string; branch: string; centerColor: number; item: string; category: Category; unit: string; quantity: number; received: number;
  status: ProcurementStatus; canConfirm: boolean; needsOpening: boolean; actor: string; at: string; neededOn: string | null; note: string; history: ProcurementEvent[];
};
export type ProcurementPage = { centers: string[]; rows: ProcurementRow[]; next: string | null };

export function canReceive(status: ProcurementStatus) {
  return status === "SENT" || status === "PARTIAL" || status === "DIRECT";
}
