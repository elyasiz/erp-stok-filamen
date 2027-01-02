import "server-only";
import { createHash } from "node:crypto";
import { accountSql } from "./audit-db";
import { isStaff, type Actor } from "./account-types";
import { AccessoryError, branchName, identifier } from "./accessory-input";
import { jakartaDay } from "./accessory-data";
import { ensureCenterSchema } from "./center-schema";
import { careStatus, careTasks, type CareCenter, type CareData, type CareEvent, type CareKey, type CareProblem, type CareToolRow } from "./care";
import type { CareCommand } from "./care-input";

const denied = () => new AccessoryError(403, "Center ini tidak tersedia untuk akun Anda.");
const conflicts: Record<string, string> = {
  CARE_PRINTER: "Printer tidak ditemukan di center ini. Muat ulang halaman.",
  CARE_DONE: "Perawatan ini sudah dicatat untuk tanggal yang sama. Muat ulang halaman.",
  CARE_OPEN: "Printer ini sudah dilaporkan bermasalah dan menunggu Admin.",
  CARE_CLOSED: "Masalah printer ini sudah diselesaikan. Muat ulang halaman.",
};

export type BranchCare = Pick<CareCenter, "printers" | "place" | "tools">;
/** Keadaan perawatan beberapa center sekaligus. Hak akses diperiksa oleh pemanggilnya. */
export async function careState(branches: string[], now = new Date()) {
  const result = new Map<string, BranchCare>(), intervals: Partial<Record<CareKey, number>> = {};
  if (!branches.length) return { centers: result, intervals };
  const sql = accountSql(), today = jakartaDay(now);
  const [boards, done, problems, tools, custom, grams] = await sql.transaction([
    sql`select branch,data->'printers' printers from printing_boards where branch=any(${branches}::text[])`,
    sql`select distinct on (branch,printer_id,task) branch,printer_id,task,done_at at,actor_name actor from care_events
      where kind='DONE' and branch=any(${branches}::text[]) order by branch,printer_id,task,done_at desc`,
    sql`select * from (select distinct on (branch,printer_id) branch,printer_id,id,kind,task,note,actor_name actor,at,
        exists(select 1 from care_photos p where p.event_id=e.id) photo from care_events e
      where kind in ('PROBLEM','RESOLVED') and branch=any(${branches}::text[]) order by branch,printer_id,at desc) s where kind='PROBLEM'`,
    sql`select branch,item,state,actor_name actor,at from care_tools where branch=any(${branches}::text[])`,
    sql`select task,every from care_intervals`,
    sql`select m.branch,c.data->>'printerId' printer_id,t.task,sum(-m.delta)::float8 grams
      from center_spool_moves m join center_commands c on c.id=m.command_id cross join (values ('cutter'),('ptfe')) t(task)
      left join lateral (select max(done_at) at from care_events e where e.branch=m.branch and e.printer_id=c.data->>'printerId' and e.kind='DONE' and e.task=t.task) d on true
      where m.branch=any(${branches}::text[]) and c.data ? 'printerId' and m.delta<0 and m.at>coalesce(d.at,'-infinity'::timestamptz)
      group by 1,2,3`,
  ], { isolationLevel: "RepeatableRead", readOnly: true });
  for (const row of custom) intervals[row.task as CareKey] = row.every;
  const iso = (value: string | Date) => new Date(value).toISOString();
  for (const branch of branches) {
    const statuses = (printer: string) => careTasks.filter(task => !task.place === !!printer).map(task => {
      const match = (row: Record<string, unknown>) => row.branch === branch && row.printer_id === printer && row.task === task.key;
      const last = done.find(match), used = grams.find(match);
      return careStatus(task, intervals[task.key] ?? task.every, last ? { at: iso(last.at), actor: last.actor } : null, used?.grams ?? 0, today);
    });
    const owned = tools.filter(row => row.branch === branch).map(row => ({ key: row.item, state: row.state, actor: row.actor, at: iso(row.at) })) as CareToolRow[];
    const missing = new Set(owned.filter(row => row.state === "OUT").map(row => row.key));
    const list = (boards.find(row => row.branch === branch)?.printers ?? []) as { id: string; name: string }[];
    result.set(branch, { tools: owned,
      printers: list.map(printer => {
        const problem = problems.find(row => row.branch === branch && row.printer_id === printer.id);
        return { id: printer.id, name: printer.name, tasks: statuses(printer.id),
          problem: problem ? { id: problem.id, kind: problem.task, note: problem.note, actor: problem.actor, at: iso(problem.at), photo: problem.photo } as CareProblem : null };
      }),
      // Alat yang belum dimiliki center tidak perlu dijadwalkan.
      place: statuses("").filter(status => { const needs = careTasks.find(task => task.key === status.key)?.needs; return !needs || !missing.has(needs); }) });
  }
  return { centers: result, intervals };
}

export async function readCare(actor: Actor, selected: string | null): Promise<CareData> {
  await ensureCenterSchema();
  const sql = accountSql(), requested = selected ? branchName(selected) : null;
  const allowed = await sql`select b.name,(select color from tidigo_center_colors t where t.name=b.name) color,b.display_name "displayName",
      exists(select 1 from center_coaches c where c.branch=b.name and c.user_id=${actor.id}) home
    from accessory_branches b where not b.archived and (${isStaff(actor)} or tidigo_coach_center(${actor.id},b.name)) order by home desc,b.name`;
  if (requested && !allowed.some(row => row.name === requested)) throw denied();
  // Coach langsung ke center-nya. Owner dan Admin melihat semua center dahulu.
  const branch = requested ?? (isStaff(actor) && allowed.length > 1 ? "" : allowed[0]?.name ?? "");
  const shown = branch ? allowed.filter(row => row.name === branch) : allowed;
  const [{ centers, intervals }, history] = await Promise.all([careState(shown.map(row => row.name)), branch ? sql`select e.id,e.kind,e.printer_name printer,e.task,e.note,e.actor_name actor,e.done_at at,
      exists(select 1 from care_photos p where p.event_id=e.id) photo from care_events e where e.branch=${branch} order by e.done_at desc,e.at desc limit 60` : Promise.resolve([])]);
  const empty: BranchCare = { printers: [], place: [], tools: [] };
  return { centers: allowed.map(row => ({ name: row.name, displayName: row.displayName, color: row.color, ...(centers.get(row.name) ?? empty) })),
    home: allowed.find(row => row.home)?.name ?? null, branch, intervals, today: jakartaDay(),
    history: history.map(row => ({ ...row, at: new Date(row.at).toISOString() })) as CareEvent[] };
}

export async function saveCare(cmd: CareCommand, actor: Actor) {
  await ensureCenterSchema();
  const sql = accountSql();
  if (cmd.action === "interval") {
    await sql`insert into care_intervals(task,every,actor_name) values(${cmd.task},${cmd.every},${actor.name})
      on conflict(task) do update set every=excluded.every,actor_name=excluded.actor_name,at=now()`;
    return;
  }
  const { branch } = cmd;
  const queries = [
    sql`select pg_advisory_xact_lock(hashtext(${branch}))`,
    sql`select tidigo_center_assert(exists(select 1 from accessory_branches where name=${branch} and not archived) and
      (${isStaff(actor)} or tidigo_coach_center(${actor.id},${branch})),'CENTER_ACCESS')`,
  ];
  if (cmd.action === "tool") {
    queries.push(sql`insert into care_tools(branch,item,state,actor_name) values(${branch},${cmd.item},${cmd.state},${actor.name})
      on conflict(branch,item) do update set state=excluded.state,actor_name=excluded.actor_name,at=now()`);
  } else {
    const { printerId } = cmd, digest = createHash("sha256").update(JSON.stringify(cmd)).digest("hex");
    const replay = await sql`select 1 from care_events where id=${cmd.id} and actor_id=${actor.id} and digest=${digest}`;
    if (replay.length) return;
    if (printerId) queries.push(sql`select tidigo_center_assert(tidigo_center_printer(${branch},${printerId}),'CARE_PRINTER')`);
    const day = cmd.action === "done" ? cmd.day ?? jakartaDay() : null;
    if (cmd.action === "done") queries.push(sql`select tidigo_center_assert(not exists(select 1 from care_events where branch=${branch} and printer_id=${printerId}
      and kind='DONE' and task=${cmd.task} and (done_at at time zone 'Asia/Jakarta')::date=${day}::date),'CARE_DONE')`);
    else queries.push(sql`select tidigo_center_assert(tidigo_printer_blocked(${branch},${printerId})=${cmd.action === "resolve"},${cmd.action === "resolve" ? "CARE_CLOSED" : "CARE_OPEN"})`);
    const kind = cmd.action === "done" ? "DONE" : cmd.action === "problem" ? "PROBLEM" : "RESOLVED";
    const task = cmd.action === "done" ? cmd.task : cmd.action === "problem" ? cmd.problem : "";
    const past = cmd.action === "done" && cmd.day ? cmd.day + "T12:00:00+07:00" : null;
    queries.push(sql`insert into care_events(id,branch,printer_id,printer_name,kind,task,note,done_at,actor_id,actor_name,digest)
      values(${cmd.id},${branch},${printerId},coalesce((select p->>'name' from printing_boards b, jsonb_array_elements(b.data->'printers') p where b.branch=${branch} and p->>'id'=${printerId}),''),
        ${kind},${task},${cmd.note},coalesce(${past}::timestamptz,clock_timestamp()),${actor.id},${actor.name},${digest})`);
    if (cmd.action === "problem" && cmd.photo) queries.push(sql`insert into care_photos(event_id,jpeg) values(${cmd.id},decode(${cmd.photo},'hex'))`);
  }
  try { await sql.transaction(queries); }
  catch (error) {
    const code = (error as Error).message;
    if (code === "CENTER_ACCESS") throw denied();
    if (Object.hasOwn(conflicts, code)) throw new AccessoryError(409, conflicts[code]);
    if ((error as { code?: string }).code === "23505") throw new AccessoryError(409, "Catatan ini sudah tersimpan. Muat ulang halaman.");
    throw error;
  }
}

export async function readCarePhoto(actor: Actor, value: string | null) {
  await ensureCenterSchema();
  const id = identifier(value);
  const [row] = await accountSql()`select encode(p.jpeg,'base64') data from care_photos p join care_events e on e.id=p.event_id
    where p.event_id=${id} and (${isStaff(actor)} or tidigo_coach_center(${actor.id},e.branch))`;
  if (!row) throw new AccessoryError(404, "Foto tidak ditemukan.");
  return Buffer.from(row.data, "base64");
}
