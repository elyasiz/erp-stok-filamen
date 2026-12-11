export function centerLabel(branch: string) {
  return branch === "BSD 2" ? "BSD West Village (BSD 2)" : branch;
}
export type Snapshot = {
  day: string; deliveryDay: string;
  accessories: { label: string; physical: number; delivery: number }[];
  spools: { brand: string; color: string; grams: number; deleted?: boolean }[];
};
export const stockCategories = {filament:"Stok Filamen", accessory:"Stok Perlengkapan Workshop", product:"Stok Produk TIDIGO"} as const;
export type CenterStock = { kind: keyof typeof stockCategories; key: string; label: string; code: string; color: string; quantity: number; status: string };
export type CenterCount = { id: string; label: string; unit: string; book: number; physical: number; note: string; actor: string; at: string; state: string; reviewer: string | null };
export type CenterEvent = { at: string; label: string; reason: string; delta: number | null; balance: number | null; unit: string; actor: string; note: string };
export type Directory = { branches: { name: string; displayName?: string | null; grams: number; units: number; productUnits: number; productItems: number; shipping: number; ready: boolean; unlinked: number }[]; coaches: { id: string; name: string; branch: string | null }[] };
export type CenterDetail = { stock: CenterStock[]; counts: CenterCount[]; history: CenterEvent[]; shipping: number; ready: boolean; snapshot: Snapshot | null; linkedRows: number[] };
