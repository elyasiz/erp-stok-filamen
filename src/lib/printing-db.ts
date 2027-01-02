import "server-only";
import { createHash } from "node:crypto";
import { accountSql } from "./audit-db";
import { isStaff, type Actor } from "./account-types";
import { AccessoryError, amount, branchName, identifier } from "./accessory-input";
import { ensureCenterSchema } from "./center-schema";
import { centerPrinters } from "./center-db";
import type { Board, PrintData } from "./printing";
import { applyPrintAction, printAction } from "./printing-input";

const stale = () => new AccessoryError(409, "Antrean berubah. Periksa jadwal terbaru sebelum mengulangi tindakan.");
const denied = () => new AccessoryError(403, "Center ini tidak tersedia untuk akun Anda.");

export async function readPrinting(actor: Actor, selected: string | null): Promise<PrintData> {
  await ensureCenterSchema();
  const sql = accountSql();
  const requested = selected ? branchName(selected) : null;
  // Select the authorized branch and its data in one database snapshot.
  const [row] = await sql`with allowed as (
    select b.name, (select color from tidigo_center_colors t where t.name=b.name) color, b.display_name as "displayName" from accessory_branches b
    where not b.archived and (${isStaff(actor)} or tidigo_coach_center(${actor.id},b.name))
  ), chosen as (
    select name from allowed where ${requested}::text is null or name=${requested}
    order by exists(select 1 from center_coaches c where c.branch=allowed.name and c.user_id=${actor.id}) desc, name limit 1
  )
  select (select jsonb_agg(a order by a.name) from allowed a) centers,
    (select name from chosen) branch,
    (select revision from printing_boards where branch=(select name from chosen)) revision,
    (select data from printing_boards where branch=(select name from chosen)) board,
    (select jsonb_agg(h.data order by h.ended_at desc) from (
      select data, ended_at, row_number() over (partition by data->'items' is null order by ended_at desc) nth
      from printing_history where branch=(select name from chosen)) h where h.nth<=100) history`;
  if (requested && !row.branch) throw denied();
  const care = row.branch ? Object.fromEntries((await centerPrinters(row.branch, actor)).map(p => [p.id, {blocked: p.blocked, due: p.due}])) : {};
  return { care, centers: row.centers ?? [], branch: row.branch ?? "", revision: row.revision ?? 0,
    printers: row.board?.printers ?? [], jobs: row.board?.jobs ?? [], school:row.board?.school,
    history: row.history ?? [], now: Date.now() };
}

export async function writePrinting(actor: Actor, raw: Record<string, unknown>) {
  const id = identifier(raw.id), branch = branchName(raw.branch);
  const revision = amount(raw.revision, 0, "versi antrean", 2147483646);
  const cmd = printAction(raw, actor);
  const digest = createHash("sha256").update(JSON.stringify({branch, revision, cmd})).digest("hex");
  await ensureCenterSchema();
  const sql = accountSql();
  const [row] = await sql`select b.name, p.data, coalesce(p.revision,0) revision,
    exists(select 1 from audit_events where id=${id} and actor_user_id=${actor.id}
      and entity_type='printing' and after_data->>'digest'=${digest}) as replay
    from accessory_branches b left join printing_boards p on p.branch=b.name where b.name=${branch}
    and not b.archived and (${isStaff(actor)} or tidigo_coach_center(${actor.id},b.name))`;
  if (!row) throw denied();
  if (row.replay) return;
  if (row.revision !== revision) throw stale();
  const board: Board = row.data ?? { printers: [], jobs: [] };
  const starting = cmd.action === "start" ? board.jobs.find(j => j.id === cmd.target)?.printerId : undefined;
  const closed = applyPrintAction(board, cmd, id, actor, Date.now());
  // Same branch lock as center administration. A compare-and-swap guards stale
  // clients, including simultaneous starts and a coach changing centers mid-edit.
  const queries = [
    sql`select pg_advisory_xact_lock(hashtext(${branch}))`,
    sql`select tidigo_center_assert(exists(select 1 from accessory_branches where name=${branch} and not archived for share)
      and (${isStaff(actor)} or tidigo_coach_center(${actor.id},${branch})), 'CENTER_ACCESS')`,
    ...(starting ? [sql`select tidigo_center_assert(not tidigo_printer_blocked(${branch},${starting}),'PRINTER_BLOCKED')`] : []),
    sql`insert into printing_boards(branch) values(${branch}) on conflict do nothing`,
    sql`with changed as (update printing_boards set revision=revision+1, data=${JSON.stringify(board)}::jsonb
      where branch=${branch} and revision=${revision} returning branch)
      select tidigo_center_assert(exists(select 1 from changed),'PRINT_STALE')`,
    sql`insert into audit_events(id,actor_user_id,actor_name,action,entity_type,entity_id,reason,after_data)
      values(${id},${actor.id},${actor.name},${"PRINT_" + cmd.action.toUpperCase()},'printing',${("target" in cmd && cmd.target) || id},
        ${branch},${JSON.stringify({branch, revision: revision + 1, digest})}::jsonb)`,
  ];
  if (closed) queries.push(sql`insert into printing_history(id,branch,data)
    values(${closed.id},${branch},${JSON.stringify(closed)}::jsonb)`);
  try {
    await sql.transaction(queries);
  } catch (e) {
    if ((e as Error).message === "CENTER_ACCESS") throw denied();
    if ((e as Error).message === "PRINTER_BLOCKED") throw new AccessoryError(409, "Printer ini sedang bermasalah dan belum boleh dipakai. Pindahkan cetakan ke printer lain atau tunggu Admin.");
    if ((e as Error).message !== "PRINT_STALE" && (e as {code?: string}).code !== "23505") throw e;
    const prior = await sql`select 1 from audit_events where id=${id} and actor_user_id=${actor.id}
      and entity_type='printing' and after_data->>'digest'=${digest}`;
    if (!prior.length) throw stale();
  }
}
