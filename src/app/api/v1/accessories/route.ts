import { requireUser, accessErrorResponse } from "@/lib/auth";
import { authInput } from "@/lib/auth-route";
import { jakartaDay } from "@/lib/accessory-data";
import { isStaff } from "@/lib/account-types";
import { homeCenter } from "@/lib/center-access";
import { getAccessoryState, saveAccessory } from "@/lib/accessory-db";
import { AccessoryError, branchName, parseAccessoryCommand, readPeriod } from "@/lib/accessory-input";

export const dynamic = "force-dynamic";

function failure(error: unknown) {
  const denied = accessErrorResponse(error);
  if (denied) return denied;
  if (error instanceof AccessoryError) return Response.json({ message: error.message }, { status: error.status });
  return Response.json({ message: "Data aksesori belum dapat diakses. Periksa koneksi dan coba lagi." }, { status: 503 });
}
export async function GET(request: Request) {
  try {
    const actor = await requireUser(request);
    const query = new URL(request.url).searchParams;
    const today = jakartaDay();
    return Response.json(await getAccessoryState(query.get("branch") ? branchName(query.get("branch")) : isStaff(actor) ? "BSD 2" : await homeCenter(actor),
      readPeriod(query.get("from") ?? today, query.get("to") ?? today), actor));
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const actor = await requireUser(request);
    const command = parseAccessoryCommand(await authInput(request), actor);
    await saveAccessory(command, actor);
    return Response.json({ id: command.id }, { status: 201 });
  } catch (error) { return failure(error); }
}
