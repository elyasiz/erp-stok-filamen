import { requireUser, accessErrorResponse } from "@/lib/auth";
import { AccessoryError } from "@/lib/accessory-input";
import { readCarePhoto } from "@/lib/care-db";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    const photo = await readCarePhoto(actor, new URL(request.url).searchParams.get("id"));
    return new Response(new Uint8Array(photo), { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" } });
  } catch (error) {
    const auth = accessErrorResponse(error);
    if (auth) return auth;
    if (error instanceof AccessoryError) return Response.json({ message: error.message }, { status: error.status });
    return Response.json({ message: "Foto belum dapat dimuat." }, { status: 503 });
  }
}
