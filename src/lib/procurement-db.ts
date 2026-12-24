import "server-only";
import { accessoryCommandIsReplay } from "./accessory-db";
import { requireCenter } from "./center-access";
import { ensureCenterSchema } from "./center-schema";
import { ensureProductSchema } from "./center-products";
import { AccessoryError } from "./accessory-input";
import { isStaff, type Actor } from "./account-types";
import { accountSql } from "./audit-db";
import { canReceive, procurementDateMessage, procurementLeadDays, type ProcurementPage, type PurposeFilter } from "./procurement-data";
import type { ProcurementCommand, procurementFilter } from "./procurement-input";

let schema: Promise<void> | null = null;
async function ensureProcurementSchema() {
  await ensureProductSchema();
  if (!schema) {
    const sql = accountSql();
    schema = sql.transaction([
      sql`select pg_advisory_xact_lock(13826396)`,
      // Kolom dibaca langsung dari tabelnya; view lama sengaja tidak diubah supaya versi aplikasi sebelumnya tetap berjalan.
      sql`alter table accessory_needs add column if not exists purpose text check (purpose in ('WORKSHOP','REGULAR','NON_CLASS'))`,
      sql`create or replace function tidigo_procurement_change(p_command uuid, p_request uuid, p_action text,
        p_actor uuid, p_staff boolean, p_quantity integer, p_note text) returns void language plpgsql as $body$
        declare req record; receipt_note text;
        begin
          select n.*,c.actor_id,c.seq into req from accessory_needs n join accessory_commands c on c.id=n.id
            where n.id=p_request and (p_staff or c.actor_id=p_actor) for update of n;
          if not found then raise exception 'PROCUREMENT_NOT_FOUND'; end if;
          if p_action='receive' then
            if req.stage not in ('SENT','DIRECT') or req.received=req.quantity then raise exception 'PROCUREMENT_STAGE'; end if;
            if req.stage='DIRECT' and not p_staff then raise exception 'PROCUREMENT_STAFF'; end if;
            if p_quantity is null or p_quantity<1 or p_quantity>req.quantity-req.received then raise exception 'PROCUREMENT_QUANTITY'; end if;
            if req.category='ACCESSORY' then
              receipt_note := concat('Penerimaan PG-',req.seq,case when p_note<>'' then ' · '||p_note else '' end);
              perform tidigo_accessory_post(p_command,req.branch,req.label,'IN',p_quantity,receipt_note,null,p_request);
            else
              if req.category='PRODUCT' then
                perform tidigo_post_product(p_command,req.branch,req.label,'PRODUCT_IN',p_quantity,
                  (select actor_name from accessory_commands where id=p_command),
                  concat('Penerimaan PG-',req.seq,case when p_note<>'' then ' · '||p_note else '' end));
              end if;
              update accessory_needs set received=received+p_quantity where id=p_request;
            end if;
          elsif not p_staff then raise exception 'PROCUREMENT_STAFF';
          elsif p_action in ('approve','reject') and req.stage='SUBMITTED' then
            update accessory_needs set stage=case when p_action='approve' then 'APPROVED' else 'REJECTED' end where id=p_request;
          elsif p_action='ship' and req.stage='APPROVED' then
            update accessory_needs set stage='SENT' where id=p_request;
          else raise exception 'PROCUREMENT_STAGE'; end if;
        end $body$`,
    ]).then(() => undefined).catch(error => { schema = null; throw error; });
  }
  return schema;
}

export async function saveProcurement(command: ProcurementCommand, actor: Actor) {
  await ensureProcurementSchema();
  const sql = accountSql();
  await ensureCenterSchema();
  if (command.action === "submit") await requireCenter(actor, command.branch);
  const { id, action } = command;
  const payload = JSON.stringify({ kind: "procurement", ...command });
  const staff = isStaff(actor);
  const queries = [];
  if (command.action === "submit") {
    const { branch, label, quantity, unit, neededOn, category, purpose } = command;
    queries.push(
      sql`insert into accessory_branches(name) values(${branch}) on conflict do nothing`,
      sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload)
        values(${id},${branch},${actor.id},${actor.name},${payload}::jsonb)`,
      sql`insert into accessory_needs(id,branch,label,quantity,unit,needed_on,category,purpose,stage)
        select id,branch,${label},${quantity},${unit},tidigo_procurement_due(${neededOn}::date,at,${procurementLeadDays}),${category},${purpose},'SUBMITTED'
        from accessory_commands where id=${id}`,
    );
  } else if (command.action === "classify") {
    queries.push(
      sql`select tidigo_center_assert(${staff},'PROCUREMENT_STAFF')`,
      sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload)
        select ${id},branch,${actor.id},${actor.name},${payload}::jsonb from accessory_needs where id=${command.requestId}::uuid`,
      sql`select tidigo_center_assert(exists(select 1 from accessory_commands where id=${id}::uuid),'PROCUREMENT_NOT_FOUND')`,
      sql`update accessory_needs set purpose=${command.purpose} where id=${command.requestId}::uuid`,
    );
  } else {
    queries.push(
      sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload)
        select ${id},branch,${actor.id},${actor.name},${payload}::jsonb from tidigo_procurement_requests
        where id=${command.requestId}::uuid and (${staff} or (actor_id=${actor.id} and tidigo_coach_center(${actor.id},branch)))`,
      sql`select tidigo_procurement_change(${id},${command.requestId},${action},${actor.id},${staff},${command.quantity},${command.note})`,
    );
    if (command.action === "receive") queries.push(sql`select tidigo_receive_spools(${id},${command.requestId}::uuid,${command.quantity}::int,
      ${command.spool?.brand ?? null}::text,${command.spool?.color ?? null}::text,${command.spool?.grams ?? null}::numeric)`);
  }
  try { await sql.transaction(queries); }
  catch (error) {
    const failure = error as { code?: string; message?: string };
    if (failure.code === "23505" && await accessoryCommandIsReplay(id, actor, payload)) return;
    const detail = failure.message ?? "";
    if (detail.includes("PROCUREMENT_LEAD_TIME")) throw new AccessoryError(400, procurementDateMessage);
    if (detail.includes("PROCUREMENT_NOT_FOUND")) throw new AccessoryError(404, "Pengajuan tidak ditemukan.");
    if (detail.includes("PROCUREMENT_STAFF")) throw new AccessoryError(403, "Tindakan ini memerlukan Admin Stok atau Owner.");
    if (detail.includes("PROCUREMENT_SPOOL_DETAIL")) throw new AccessoryError(400, "Isi merek, warna, dan berat per gulungan. Muat ulang halaman jika kolomnya belum tampil.");
    if (detail.includes("PROCUREMENT_SPOOL_LIMIT")) throw new AccessoryError(400, "Catat maksimal 50 gulungan dalam satu penerimaan.");
    if (detail.includes("PROCUREMENT_STAGE")) throw new AccessoryError(409, "Status pengajuan sudah berubah atau belum sesuai. Muat ulang daftar.");
    if (detail.includes("PROCUREMENT_QUANTITY")) throw new AccessoryError(409, "Jumlah diterima melebihi sisa pengajuan. Periksa jumlah dan muat ulang daftar.");
    if (detail.includes("ACCESSORY_OPENING_REQUIRED")) throw new AccessoryError(409, "Admin Stok atau Owner perlu mengisi stok awal center ini di Stok Center sebelum penerimaan pertama.");
    throw error;
  }
}

const pageSize = 30;
export async function getProcurement(filter: ReturnType<typeof procurementFilter>, actor: Actor): Promise<ProcurementPage> {
  await ensureProcurementSchema();
  await ensureCenterSchema();
  const sql = accountSql();
  const staff = isStaff(actor);
  const [centers, requests, totals] = await sql.transaction([
    sql`select name from accessory_branches where not archived and (${staff} or tidigo_coach_center(${actor.id},name)) order by name`,
    sql`with page as (
      select r.*,n.purpose from tidigo_procurement_requests r join accessory_needs n using(id)
      where (${staff} or (actor_id=${actor.id} and tidigo_coach_center(${actor.id},r.branch)))
        and (${filter.branch}::text is null or r.branch=${filter.branch})
        and (${filter.purpose}::text is null or coalesce(n.purpose,'UNSET')=${filter.purpose})
        and (${filter.status}::text is null or status=${filter.status} or (${filter.status}::text='IN_TRANSIT' and status in ('SENT','PARTIAL')))
        and (${filter.before}::bigint is null or seq<${filter.before}::bigint)
      order by seq desc limit ${pageSize + 1}
    )
    select p.id,p.branch,(select color from tidigo_center_colors t where t.name=p.branch) color,p.label,p.quantity,p.received,p.unit,p.category,p.purpose,p.needed_on::text,p.seq::text,p.at,
      p.actor_name,p.note,p.status,p.stage,
      (p.category='ACCESSORY' and not exists (
        select 1 from accessory_commands opening where opening.branch=p.branch and opening.payload->>'kind'='setup'
      )) as needs_opening,
      (select jsonb_agg(jsonb_build_object(
        'action',case when e.id=p.id then 'submit' when e.payload->>'kind'='move' then 'receive' else e.payload->>'action' end,
        'actor',e.actor_name,'at',e.at,'note',coalesce(e.payload->>'note',''),
        'quantity',case when e.id<>p.id and (e.payload->>'kind'='move' or e.payload->>'action'='receive') then e.payload->'quantity' end
      ) order by e.seq) from accessory_commands e
        where e.id=p.id or (e.payload ? 'requestId' and e.payload->>'requestId'=p.id::text)) as history
      from page p order by p.seq desc`,
    sql`select coalesce(n.purpose,'UNSET') purpose,count(*)::int total from tidigo_procurement_requests r join accessory_needs n using(id)
      where (${staff} or (actor_id=${actor.id} and tidigo_coach_center(${actor.id},r.branch)))
        and (${filter.branch}::text is null or r.branch=${filter.branch})
        and (${filter.status}::text is null or status=${filter.status} or (${filter.status}::text='IN_TRANSIT' and status in ('SENT','PARTIAL')))
      group by 1`,
  ], { isolationLevel: "RepeatableRead", readOnly: true });
  const total = (purpose: PurposeFilter) => Number(totals.find(row => row.purpose === purpose)?.total ?? 0);
  return {
    counts: { WORKSHOP: total("WORKSHOP"), REGULAR: total("REGULAR"), NON_CLASS: total("NON_CLASS"), UNSET: total("UNSET") },
    centers: centers.map(row => row.name),
    rows: requests.slice(0, pageSize).map(row => ({
      id: row.id, number: `PG-${row.seq}`, branch: row.branch, centerColor: row.color, item: row.label, category: row.category, purpose: row.purpose,
      quantity: row.quantity, received: row.received, unit: row.unit, neededOn: row.needed_on,
      status: row.status, needsOpening: row.needs_opening,
      canConfirm: canReceive(row.status) && !row.needs_opening && (staff || row.stage === "SENT"),
      at: new Date(row.at).toISOString(), actor: row.actor_name, note: row.note, history: row.history,
    })),
    next: requests.length > pageSize ? String(requests[pageSize - 1].seq) : null,
  };
}
