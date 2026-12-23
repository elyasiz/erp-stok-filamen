import "server-only";
import { accountSql } from "./audit-db";
import { isStaff, type Actor } from "./account-types";
import type { AccessoryState, BranchReport } from "./accessory-data";
import { AccessoryError, type AccessoryCommand } from "./accessory-input";
import { requireCenter } from "./center-access";
import { ensureCenterSchema } from "./center-schema";
import { procurementDateMessage, procurementLeadDays } from "./procurement-data";

let schema: Promise<void> | null = null;
export function ensureAccessorySchema() {
  if (!schema) {
    const sql = accountSql();
    schema = sql.transaction([
      sql`select pg_advisory_xact_lock(13826395)`,
      sql`create table if not exists accessory_branches (name text primary key)`,
      sql`alter table accessory_branches add column if not exists archived boolean not null default false,
        add column if not exists display_name text`,
      sql`create sequence if not exists center_color_seq`,
      sql`alter table accessory_branches add column if not exists color_no bigint not null default nextval('center_color_seq')`,
      sql`create or replace view tidigo_center_colors as
        select name, (row_number() over (order by color_no, name) - 1)::int as color from accessory_branches`,
      sql`create table if not exists accessory_commands (
        id uuid primary key, seq bigserial unique, branch text not null references accessory_branches,
        actor_id uuid not null, actor_name text not null, payload jsonb not null,
        at timestamptz not null default clock_timestamp(),
        previous_report uuid unique references accessory_commands,
        constraint accessory_report_chain check ((payload->>'kind' = 'report') = (previous_report is not null))
      )`,
      sql`create unique index if not exists accessory_one_opening on accessory_commands(branch) where payload->>'kind'='setup'`,
      sql`create or replace function tidigo_active_branch() returns trigger language plpgsql as $$
        declare inactive boolean;
        begin
          select archived into inactive from accessory_branches where name=new.branch for share;
          if inactive then raise exception 'CENTER_ARCHIVED'; end if;
          return new;
        end $$`,
      sql`create or replace trigger active_branch_command before insert on accessory_commands
        for each row execute function tidigo_active_branch()`,
      sql`create index if not exists accessory_commands_date on accessory_commands(branch, at)`,
      sql`create table if not exists accessory_balances (
        branch text references accessory_branches, item_key text not null, label text not null,
        quantity integer not null default 0 check(quantity >= 0), primary key(branch, item_key)
      )`,
      sql`alter table accessory_balances add column if not exists archived boolean not null default false`,
      sql`create table if not exists accessory_needs (
        id uuid primary key references accessory_commands, branch text not null references accessory_branches,
        label text not null, quantity integer not null check(quantity > 0), received integer not null default 0,
        constraint accessory_receipt_limit check(received between 0 and quantity)
      )`,
      sql`alter table accessory_needs
        add column if not exists category text not null default 'ACCESSORY' check (category in ('ACCESSORY','FILAMENT','GENERAL')),
        add column if not exists unit text not null default 'unit',
        add column if not exists needed_on date,
        add column if not exists stage text not null default 'DIRECT' check (stage in ('DIRECT','SUBMITTED','APPROVED','SENT','REJECTED'))`,
      sql`create or replace function tidigo_procurement_due(p_needed date, p_submitted timestamptz, p_days integer)
        returns date language plpgsql as $body$
        begin
          if p_needed is null or p_needed < (p_submitted at time zone 'Asia/Jakarta')::date + p_days then
            raise exception 'PROCUREMENT_LEAD_TIME';
          end if;
          return p_needed;
        end $body$`,
      sql`create index if not exists accessory_commands_request on accessory_commands ((payload->>'requestId')) where payload ? 'requestId'`,
      sql`create or replace view tidigo_procurement_requests as
        select n.id,n.branch,n.label,n.quantity,n.received,n.unit,n.category,n.needed_on,c.seq,c.at,c.actor_id,c.actor_name,
          c.payload->>'note' as note, case when n.received=n.quantity then 'RECEIVED'
            when n.received>0 then 'PARTIAL' else n.stage end as status, n.stage
        from accessory_needs n join accessory_commands c on c.id=n.id`,
      sql`create table if not exists accessory_ledger (
        id bigserial primary key, command_id uuid not null references accessory_commands,
        branch text not null, item_key text not null, reason text not null, delta integer not null,
        balance_after integer not null check(balance_after >= 0), note text not null,
        foreign key(branch, item_key) references accessory_balances(branch, item_key),
        unique(command_id, item_key)
      )`,
      sql`create or replace function tidigo_accessory_require_open(p_branch text) returns void language plpgsql as $body$
        begin
          if not exists (select 1 from accessory_commands where branch=p_branch and payload->>'kind'='setup') then
            raise exception 'ACCESSORY_OPENING_REQUIRED';
          end if;
        end $body$`,
      sql`create or replace function tidigo_accessory_post(p_id uuid, p_branch text, p_label text, p_reason text,
        p_quantity integer, p_note text, p_expected integer, p_need uuid) returns void language plpgsql as $body$
        declare v_key text := lower(p_label); v_before integer; v_after integer;
        begin
          perform tidigo_accessory_require_open(p_branch);
          if p_need is not null then
            update accessory_needs set received=received+p_quantity
              where id=p_need and branch=p_branch and lower(label)=v_key and category='ACCESSORY' and stage in ('DIRECT','SENT');
            if not found then raise exception 'ACCESSORY_NEED_MISMATCH'; end if;
          end if;
          if p_reason in ('OPEN','IN') then
            insert into accessory_balances(branch,item_key,label) values(p_branch,v_key,p_label)
              on conflict(branch,item_key) do nothing;
          end if;
          select quantity into v_before from accessory_balances where branch=p_branch and item_key=v_key for update;
          if not found then raise exception 'ACCESSORY_UNKNOWN_ITEM'; end if;
          if p_reason='COUNT' and v_before is distinct from p_expected then raise exception 'ACCESSORY_STALE_COUNT'; end if;
          v_after := case when p_reason='COUNT' then p_quantity when p_reason in ('OPEN','IN') then v_before+p_quantity else v_before-p_quantity end;
          if v_after < 0 then raise exception 'ACCESSORY_SHORT_STOCK'; end if;
          update accessory_balances set quantity=v_after where branch=p_branch and item_key=v_key;
          insert into accessory_ledger(command_id,branch,item_key,reason,delta,balance_after,note)
            values(p_id,p_branch,v_key,p_reason,v_after-v_before,v_after,p_note);
        end $body$`,
    ]).then(() => undefined).catch(error => { schema = null; throw error; });
  }
  return schema;
}

export async function accessoryCommandIsReplay(id: string, actor: Actor, payload: string) {
  const sql = accountSql();
  const existing = await sql`select actor_id=${actor.id}::uuid and payload=${payload}::jsonb as same from accessory_commands where id=${id}`;
  if (existing.length && !existing[0].same) throw new AccessoryError(409, "Nomor transaksi telah digunakan untuk data lain. Muat ulang halaman.");
  return Boolean(existing[0]?.same);
}

export async function saveAccessory(command: AccessoryCommand, actor: Actor) {
  await ensureAccessorySchema();
  await requireCenter(actor, command.branch);
  const sql = accountSql();
  const { id, branch, kind } = command;
  const payload = JSON.stringify(command);
  const queries = [];
  if (kind === "setup") queries.push(sql`insert into accessory_branches(name) values(${branch}) on conflict do nothing`);
  const previous = kind === "report" ? command.previousReport : null;
  queries.push(sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload,previous_report)
    values(${id},${branch},${actor.id},${actor.name},${payload}::jsonb,
      (select id from accessory_commands where id=${previous}::uuid and branch=${branch} and payload ? 'report'))`);
  if (kind === "setup") {
    for (const item of command.items) queries.push(sql`select tidigo_accessory_post(${id},${branch},${item.label},'OPEN',${item.quantity},'Saldo awal dikonfirmasi',null,null)`);
  } else if (kind === "need") {
    queries.push(sql`select tidigo_accessory_require_open(${branch})`);
    queries.push(sql`insert into accessory_needs(id,branch,label,quantity,needed_on)
      select id,branch,${command.label},${command.quantity},tidigo_procurement_due(${command.neededOn ?? null}::date,at,${procurementLeadDays})
      from accessory_commands where id=${id}`);
  } else if (kind === "move") {
    queries.push(sql`select tidigo_accessory_post(${id},${branch},${command.label},${command.reason},${command.quantity},${command.note},${command.expected},${command.requestId}::uuid)`);
  }
  try { await sql.transaction(queries); }
  catch (error) {
    const failure = error as { code?: string; constraint?: string; message?: string };
    const detail = `${failure.constraint ?? ""} ${failure.message ?? ""}`;
    if (failure.code === "23505") {
      if (await accessoryCommandIsReplay(id, actor, payload)) return;
      if (detail.includes("accessory_one_opening")) throw new AccessoryError(409, "Saldo awal cabang ini sudah dibuat. Muat ulang data.");
    }
    if (detail.includes("accessory_commands_previous_report_key") || detail.includes("accessory_report_chain")) throw new AccessoryError(409, "Laporan cabang sudah berubah. Muat ulang sebelum memperbaruinya.");
    if (detail.includes("PROCUREMENT_LEAD_TIME")) throw new AccessoryError(400, procurementDateMessage);
    if (detail.includes("ACCESSORY_SHORT_STOCK")) throw new AccessoryError(409, "Stok tidak cukup. Periksa saldo dan jumlah barang keluar.");
    if (detail.includes("ACCESSORY_STALE_COUNT")) throw new AccessoryError(409, "Saldo berubah sejak form dibuka. Muat ulang dan periksa hasil opname.");
    if (detail.includes("accessory_receipt_limit")) throw new AccessoryError(409, "Jumlah yang diterima melebihi sisa pengajuan. Muat ulang kebutuhan.");
    if (detail.includes("ACCESSORY_NEED_MISMATCH")) throw new AccessoryError(409, "Periksa cabang, varian barang, dan status pengiriman di Pengadaan Barang.");
    if (detail.includes("ACCESSORY_UNKNOWN_ITEM")) throw new AccessoryError(400, "Barang belum terdaftar di stok cabang ini.");
    if (failure.code === "23503" || detail.includes("ACCESSORY_OPENING_REQUIRED")) throw new AccessoryError(409, "Konfirmasikan saldo awal cabang terlebih dahulu.");
    throw error;
  }
}

export async function getAccessoryState(branch: string, period: { from: string; to: string }, actor: Actor): Promise<AccessoryState> {
  await ensureAccessorySchema();
  await ensureCenterSchema(); await requireCenter(actor, branch);
  const sql = accountSql();
  const staff = isStaff(actor);
  const [branches, stock, ledger, needs, reports] = await sql.transaction([
    sql`select name, exists(select 1 from accessory_commands c where c.branch=b.name and c.payload->>'kind'='setup') as ready
      from accessory_branches b where not b.archived and (${staff} or tidigo_coach_center(${actor.id},b.name)) order by name`,
    sql`select label,quantity from accessory_balances where branch=${branch} and not archived order by label`,
    sql`select l.id::text,l.reason,l.delta,l.balance_after as after,l.note,b.label,c.at,c.actor_name as actor
      from accessory_ledger l join accessory_commands c on c.id=l.command_id
      join accessory_balances b on b.branch=l.branch and b.item_key=l.item_key
      where l.branch=${branch} and (${staff} or c.actor_id=${actor.id})
        and c.at >= (${period.from}::date::timestamp at time zone 'Asia/Jakarta')
        and c.at < ((${period.to}::date+1)::timestamp at time zone 'Asia/Jakarta')
      order by l.id desc`,
    sql`select id,label,quantity,received,status,at,actor_name as actor,note from tidigo_procurement_requests
      where branch=${branch} and category='ACCESSORY' and (${staff} or actor_id=${actor.id})
      order by (status not in ('RECEIVED','REJECTED')) desc,seq desc`,
    sql`select id,at,actor_name as actor,payload->'report' as report from accessory_commands
      where ${staff} and branch=${branch} and payload ? 'report' order by seq desc limit 1`,
  ], { isolationLevel: "RepeatableRead", readOnly: true });
  const names = branches.map(row => String(row.name));
  const report = reports[0];
  return { branch, branches: names, ready: branches.some(row => row.name === branch && row.ready),
    stock: stock.map(row => ({ label: row.label, quantity: row.quantity })),
    ledger: ledger.map(row => ({ id: row.id, at: new Date(row.at).toISOString(), label: row.label, reason: row.reason, delta: row.delta, after: row.after, actor: row.actor, note: row.note })),
    needs: needs.map(row => ({ id: row.id, at: new Date(row.at).toISOString(), label: row.label, quantity: row.quantity, received: row.received, status: row.status, actor: row.actor, note: row.note })),
    report: report ? { ...(report.report as BranchReport), at: new Date(report.at).toISOString(), actor: report.actor, id: report.id } : null,
  };
}
