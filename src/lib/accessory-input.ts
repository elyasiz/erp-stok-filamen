import { isStaff, type Actor } from "./account-types";
import { movementLabels, outgoing, type BranchReport, type Reason, type StockLine } from "./accessory-data";

export class AccessoryError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type Base = { id: string; branch: string };
type Movement = { kind: "move"; label: string; reason: Exclude<Reason, "OPEN">; quantity: number; note: string; expected: number | null; requestId: string | null };
export type AccessoryCommand = Base & (
  | { kind: "setup"; items: StockLine[]; report: BranchReport }
  | { kind: "report"; previousReport: string; report: BranchReport }
  | { kind: "need"; label: string; quantity: number; note: string; neededOn?: string }
  | Movement
);

function invalid(message: string): never { throw new AccessoryError(400, message); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Format data tidak sesuai.");
  return value as Record<string, unknown>;
}
export function field(value: unknown, label: string, max: number, min = 1) {
  if (typeof value !== "string") invalid(`Periksa ${label}.`);
  const clean = value.trim();
  if (clean.length < min || clean.length > max) invalid(`Periksa ${label} (maksimal ${max} karakter).`);
  return clean;
}
export function itemLabel(value: unknown) { return field(value, "nama dan varian barang", 90).replace(/\s+/g, " "); }
export function branchName(value: unknown) { return field(value, "nama cabang", 60).replace(/\s+/g, " ").toUpperCase(); }
export function amount(value: unknown, min: number, label = "jumlah", max = 1_000_000) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) invalid(`Periksa ${label}. Isi bilangan bulat ${min} sampai ${max}.`);
  return value;
}
export function identifier(value: unknown) {
  if (typeof value !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)) invalid("Identitas transaksi tidak valid. Muat ulang halaman.");
  return value.toLowerCase();
}
function reportInput(raw: unknown): BranchReport {
  const form = record(raw);
  return {
    longCount: form.longCount === null ? null : amount(form.longCount, 0, "murid workshop 8 sesi"),
    shortCount: form.shortCount === null ? null : amount(form.shortCount, 0, "murid workshop 1–2 sesi"),
    note: field(form.note, "catatan cabang", 1200, 0),
  };
}
function staffOnly(actor: Actor) {
  if (!isStaff(actor)) throw new AccessoryError(403, "Tindakan ini memerlukan akun Admin Stok atau Owner.");
}

export function parseAccessoryCommand(value: unknown, actor: Actor): AccessoryCommand {
  const raw = record(value);
  const base = { id: identifier(raw.id), branch: branchName(raw.branch) };
  if (raw.kind === "setup") {
    staffOnly(actor);
    if (!Array.isArray(raw.items) || !raw.items.length || raw.items.length > 40) invalid("Isi 1 sampai 40 baris saldo awal.");
    const items = raw.items.map(entry => {
      const row = record(entry);
      return { label: itemLabel(row.label), quantity: amount(row.quantity, 0) };
    });
    if (new Set(items.map(row => row.label.toLowerCase())).size !== items.length) invalid("Gabungkan nama dan varian yang sama di satu baris.");
    return { ...base, kind: "setup", items, report: reportInput(raw.report) };
  }
  if (raw.kind === "report") {
    staffOnly(actor);
    return { ...base, kind: "report", previousReport: identifier(raw.previousReport), report: reportInput(raw.report) };
  }
  const label = itemLabel(raw.label);
  const note = field(raw.note, "keterangan kegiatan atau referensi", 500, 3);
  if (raw.kind === "need") return { ...base, kind: "need", label, note, quantity: amount(raw.quantity, 1), neededOn: readNeededOn(raw.neededOn) ?? undefined };
  if (raw.kind !== "move" || typeof raw.reason !== "string" || raw.reason === "OPEN" || !Object.hasOwn(movementLabels, raw.reason)) invalid("Pilih jenis transaksi yang tersedia.");
  const reason = raw.reason as Movement["reason"];
  if (!outgoing.includes(reason)) staffOnly(actor);
  if (raw.requestId != null && reason !== "IN") invalid("Penerimaan kebutuhan harus dicatat sebagai barang masuk.");
  return { ...base, kind: "move", label, reason, note, quantity: amount(raw.quantity, reason === "COUNT" ? 0 : 1),
    expected: reason === "COUNT" ? amount(raw.expected, 0, "saldo sebelum opname", 2_147_483_647) : null,
    requestId: raw.requestId == null ? null : identifier(raw.requestId) };
}

function calendarDay(text: string, message: string) {
  const time = Date.parse(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith("0000") || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== text) invalid(message);
  return time;
}

export function readNeededOn(value: unknown) {
  // Keep old undated commands recognizable on retry. New inserts enforce the lead time.
  if (value == null || value === "") return null;
  if (typeof value !== "string") invalid("Tanggal kebutuhan tidak valid.");
  const date = value.trim();
  calendarDay(date, "Tanggal kebutuhan tidak valid.");
  return date;
}

export function readPeriod(from: string, to: string) {
  const span = calendarDay(to, "Tanggal laporan tidak valid.") - calendarDay(from, "Tanggal laporan tidak valid.");
  if (span < 0 || span > 365 * 86400000) invalid("Pilih rentang tanggal yang berurutan, maksimal satu tahun.");
  return { from, to };
}
