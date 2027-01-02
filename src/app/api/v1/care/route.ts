import { requireUser, accessErrorResponse } from "@/lib/auth";
import { authInput } from "@/lib/auth-route";
import { AccessoryError } from "@/lib/accessory-input";
import { careCommand, photoLimit } from "@/lib/care-input";
import { readCare, saveCare } from "@/lib/care-db";

export const dynamic = "force-dynamic";
function failure(error: unknown) {
  const auth = accessErrorResponse(error);
  if (auth) return auth;
  if (error instanceof AccessoryError) return Response.json({ message: error.message }, { status: error.status });
  console.error("Printer care", { code: (error as { code?: string })?.code });
  return Response.json({ message: "Perawatan printer belum dapat diakses. Coba lagi." }, { status: 503 });
}
export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    return Response.json(await readCare(actor, new URL(request.url).searchParams.get("branch")), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const actor = await requireUser(request);
    // Laporan masalah boleh membawa satu foto JPEG yang sudah dikecilkan di HP.
    await saveCare(careCommand(await authInput(request, Math.ceil(photoLimit * 4 / 3) + 4096), actor), actor);
    return Response.json({ saved: true }, { status: 201 });
  } catch (error) { return failure(error); }
}
