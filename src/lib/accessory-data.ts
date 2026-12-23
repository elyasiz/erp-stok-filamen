import type { ProcurementStatus } from "./procurement-data";

export const movementLabels = {
  OPEN: "Saldo awal", IN: "Barang masuk", CLASS8: "Workshop 8 sesi",
  CLASS12: "Workshop 1–2 sesi", WORKSHOP: "Kelas Workshop", REGULAR: "Kelas Reguler", SALE: "Penjualan tambahan", DEMO: "Sampel / demo",
  DAMAGE: "Rusak", LOSS: "Hilang", OTHER: "Pengeluaran lain", COUNT: "Koreksi stok opname",
} as const;
export type Reason = keyof typeof movementLabels;
export const outgoing: Reason[] = ["CLASS8", "CLASS12", "WORKSHOP", "REGULAR", "SALE", "DEMO", "DAMAGE", "LOSS", "OTHER"];
export const usageGroups: { label: string; reasons: Reason[] }[] = [
  { label: "Workshop", reasons: ["CLASS8", "CLASS12"] },
  { label: "Reguler", reasons: ["REGULAR"] },
  { label: "Lainnya", reasons: ["SALE", "DEMO", "DAMAGE", "LOSS", "OTHER"] },
];
export const initialCatalog = ["Ring besi · Pink", "Switch", "NFC", "Ring dari 3D Print", "Keychain +Rp5.000", "Tali Montessori"];

export type BranchReport = { longCount: number | null; shortCount: number | null; note: string };
export type StockLine = { label: string; quantity: number };
export type LedgerLine = { id: string; at: string; label: string; reason: Reason; delta: number; after: number; actor: string; note: string };
export type SupplyRequest = StockLine & { id: string; at: string; received: number; actor: string; note: string; status: ProcurementStatus };
export type AccessoryState = {
  branch: string; branches: string[]; ready: boolean; stock: StockLine[]; ledger: LedgerLine[]; needs: SupplyRequest[];
  report: (BranchReport & { at: string; actor: string; id: string }) | null;
};

export function jakartaDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function summarizeUsage(ledger: LedgerLine[]) {
  const totals = new Map<string, { label: string; reason: Reason; units: number }>();
  for (const entry of ledger) {
    if (!outgoing.includes(entry.reason)) continue;
    const key = JSON.stringify([entry.label, entry.reason]);
    const row = totals.get(key) ?? { label: entry.label, reason: entry.reason, units: 0 };
    row.units -= entry.delta;
    totals.set(key, row);
  }
  return [...totals.values()].sort((a, b) => a.label.localeCompare(b.label, "id") || b.units - a.units);
}

export function branchSummary(branch: string, state: AccessoryState, from: string, to: string) {
  const report = state.report;
  const stats = summarizeUsage(state.ledger);
  const open = state.needs.filter(row => row.received < row.quantity && row.status !== "REJECTED");
  return [
    `TIDIGO • ${branch}`, `Saldo saat laporan disalin (${jakartaDay()} WIB)`,
    ...state.stock.map(row => `• ${row.label} — ${row.quantity} unit`), "",
    `Barang keluar (${from} s.d. ${to}, WIB)`,
    ...(stats.length ? stats.map(row => `• ${row.label} — ${row.units} unit untuk ${movementLabels[row.reason]}`) : ["Belum ada pengeluaran tercatat pada periode ini."]),
    ...(report ? ["", `Workshop dan kendala (pembaruan ${jakartaDay(new Date(report.at))})`,
      `• Workshop 8 sesi — ${report.longCount ?? "belum diisi"} murid`,
      `• Workshop 1–2 sesi — ${report.shortCount ?? "belum diisi"} murid`,
      ...(report.note ? [report.note] : [])] : []),
    ...(open.length ? ["", "Kebutuhan yang belum diterima", ...open.map(row => `• ${row.label} — ${row.quantity - row.received} unit (${row.note})`)] : []),
  ].join("\n");
}
