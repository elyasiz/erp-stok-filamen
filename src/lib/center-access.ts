import "server-only";
import { accountSql } from "./audit-db";
import { isStaff, type Actor } from "./account-types";
import { AccessoryError, branchName, identifier } from "./accessory-input";
import { ensureCenterSchema } from "./center-schema";

/** Coach hanya boleh membuka center utama dan center tambahannya; Owner dan Admin semua center. */
export async function requireCenter(actor: Actor, branch: string) {
  if (isStaff(actor)) return;
  await ensureCenterSchema();
  const [row] = await accountSql()`select tidigo_coach_center(${actor.id},${branch}) allowed`;
  if (!row.allowed) throw new AccessoryError(403, "Center ini tidak termasuk akses akun Anda. Minta Admin Stok mengaturnya di Stok Center.");
}

/** Center yang terbuka pertama untuk coach. */
export async function homeCenter(actor: Actor) {
  await ensureCenterSchema();
  const [row] = await accountSql()`select branch from center_coaches where user_id=${actor.id}`;
  if (!row) throw new AccessoryError(403, "Akun Anda belum terhubung ke center. Minta Admin Stok mengaturnya di Stok Center.");
  return String(row.branch);
}

export function coachAccess(raw: Record<string, unknown>) {
  if (!Array.isArray(raw.centers) || raw.centers.length > 100) throw new AccessoryError(400, "Periksa daftar center.");
  const home = raw.home === null ? null : branchName(raw.home);
  const centers = [...new Set(raw.centers.map(branchName))].filter(name => name !== home);
  if (!home && centers.length) throw new AccessoryError(400, "Pilih center utama sebelum menambah akses center lain.");
  return { userId: identifier(raw.userId), home, centers };
}

export async function saveCoachAccess(access: ReturnType<typeof coachAccess>, actor: Actor) {
  if (!isStaff(actor)) throw new AccessoryError(403, "Akses coach diatur oleh Admin Stok atau Owner.");
  await ensureCenterSchema();
  const { userId, home, centers } = access, sql = accountSql();
  const names = JSON.stringify(home ? [home, ...centers] : []);
  await sql.transaction([
    sql`select id from app_users where id=${userId} for update`,
    sql`select tidigo_center_assert(exists(select 1 from app_users where id=${userId} and role='COACH' and status='ACTIVE'),'CENTER_COACH')`,
    sql`select tidigo_center_assert(not exists(select 1 from jsonb_array_elements_text(${names}::jsonb) n(name)
      where not exists(select 1 from accessory_branches b where b.name=n.name and not b.archived)),'CENTER_TARGET')`,
    sql`insert into audit_events(id,actor_user_id,actor_name,action,entity_type,entity_id,before_data,after_data)
      select gen_random_uuid(),${actor.id},${actor.name},'COACH_ACCESS_UPDATED','user',${userId},
        jsonb_build_object('home',(select branch from center_coaches where user_id=${userId}),
          'centers',coalesce((select jsonb_agg(branch order by branch) from center_access where user_id=${userId}),'[]'::jsonb)),
        ${JSON.stringify({ home, centers })}::jsonb`,
    home ? sql`insert into center_coaches(user_id,branch) values(${userId},${home}) on conflict(user_id) do update set branch=excluded.branch`
      : sql`delete from center_coaches where user_id=${userId}`,
    sql`delete from center_access where user_id=${userId}`,
    sql`insert into center_access(user_id,branch) select ${userId},value from jsonb_array_elements_text(${JSON.stringify(centers)}::jsonb)`,
  ]);
}
