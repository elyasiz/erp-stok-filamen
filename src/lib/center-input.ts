import { AccessoryError, amount, branchName, field, identifier, itemLabel, readPeriod } from "./accessory-input";
import { isStaff, type Actor } from "./account-types";
import { jakartaDay, outgoing, type Reason } from "./accessory-data";
import { needLabel, recapWeek, type Snapshot } from "./center-data";
function invalid(message: string): never { throw new AccessoryError(400, message); }
function rows(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some(r => !r || typeof r !== "object")) invalid("Periksa baris data opname (1–100 baris per kategori).");
  return value as Record<string, unknown>[];
}
function weight(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100000 || Math.abs(value*100-Math.round(value*100)) > 0.000001) invalid("Berat harus 0–100.000 gram, maksimal dua angka desimal.");
  return value;
}
function spoolRows(value: unknown): Snapshot["spools"] {
  return rows(value).map(row => ({
    brand: field(row.brand, "merek", 100),
    color: field(row.color, "warna", 60),
    grams: weight(row.grams),
  }));
}
function snapshot(raw: Record<string, unknown>): Snapshot {
  const { from: deliveryDay, to: day } = readPeriod(String(raw.deliveryDay), String(raw.day));
  const accessories = rows(raw.accessories).map(r => ({label:itemLabel(r.label), physical:amount(r.physical,0), delivery:amount(r.delivery,0)}));
  if (new Set(accessories.map(r=>r.label.toLowerCase())).size !== accessories.length) invalid("Periksa nama perlengkapan yang berulang.");
  const spools = spoolRows(raw.spools);
  return {day,deliveryDay,accessories,spools};
}
export function centerCommand(raw: Record<string, unknown>, actor: Actor) {
  const base = {id:identifier(raw.id),branch:branchName(raw.branch)};
  if (raw.action === "product") {
    const reason = raw.reason;
    if (reason !== "PRODUCT_OPEN" && reason !== "PRODUCT_IN" && reason !== "PRODUCT_OUT") invalid("Pilih transaksi produk.");
    if (reason !== "PRODUCT_OUT" && !isStaff(actor)) throw new AccessoryError(403,"Penerimaan dan saldo awal produk memerlukan Admin Stok.");
    return {...base, action:"product" as const, reason, label:itemLabel(raw.label),
      quantity:amount(raw.quantity,reason === "PRODUCT_OPEN" ? 0 : 1), note:field(raw.note,"keterangan",300,3)};
  }
  if (raw.action === "use") {
    if (!outgoing.includes(raw.reason as Reason)) invalid("Pilih jenis pemakaian.");
    return {...base,action:"use" as const,label:itemLabel(raw.label),reason:raw.reason as Reason,quantity:amount(raw.quantity,1),note:field(raw.note,"kegiatan",300,3)};
  }
  if (raw.action === "recap") {
    const due = recapWeek();
    if (raw.week !== due.start) invalid("Minggu rekap sudah berganti. Muat ulang halaman.");
    const items = rows(raw.items).map(r => {
      const item = { key:itemLabel(r.key).toLowerCase(), book:amount(r.book,0,"stok ERP",2_147_483_647), physical:amount(r.physical,0,"sisa barang"),
        workshop:amount(r.workshop,0,"pemakaian Workshop",2_147_483_647), regular:amount(r.regular,0,"pemakaian Reguler",2_147_483_647) };
      if (item.workshop + item.regular !== Math.max(0, item.book - item.physical)) invalid("Pembagian Workshop dan Reguler harus sama dengan jumlah terpakai.");
      return item;
    });
    if (new Set(items.map(i => i.key)).size !== items.length) invalid("Ada barang yang tercatat dua kali. Muat ulang halaman.");
    return {...base,action:"recap" as const,week:due.start,note:"Rekap mingguan " + due.label,items};
  }
  if (raw.action === "spool") {
    if (raw.purpose !== "WORKSHOP" && raw.purpose !== "REGULAR" && raw.purpose !== "NON_CLASS") invalid("Pilih Workshop, Reguler, atau Nonkelas.");
    const grams = weight(raw.grams), book = weight(raw.book);
    const scanned = typeof raw.code === "string" && /^[0-9A-F]{4}$/.test(raw.code) ? raw.code : "";
    if (!scanned && !isStaff(actor)) invalid("Scan label gulungan dahulu sebelum mencatat pemakaian. Kalau tombol scan belum ada, muat ulang halaman.");
    if (grams <= 0 || grams > book) invalid("Gram yang dipakai harus lebih dari 0 dan tidak melebihi sisa gulungan.");
    return {...base,action:"spool" as const,row:amount(raw.row,1,"baris gulungan"),brand:field(raw.brand,"merek",100),color:field(raw.color,"warna",60),
      book,grams,purpose:raw.purpose as "WORKSHOP"|"REGULAR"|"NON_CLASS",note:field(raw.note,"nama kelas atau kegiatan",300,3),
      ...(scanned ? {code:scanned} : {}), ...(raw.printerId ? {printerId:identifier(raw.printerId)} : {})};
  }
  if (raw.action === "low") return {...base,action:"low" as const,key:itemLabel(raw.key).toLowerCase(),active:raw.active!==false};
  if (raw.action === "count") {
    if(raw.kind !== "accessory" && raw.kind !== "filament" && raw.kind !== "product") invalid("Pilih kategori stok.");
    const kind = raw.kind;
    const quantity = kind === "filament" ? weight : (v:unknown)=>amount(v,0);
    return {...base,action:"count" as const,kind,key:kind==="filament"?identifier(raw.key):itemLabel(raw.key).toLowerCase(),book:quantity(raw.book),physical:quantity(raw.physical),note:field(raw.note,"catatan hitung fisik",300,3)};
  }
  if(!isStaff(actor)) throw new AccessoryError(403,"Hubungi Admin Stok untuk tindakan ini.");
  switch(raw.action) {
    case "manageItem": {
      if (raw.mode !== "add" && raw.mode !== "edit" && raw.mode !== "remove") invalid("Pilih tindakan barang.");
      if (!["manual","filament","accessory","product"].includes(String(raw.kind))) invalid("Kategori barang tidak valid.");
      const kind = raw.kind as "manual"|"filament"|"accessory"|"product";
      if (kind==="filament" && raw.mode==="add") invalid("Gunakan pendaftaran barcode.");
      const filament = kind==="manual" || kind==="filament";
      const quantity = (n:unknown)=>filament ? weight(n) : amount(n,0);
      const previous = raw.mode==="add" ? null : {
        key: kind==="manual" ? String(amount(raw.key,1)) : kind==="filament" ? identifier(raw.key) : itemLabel(raw.key),
        label:field(raw.oldLabel,"nama sebelumnya",120), color:filament ? field(raw.oldColor,"warna sebelumnya",60) : "",
        quantity:quantity(raw.oldQuantity),
      };
      return {...base,action:"manageItem" as const,kind,mode:raw.mode,previous,
        label:raw.mode==="remove" ? "" : field(raw.label,"nama barang",filament ? 100 : 90),
        color:filament && raw.mode!=="remove" ? field(raw.color,"warna",60) : "",
        quantity:raw.mode==="remove" ? 0 : quantity(raw.quantity), day:jakartaDay()};
    }
    case "need": {
      if (raw.kind !== "accessory" && raw.kind !== "filament") invalid("Pilih perlengkapan atau filamen.");
      const label = raw.kind === "filament" ? field(raw.label,"warna",60).replace(/\s+/g," ") : needLabel(itemLabel(raw.label));
      const workshop = raw.workshop == null ? null : amount(raw.workshop,0,"kebutuhan Workshop");
      const regular = raw.regular == null ? null : amount(raw.regular,0,"kebutuhan Reguler");
      if (raw.remove !== true && workshop === null && regular === null) invalid("Pilih Workshop, Reguler, atau keduanya.");
      return {...base,action:"need" as const,kind:raw.kind as "accessory"|"filament",label,workshop,regular,remove:raw.remove===true};
    }
    case "create": return {...base,action:"create" as const};
    case "rename": return {...base, action:"rename" as const, label:field(raw.label,"nama center",60)};
    case "archive": {
      const destination = raw.destination ? branchName(raw.destination) : null;
      if (destination === base.branch) invalid("Pilih center tujuan lain.");
      return {...base, action:"archive" as const, destination, ...(raw.moveOpen===true ? {moveOpen:true} : {})};
    }
    case "snapshot": return {...base,action:"snapshot" as const,data:snapshot(raw)};
    case "filamentOpening": {
      const day = String(raw.day);
      readPeriod(day, day);
      if (day > jakartaDay()) invalid("Tanggal opname tidak boleh di masa depan.");
      return {...base, action: "filamentOpening" as const, data: {
        day, deliveryDay: "", spools: spoolRows(raw.spools), accessories: [],
      }};
    }
    case "opening": return {...base,action:"opening" as const,items:rows(raw.items).map(r=>({label:itemLabel(r.label),quantity:amount(r.quantity,0)}))};
    case "link": return {...base,action:"link" as const,code:field(raw.code,"barcode",40).toUpperCase(),row:raw.row==null?null:amount(raw.row,1,"baris",100)};
    case "review":
      if(typeof raw.approve!=="boolean") invalid("Pilih keputusan opname.");
      return {...base,action:"review" as const,countId:identifier(raw.countId),approve:raw.approve};
    default: return invalid("Perintah center tidak tersedia.");
  }
}
