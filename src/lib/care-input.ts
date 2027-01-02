import { isStaff, type Actor } from "./account-types";
import { AccessoryError, amount, branchName, field, identifier, readPeriod } from "./accessory-input";
import { jakartaDay } from "./accessory-data";
import { addDays, careTask, careTools, problemKinds, type CareKey, type ToolState } from "./care";

function invalid(message: string): never { throw new AccessoryError(400, message); }
const staffOnly = (actor: Actor) => { if (!isStaff(actor)) throw new AccessoryError(403, "Tindakan ini dikerjakan Owner atau Admin."); };
export const photoLimit = 400_000;

export function carePhoto(value: unknown): string | null {
  if (value == null || value === "") return null;
  const match = typeof value === "string" ? /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value) : null;
  if (!match) invalid("Foto tidak bisa dibaca. Pilih foto lain.");
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length > photoLimit) invalid("Foto terlalu besar. Pilih foto lain.");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) invalid("Foto tidak bisa dibaca. Pilih foto lain.");
  return bytes.toString("hex");
}

export function careCommand(raw: Record<string, unknown>, actor: Actor, today = jakartaDay()) {
  if (raw.action === "interval") {
    staffOnly(actor);
    const task = careTask(String(raw.task));
    if (!task) invalid("Jadwal tidak ditemukan.");
    return { action: "interval" as const, task: task.key, every: amount(raw.every, 1, "jarak jadwal", task.unit === "roll" ? 50 : 730) };
  }
  const branch = branchName(raw.branch);
  if (raw.action === "tool") {
    const item = careTools.find(tool => tool.key === raw.item), state = raw.state as ToolState;
    if (!item || !(item.gear ? ["OK", "OUT"] : ["OK", "LOW", "OUT"]).includes(state)) invalid("Pilih keadaan alat.");
    return { action: "tool" as const, branch, item: item.key, state };
  }
  const id = identifier(raw.id);
  if (raw.action === "done") {
    const task = careTask(String(raw.task));
    if (!task) invalid("Jadwal tidak ditemukan.");
    if (task.staff) staffOnly(actor);
    const day = raw.day === undefined || raw.day === today ? null : String(raw.day);
    if (day) {
      staffOnly(actor);
      readPeriod(day, day);
      if (day > today || day < addDays(today, -730)) invalid("Isi tanggal dalam dua tahun terakhir, tidak boleh di masa depan.");
    }
    return { action: "done" as const, id, branch, printerId: task.place ? "" : identifier(raw.printerId), task: task.key as CareKey, day, note: field(raw.note ?? "", "catatan", 300, 0) };
  }
  if (raw.action === "problem") {
    if (!problemKinds.includes(raw.problem as typeof problemKinds[number])) invalid("Pilih masalahnya.");
    return { action: "problem" as const, id, branch, printerId: identifier(raw.printerId), problem: raw.problem as string,
      note: field(raw.note ?? "", "penjelasan", 300, raw.problem === "Lainnya" ? 3 : 0), photo: carePhoto(raw.photo) };
  }
  if (raw.action === "resolve") {
    staffOnly(actor);
    return { action: "resolve" as const, id, branch, printerId: identifier(raw.printerId), note: field(raw.note, "perbaikan yang dilakukan", 300, 3) };
  }
  return invalid("Tindakan tidak tersedia.");
}
export type CareCommand = ReturnType<typeof careCommand>;
