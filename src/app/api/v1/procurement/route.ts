import { requireUser, accessErrorResponse } from "@/lib/auth";
import { authInput } from "@/lib/auth-route";
import { AccessoryError } from "@/lib/accessory-input";
import { getProcurement, saveProcurement } from "@/lib/procurement-db";
import { parseProcurement, procurementFilter } from "@/lib/procurement-input";

export const dynamic = "force-dynamic";

function failure(error: unknown) {
  const denied = accessErrorResponse(error);
  if (denied) return denied;
  if (error instanceof AccessoryError) return Response.json({ message: error.message }, { status: error.status });
  return Response.json({ message: "Data pengadaan belum dapat diakses. Coba lagi." }, { status: 503 });
}

export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    return Response.json(await getProcurement(procurementFilter(new URL(request.url).searchParams), actor));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await requireUser(request);
    const command = parseProcurement(await authInput(request), actor);
    await saveProcurement(command, actor);
    return Response.json({ id: command.id }, { status: 201 });
  } catch (error) { return failure(error); }
}
