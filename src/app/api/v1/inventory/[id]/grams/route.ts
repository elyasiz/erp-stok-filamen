import { accessErrorResponse, requireUser } from "@/lib/auth";
import { correctStockGrams, parseStockGramCorrection } from "@/lib/inventory-db";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: RouteContext<"/api/v1/inventory/[id]/grams">) {
  try {
    const actor = await requireUser(request, ["OWNER"]);
    const { id } = await context.params;
    const input = parseStockGramCorrection(await request.json());
    return Response.json({ item: await correctStockGrams(id, input, actor) });
  } catch (error) {
    const denied = accessErrorResponse(error); if (denied) return denied;
    const message = error instanceof Error ? error.message : "Koreksi gram belum dapat disimpan.";
    const errors: Record<string, [number, string]> = {
      DATABASE_NOT_CONFIGURED: [503, "Database belum terhubung."],
      STOCK_NOT_FOUND: [404, "Filamen tidak ditemukan."],
      STOCK_IN_USE: [409, "Filamen sedang digunakan. Selesaikan sesi terlebih dahulu sebelum mengoreksi sisa stok."],
      STOCK_NEEDS_WEIGHING: [409, "Filamen menunggu penimbangan. Masukkan hasil timbang melalui menu Verifikasi gram."],
      STOCK_CORRECTION_CONFLICT: [409, "Data stok berubah atau terhubung ke penggunaan yang belum selesai. Muat ulang stok lalu periksa kembali."],
    };
    const known = errors[message];
    if (known) return Response.json({ message: known[1] }, { status: known[0] });
    if (error instanceof SyntaxError || /^(Data koreksi|Gram harus|Isi alasan|Tidak ada perubahan|Identitas filamen)/.test(message)) return Response.json({ message: error instanceof SyntaxError ? "Data koreksi gram tidak valid." : message }, { status: 400 });
    return Response.json({ message: "Koreksi gram belum dapat disimpan. Coba lagi." }, { status: 500 });
  }
}
