import { requireUser, accessErrorResponse } from "@/lib/auth";
import { authInput } from "@/lib/auth-route";
import { AccessoryError } from "@/lib/accessory-input";
import { readPrinting, writePrinting } from "@/lib/printing-db";

export const dynamic = "force-dynamic";
function failure(error: unknown) {
  const auth = accessErrorResponse(error);
  if (auth) return auth;
  if (error instanceof AccessoryError) return Response.json({message: error.message}, {status: error.status});
  console.error("Printing Hub", {code: (error as {code?: string})?.code});
  return Response.json({message: "Printing Hub belum dapat diakses. Muat ulang untuk memeriksa antrean."}, {status: 503});
}
export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    const data = await readPrinting(actor, new URL(request.url).searchParams.get("branch"));
    return Response.json(data, {headers: {"Cache-Control": "private, no-store"}});
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const actor = await requireUser(request);
    await writePrinting(actor, await authInput(request));
    return Response.json({saved: true});
  } catch (error) { return failure(error); }
}
