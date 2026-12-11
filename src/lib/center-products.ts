import "server-only";
import { ensureAccessorySchema } from "./accessory-db";
import { accountSql } from "./audit-db";

let schema: Promise<void> | null = null;

export async function ensureProductSchema() {
  await ensureAccessorySchema();
  if (!schema) {
    const sql = accountSql();
    schema = sql.transaction([
      sql`select pg_advisory_xact_lock(13826411)`,
      sql`create table if not exists center_products (
        branch text references accessory_branches, item_key text not null, label text not null,
        quantity bigint not null default 0 check (quantity >= 0), primary key (branch, item_key)
      )`,
      sql`alter table center_products add column if not exists archived boolean not null default false`,
      sql`create table if not exists center_product_moves (
        command_id uuid primary key, branch text not null, item_key text not null,
        reason text not null, delta bigint not null, balance bigint not null check (balance >= 0),
        actor_name text not null, note text not null, at timestamptz not null default clock_timestamp(),
        foreign key (branch, item_key) references center_products
      )`,
      sql`create index if not exists center_product_history on center_product_moves(branch, at desc)`,
      sql`do $$ begin
        if not exists (select 1 from pg_constraint where conrelid='accessory_needs'::regclass and conname='procurement_stock_category') then
          alter table accessory_needs drop constraint if exists accessory_needs_category_check,
            add constraint procurement_stock_category check (category in ('ACCESSORY','FILAMENT','GENERAL','PRODUCT'));
        end if;
      end $$`,
      sql`create or replace function tidigo_post_product(
        p_id uuid, p_branch text, p_label text, p_reason text, p_quantity bigint,
        p_actor text, p_note text, p_expected bigint default null
      ) returns void language plpgsql as $$
        declare item text := lower(p_label); previous bigint; updated bigint;
        begin
          if p_reason in ('PRODUCT_OPEN','PRODUCT_IN') then
            insert into center_products(branch,item_key,label) values(p_branch,item,p_label)
              on conflict (branch,item_key) do nothing;
            if not found and p_reason='PRODUCT_OPEN' then raise exception 'PRODUCT_ALREADY_OPEN'; end if;
          end if;
          select quantity into previous from center_products
            where branch=p_branch and item_key=item for update;
          if not found then raise exception 'PRODUCT_UNKNOWN'; end if;
          case p_reason
            when 'PRODUCT_COUNT' then
              if previous is distinct from p_expected then raise exception 'CENTER_STALE'; end if;
              updated := p_quantity;
            when 'PRODUCT_OUT' then updated := previous-p_quantity;
            when 'PRODUCT_OPEN','PRODUCT_IN' then updated := previous+p_quantity;
            else raise exception 'PRODUCT_REASON';
          end case;
          if updated < 0 then raise exception 'PRODUCT_SHORT'; end if;
          update center_products set quantity=updated where branch=p_branch and item_key=item;
          insert into center_product_moves(command_id,branch,item_key,reason,delta,balance,actor_name,note)
            values(p_id,p_branch,item,p_reason,updated-previous,updated,p_actor,p_note);
        end $$`
    ]).then(() => undefined).catch(error => { schema = null; throw error; });
  }
  return schema;
}
