import { isStaff, type Actor } from "./account-types";
import { AccessoryError, amount, branchName, field, identifier, itemLabel, readNeededOn } from "./accessory-input";
import { categoryLabels, statusLabels, type Category, type ProcurementStatus } from "./procurement-data";

export type ProcurementCommand =
  | { id: string; action: "submit"; branch: string; label: string; category: Category; quantity: number; unit: string; neededOn: string | null; note: string }
  | { id: string; action: "approve" | "reject" | "ship" | "receive"; requestId: string; quantity: number | null; note: string; spool?: { brand: string; color: string; grams: number } };

export function parseProcurement(raw: Record<string, unknown>, actor: Actor): ProcurementCommand {
  const id = identifier(raw.id);
  const action = raw.action;
  if (action === "submit") {
    if (typeof raw.category !== "string" || !Object.hasOwn(categoryLabels, raw.category)) throw new AccessoryError(400, "Pilih kategori barang.");
    const category = raw.category as Category;
    const neededOn = readNeededOn(raw.neededOn);
    return { id, action, branch: branchName(raw.branch), label: itemLabel(raw.label), category, quantity: amount(raw.quantity, 1),
      unit: category === "ACCESSORY" || category === "PRODUCT" ? "unit" : field(raw.unit, "satuan", 20), neededOn, note: field(raw.note, "alasan kebutuhan", 500, 3) };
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

export function procurementFilter(query: URLSearchParams) {
  const rawStatus = query.get("status");
  if (rawStatus && rawStatus !== "IN_TRANSIT" && !Object.hasOwn(statusLabels, rawStatus)) throw new AccessoryError(400, "Filter status tidak valid.");
  const before = query.get("before");
  if (before && !/^[1-9]\d{0,17}$/.test(before)) throw new AccessoryError(400, "Halaman tidak valid.");
  return { branch: query.get("branch") ? branchName(query.get("branch")) : null, status: (rawStatus || null) as ProcurementStatus | null, before: before || null };
}
