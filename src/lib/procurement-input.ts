import { isStaff, type Actor } from "./account-types";
import { AccessoryError, amount, branchName, field, identifier, itemLabel, readNeededOn } from "./accessory-input";
import { categoryLabels, isPurpose, purposeLabels, statusGroups, statusLabels, type Category, type Purpose, type PurposeFilter, type StatusFilter } from "./procurement-data";

export type ProcurementCommand =
  | { id: string; action: "submit"; branch: string; label: string; category: Category; purpose: Purpose; quantity: number; unit: string; neededOn: string | null; note: string }
  | { id: string; action: "classify"; requestId: string; purpose: Purpose; note: string }
  | { id: string; action: "approve" | "reject" | "ship" | "receive"; requestId: string; quantity: number | null; note: string; spool?: { brand: string; color: string; grams: number } };

function readPurpose(value: unknown): Purpose {
  if (!isPurpose(value)) throw new AccessoryError(400, "Pilih Workshop, Reguler, atau Nonkelas. Muat ulang halaman jika pilihannya belum tampil.");
  return value;
}

export function parseProcurement(raw: Record<string, unknown>, actor: Actor): ProcurementCommand {
  const id = identifier(raw.id);
  const action = raw.action;
  if (action === "submit") {
    if (typeof raw.category !== "string" || !Object.hasOwn(categoryLabels, raw.category)) throw new AccessoryError(400, "Pilih kategori barang.");
    const category = raw.category as Category;
    const neededOn = readNeededOn(raw.neededOn);
    return { id, action, branch: branchName(raw.branch), label: itemLabel(raw.label), category, purpose: readPurpose(raw.purpose), quantity: amount(raw.quantity, 1),
      unit: category === "ACCESSORY" || category === "PRODUCT" ? "unit" : field(raw.unit, "satuan", 20), neededOn, note: field(raw.note, "alasan kebutuhan", 500, 3) };
  }
  if (action === "classify") {
    if (!isStaff(actor)) throw new AccessoryError(403, "Kelas pengajuan diubah oleh Admin Stok atau Owner.");
    const purpose = readPurpose(raw.purpose);
    return { id, action, requestId: identifier(raw.requestId), purpose, note: purposeLabels[purpose] };
  }
  if (action !== "approve" && action !== "reject" && action !== "ship" && action !== "receive") throw new AccessoryError(400, "Tindakan pengadaan tidak dikenal.");
  if (action !== "receive" && !isStaff(actor)) throw new AccessoryError(403, "Pengajuan diproses oleh Admin Stok atau Owner.");
  let spool: { brand: string; color: string; grams: number } | undefined;
  if (action === "receive" && raw.brand != null) {
    const grams = raw.grams;
    if (typeof grams !== "number" || !Number.isFinite(grams) || grams <= 0 || grams > 100000 || Math.abs(grams * 100 - Math.round(grams * 100)) > 0.000001) throw new AccessoryError(400, "Isi berat per gulungan lebih dari 0 gram.");
    spool = { brand: field(raw.brand, "merek", 100), color: field(raw.color, "warna", 60), grams };
  }
  return { ...(spool && { spool }), id, action, requestId: identifier(raw.requestId), quantity: action === "receive" ? amount(raw.quantity, 1) : null,
    note: field(raw.note ?? "", action === "reject" ? "alasan penolakan" : "catatan", 500, action === "reject" ? 3 : 0) };
}

const batchLimit = 50;
/** Beberapa pengajuan sekaligus: semuanya tersimpan atau tidak sama sekali. */
export function parseProcurementBatch(raw: Record<string, unknown>, actor: Actor): ProcurementCommand[] {
  const { action, items } = raw;
  if (action !== "approve" && action !== "ship" && action !== "classify") throw new AccessoryError(400, "Tindakan ini hanya bisa dilakukan satu per satu.");
  if (!Array.isArray(items) || !items.length || items.length > batchLimit) throw new AccessoryError(400, `Pilih 1 sampai ${batchLimit} pengajuan.`);
  const commands = items.map(item => parseProcurement({ id: item?.id, requestId: item?.requestId, action, purpose: raw.purpose }, actor));
  const unique = (values: string[]) => new Set(values).size === values.length;
  if (!unique(commands.map(command => command.id)) || !unique(items.map(item => String(item.requestId).toLowerCase()))) throw new AccessoryError(400, "Ada pengajuan yang terpilih dua kali. Muat ulang daftar.");
  return commands;
}

export function procurementFilter(query: URLSearchParams) {
  const rawStatus = query.get("status");
  if (rawStatus && !Object.hasOwn(statusGroups, rawStatus) && !Object.hasOwn(statusLabels, rawStatus)) throw new AccessoryError(400, "Filter status tidak valid.");
  const purpose = query.get("purpose");
  if (purpose && purpose !== "UNSET" && !isPurpose(purpose)) throw new AccessoryError(400, "Filter kelas tidak valid.");
  const before = query.get("before");
  if (before && !/^[1-9]\d{0,17}$/.test(before)) throw new AccessoryError(400, "Halaman tidak valid.");
  return { branch: query.get("branch") ? branchName(query.get("branch")) : null, status: (rawStatus || null) as StatusFilter | null, purpose: (purpose || null) as PurposeFilter | null, before: before || null };
}
