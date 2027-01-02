import "server-only";
import { accountSql } from "./audit-db";
import { ensureProductSchema } from "./center-products";
import { ensureUsageSchema } from "./usage-db";
import { ensureAccountSchema } from "./account-db";
import { centerItemFunction } from "./center-items";
import { careTables } from "./care-schema";
import { receiveSpoolsFunction, useSpoolFunction, weeklyRecapFunction } from "./center-usage";

let ready: Promise<void> | null = null;
export function ensureCenterSchema() {
  if (!ready) ready = (async () => {
    await ensureAccountSchema();
    await ensureUsageSchema();
    await ensureProductSchema();
    const sql = accountSql();
    await sql.transaction([
      sql`select pg_advisory_xact_lock(13826410)`,
      sql`insert into accessory_branches(name) values ('BSD 2') on conflict do nothing`,
      sql`alter table accessory_branches add column if not exists label_key uuid not null default gen_random_uuid()`,
      sql`create or replace function tidigo_spool_code(p_branch text, p_row integer) returns text language sql stable as $$
        select upper(left(md5(label_key::text||':'||p_row),4)) from accessory_branches where name=p_branch $$`,
      sql`create table if not exists center_coaches (user_id uuid primary key references app_users, branch text not null references accessory_branches)`,
      sql`create table if not exists center_access (user_id uuid not null references app_users, branch text not null references accessory_branches, primary key (user_id, branch))`,
      sql`create or replace function tidigo_coach_center(p_user uuid, p_branch text) returns boolean language sql stable as $$
        select exists(select 1 from center_coaches where user_id=p_user and branch=p_branch)
          or exists(select 1 from center_access where user_id=p_user and branch=p_branch) $$`,
      sql`create table if not exists printing_boards (
        branch text primary key references accessory_branches, revision integer not null default 0,
        data jsonb not null default '{"printers":[],"jobs":[]}'::jsonb)`,
      sql`create table if not exists printing_history (
        id uuid primary key, branch text not null references accessory_branches,
        ended_at timestamptz not null default now(), data jsonb not null)`,
      sql`create index if not exists printing_history_branch on printing_history(branch, ended_at desc)`,
      sql`create table if not exists center_commands (id uuid primary key, branch text not null references accessory_branches, actor_id uuid not null, actor_name text not null, data jsonb not null, at timestamptz not null default now())`,
      sql`create table if not exists center_openings (branch text primary key references accessory_branches, command_id uuid unique not null references center_commands, data jsonb not null, applied boolean not null)`,
      sql`create table if not exists center_spools (item_id uuid primary key references inventory_items on delete cascade, branch text not null references accessory_branches, source_row integer, unique(branch,source_row))`,
      sql`create table if not exists center_counts (id uuid primary key references center_commands, kind text not null, item_key text not null, label text not null, book numeric not null, physical numeric not null check(physical>=0), state text not null default 'PENDING', review_id uuid references center_commands)`,
      sql`create table if not exists center_gram_history (id bigserial primary key, branch text not null, item_id uuid not null, label text not null, delta numeric not null, balance numeric not null, at timestamptz not null default now())`,
      sql`create index if not exists center_grams_date on center_gram_history(branch,at desc)`,
      sql`create table if not exists center_needs (
        branch text not null references accessory_branches, kind text not null check (kind in ('accessory','filament')),
        item_key text not null, label text not null,
        workshop integer check (workshop >= 0), regular integer check (regular >= 0),
        primary key (branch, kind, item_key), check (workshop is not null or regular is not null))`,
      sql`create table if not exists center_recaps (
        branch text not null references accessory_branches, week date not null,
        command_id uuid not null references center_commands, primary key (branch, week))`,
      sql`create table if not exists center_low_reports (
        branch text not null references accessory_branches, item_key text not null,
        actor_name text not null, at timestamptz not null default clock_timestamp(), primary key (branch, item_key))`,
      sql`create or replace function tidigo_need_key(p_key text) returns text language sql immutable as $$
        select case when p_key ~* '^ring besi($|[^a-z0-9])' then 'ring besi'
          when p_key ~* '^ring (dari )?3d($|[^a-z0-9])' then 'ring 3d' else p_key end $$`,
      sql`create or replace view tidigo_low_items as
        select r.* from center_low_reports r
        where exists(select 1 from accessory_balances b where b.branch=r.branch and not b.archived and tidigo_need_key(b.item_key)=r.item_key)
          and not exists(select 1 from accessory_ledger l join accessory_commands m on m.id=l.command_id
          where l.branch=r.branch and tidigo_need_key(l.item_key)=r.item_key and l.delta>0 and m.at>r.at)`,
      sql`create table if not exists center_spool_moves (
        command_id uuid not null references center_commands, branch text not null references accessory_branches,
        source_row integer not null, label text not null, purpose text not null check (purpose in ('WORKSHOP','REGULAR','NON_CLASS','RECEIPT')),
        delta numeric not null, balance numeric not null check (balance >= 0), note text not null,
        actor_name text not null, at timestamptz not null default clock_timestamp(), primary key (command_id, source_row))`,
      sql`create index if not exists center_spool_moves_date on center_spool_moves(branch, at desc)`,
      sql`create or replace function tidigo_center_grams() returns trigger language plpgsql as $$
        begin
          insert into center_gram_history(branch,item_id,label,delta,balance) select branch,old.id,old.code,
            (case when tg_op='DELETE' then 0 else new.remaining_grams end)-old.remaining_grams,
            case when tg_op='DELETE' then 0 else new.remaining_grams end from center_spools where item_id=old.id;
          if tg_op='DELETE' then return old; end if; return new;
        end $$`,
      sql`create or replace trigger center_watch_grams after update of remaining_grams on inventory_items for each row
        when (old.remaining_grams is distinct from new.remaining_grams) execute function tidigo_center_grams()`,
      sql`create or replace trigger center_remove_spool before delete on inventory_items for each row execute function tidigo_center_grams()`,
      sql`create or replace function tidigo_center_assert(ok boolean, msg text) returns void language plpgsql as $$
        begin if ok is not true then raise exception '%', msg; end if; end $$`,
      ...careTables(sql),
      centerItemFunction(sql),
      weeklyRecapFunction(sql),
      useSpoolFunction(sql),
      receiveSpoolsFunction(sql),
      sql`create or replace function tidigo_review_count(p_review uuid,p_count uuid,p_branch text,p_approve boolean) returns void language plpgsql as $$
        declare c record; a record; inv record;
        begin
          select t.* into c from center_counts t join center_commands m on m.id=t.id where t.id=p_count and m.branch=p_branch for update of t;
          perform tidigo_center_assert(c.state='PENDING','CENTER_REVIEWED');
          select * into strict a from center_commands where id=p_review;
          if p_approve and c.kind='accessory' then
            insert into accessory_commands(id,branch,actor_id,actor_name,payload) values(p_review,p_branch,a.actor_id,a.actor_name,jsonb_build_object('kind','center-opname'));
            perform tidigo_accessory_post(p_review,p_branch,c.label,'COUNT',c.physical::integer,
              (select data->>'note' from center_commands where id=p_count),c.book::integer,null);
          elsif p_approve and c.kind='product' then
            perform tidigo_post_product(p_review,p_branch,c.label,'PRODUCT_COUNT',c.physical::bigint,
              a.actor_name,(select data->>'note' from center_commands where id=p_count),c.book::bigint);
          elsif p_approve and c.kind='filament' then
            select i.* into inv from inventory_items i join center_spools s on s.item_id=i.id
              where s.branch=p_branch and i.id=c.item_key::uuid for update of i;
            perform tidigo_center_assert(inv.remaining_grams=c.book and inv.status not in ('IN_USE','NEEDS_WEIGHING'),'CENTER_STALE');
            update inventory_items set remaining_grams=c.physical,updated_at=now(),status=case
              when inv.status in ('DAMAGED','INACTIVE') then inv.status when c.physical=0 then 'EMPTY' when c.physical<500 then 'LOW_STOCK' else 'AVAILABLE' end where id=inv.id;
            insert into audit_events(id,actor_user_id,actor_name,action,entity_type,entity_id,reason,before_data,after_data)
              values(p_review,a.actor_id,a.actor_name,'CENTER_STOCKTAKE','inventory',inv.id::text,
                (select data->>'note' from center_commands where id=p_count),jsonb_build_object('remainingGrams',c.book),jsonb_build_object('remainingGrams',c.physical));
          end if;
          update center_counts set state=case when p_approve then 'APPROVED' else 'REJECTED' end,review_id=p_review where id=p_count;
        end $$`
    ]);
  })().catch(error => { ready = null; throw error; });
  return ready;
}
