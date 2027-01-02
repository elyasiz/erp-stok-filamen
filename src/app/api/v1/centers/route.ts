import { requireUser, accessErrorResponse } from "@/lib/auth";
import { authInput } from "@/lib/auth-route";
import { AccessoryError, branchName } from "@/lib/accessory-input";
import { coachAccess, saveCoachAccess } from "@/lib/center-access";
import { centerCommand } from "@/lib/center-input";
import { centerDirectory, centerDetail, saveCenter } from "@/lib/center-db";
export const dynamic="force-dynamic";
const conflicts:Record<string,string> = {
  CENTER_WEEK_DONE:"Rekap minggu ini sudah diisi untuk center ini. Muat ulang halaman.",
  CENTER_RECAP_STALE:"Stok berubah sejak formulir dibuka. Muat ulang, lalu periksa kembali sisanya.",
  CARE_PRINTER:"Printer tidak ditemukan di center ini. Muat ulang halaman.",
  PRINTER_BLOCKED:"Printer ini sedang bermasalah dan belum boleh dipakai. Pilih printer lain atau tunggu Admin.",
  CENTER_SCAN:"Kode label tidak cocok dengan gulungan ini. Scan ulang label gulungannya.",
  CENTER_SPOOL_SHORT:"Gram yang dipakai melebihi sisa gulungan.",
  ACCESSORY_OPENING_REQUIRED:"Admin perlu mengisi saldo awal perlengkapan center ini dahulu.",
  CENTER_PRINTING:"Masih ada antrean atau proyek murid yang belum dituntaskan di Printing Hub.",
  CENTER_ITEM_PENDING:"Selesaikan pengadaan atau pemeriksaan stok barang ini sebelum mengganti nama atau menghapusnya.",
  CENTER_ITEM_EXISTS:"Nama barang sudah terdaftar di center ini.",
  CENTER_IN_USE:"Center masih memiliki stok, opname, atau penugasan coach.",
  CENTER_PENDING:"Masih ada pengadaan terbuka. Pilih tujuan untuk kiriman berjalan atau selesaikan pengajuan lain.",
  CENTER_TARGET:"Center tidak tersedia. Muat ulang halaman.",
  CENTER_NAME:"Nama center sudah digunakan.",
  CENTER_SNAPSHOT_EXISTS:"Opname awal sudah tercatat. Untuk melengkapi data, tanggal dan seluruh baris filamen harus sesuai dengan opname manual.",
  PRODUCT_SHORT:"Jumlah produk keluar melebihi saldo center.",
  PRODUCT_UNKNOWN:"Produk belum terdaftar di center ini.",
  PRODUCT_ALREADY_OPEN:"Produk sudah terdaftar. Gunakan Produk masuk untuk menambah stok.",
  ACCESSORY_SHORT_STOCK:"Stok tidak cukup untuk jumlah yang dimasukkan.", ACCESSORY_UNKNOWN_ITEM:"Perlengkapan belum terdaftar.",
  CENTER_REVIEWED:"Hasil opname sudah diperiksa. Muat ulang daftar.",
  CENTER_STALE:"Saldo berubah atau spool sedang dipakai. Muat ulang sebelum menghitung kembali.",
  ACCESSORY_STALE_COUNT:"Saldo telah berubah. Tolak hitungan lama dan lakukan opname baru.",
  CENTER_COACH:"Pilih akun coach aktif.",CENTER_SOURCE:"Baris filamen tidak ada dalam opname.",
  CENTER_BARCODE:"Barcode belum ditemukan di Stok filamen. Daftarkan spool atau periksa kodenya.",
  CENTER_OPENING:"Periksa kembali daftar barang dari opname sebelum mengesahkan saldo.",
};
function errorResponse(e:unknown) {
  const auth=accessErrorResponse(e);
  if(auth) return auth;
  if(e instanceof AccessoryError) return Response.json({message:e.message},{status:e.status});
  const code=(e as Error)?.message;
  if(code==="CENTER_ACCESS") return Response.json({message:"Center ini belum ditugaskan ke akun Anda."},{status:403});
  if(Object.hasOwn(conflicts,code)) return Response.json({message:conflicts[code]},{status:409});
  console.error("Center stock request failed",{code:(e as {code?:string})?.code});
  return Response.json({message:"Stok center belum dapat dimuat. Coba lagi."},{status:503});
}
export async function GET(req:Request) {
  try {
    const actor=await requireUser(req), branch=new URL(req.url).searchParams.get("branch");
    return Response.json(branch?await centerDetail(branchName(branch),actor):await centerDirectory(actor),{headers:{"Cache-Control":"private, no-store"}});
  } catch(e){return errorResponse(e);}
}
export async function PUT(req:Request) {
  try {
    const actor=await requireUser(req,["OWNER","ADMIN"]);
    await saveCoachAccess(coachAccess(await authInput(req)),actor);
    return Response.json({saved:true});
  } catch(e){return errorResponse(e);}
}
export async function POST(req:Request) {
  try {
    const actor=await requireUser(req);
    await saveCenter(centerCommand(await authInput(req),actor),actor);
    return Response.json({saved:true},{status:201});
  } catch(e){return errorResponse(e);}
}
