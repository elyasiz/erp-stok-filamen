export type ClassType = "WORKSHOP" | "REGULAR";
export const classTypeLabels: Record<ClassType, string> = { WORKSHOP: "Workshop", REGULAR: "Reguler" };

export function isClassType(value: unknown): value is ClassType {
  return value === "WORKSHOP" || value === "REGULAR";
}

/** Sesi sebelum pilihan Workshop/Reguler tersedia tidak punya jenis kelas dan tetap tampil sebagai "Kelas". */
export function classLabel(classType: string | null | undefined) {
  return isClassType(classType) ? `Kelas ${classTypeLabels[classType]}` : "Kelas";
}
