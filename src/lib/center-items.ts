import type { accountSql } from "./audit-db";

// All operations run inside the same transaction as the authenticated center command.
export function centerItemFunction(sql: ReturnType<typeof accountSql>) {
  return sql`create or replace function tidigo_manage_center_item(p_id uuid) returns void language plpgsql as $$
    declare c center_commands%rowtype; d jsonb; prev jsonb; k text; mode text; name text; color_name text;
      qty numeric; old_key text; new_key text; spool jsonb; pos integer; doc jsonb; inv record; bal record;
      balance_table text; ledger_table text; reason text;
    begin
      select * into strict c from center_commands where id=p_id;
      d:=c.data; prev:=d->'previous'; k:=d->>'kind'; mode:=d->>'mode'; name:=d->>'label'; color_name:=d->>'color';
      qty:=(d->>'quantity')::numeric; old_key:=prev->>'key'; new_key:=lower(name);
      reason:=case mode when 'remove' then 'Hapus barang dari stok center' when 'edit' then 'Edit stok center' else 'Tambah barang center' end;
      if k='manual' then
        select data into doc from center_openings where branch=c.branch for update;
        spool:=jsonb_build_object('brand',name,'color',color_name,'grams',qty);
        if mode='add' then
          if doc is null then
            insert into center_openings values(c.branch,p_id,jsonb_build_object('day',d->>'day','deliveryDay','','accessories','[]'::jsonb,'spools',jsonb_build_array(spool)),false);
          else
            update center_openings set data=jsonb_set(data,'{spools}',(data->'spools')||jsonb_build_array(spool)) where branch=c.branch;
          end if;
        else
          pos:=old_key::int-1;
          perform tidigo_center_assert(doc->'spools'->pos=jsonb_build_object('brand',prev->>'label','color',prev->>'color','grams',prev->'quantity')
            and not exists(select 1 from center_spools where branch=c.branch and source_row=pos+1),'CENTER_STALE');
          if mode='remove' then spool:=(doc->'spools'->pos)||'{"deleted":true,"grams":0}'::jsonb; end if;
          update center_openings set data=jsonb_set(data,array['spools',pos::text],spool) where branch=c.branch;
        end if;
        return;
      end if;
      if k='filament' then
        select i.*,s.source_row into inv from inventory_items i join center_spools s on s.item_id=i.id
          where s.branch=c.branch and i.id=old_key::uuid for update of s,i;
        perform tidigo_center_assert(found and inv.status not in ('IN_USE','NEEDS_WEIGHING') and inv.product=prev->>'label'
          and inv.color=prev->>'color' and inv.remaining_grams=(prev->>'quantity')::numeric,'CENTER_STALE');
        if mode='remove' then
          if inv.source_row is not null then
            update center_openings set data=jsonb_set(data,array['spools',(inv.source_row-1)::text],
              (data->'spools'->(inv.source_row-1))||'{"deleted":true,"grams":0}'::jsonb) where branch=c.branch;
          end if;
          delete from center_spools where item_id=inv.id;
        else
          update inventory_items set product=name,color=color_name,remaining_grams=qty,updated_at=now(),
            status=case when inv.status in ('DAMAGED','INACTIVE') then inv.status when qty=0 then 'EMPTY' when qty<500 then 'LOW_STOCK' else 'AVAILABLE' end where id=inv.id;
          insert into audit_events(id,actor_user_id,actor_name,action,entity_type,entity_id,reason,before_data,after_data)
            values(p_id,c.actor_id,c.actor_name,'STOCK_UPDATED','inventory',inv.id::text,reason,prev,d);
        end if;
        return;
      end if;
      balance_table:=case k when 'accessory' then 'accessory_balances' else 'center_products' end;
      ledger_table:=case k when 'accessory' then 'accessory_ledger' else 'center_product_moves' end;
      if mode<>'add' then
        execute format('select label,quantity::bigint as quantity from %I where branch=$1 and item_key=$2 and not archived for update',balance_table)
          into bal using c.branch,old_key;
        perform tidigo_center_assert(bal.label=prev->>'label' and bal.quantity=(prev->>'quantity')::numeric,'CENTER_STALE');
        if mode='remove' or old_key<>new_key then
          perform tidigo_center_assert(not exists(select 1 from accessory_needs where branch=c.branch and lower(label)=old_key
            and category=upper(k) and stage<>'REJECTED' and received<quantity)
            and not exists(select 1 from center_counts n join center_commands m on m.id=n.id where m.branch=c.branch
              and n.kind=k and n.item_key=old_key and n.state='PENDING'),'CENTER_ITEM_PENDING');
        end if;
      end if;
      if k='accessory' then
        if mode='add' then
          insert into accessory_commands(id,branch,actor_id,actor_name,payload) select gen_random_uuid(),c.branch,c.actor_id,c.actor_name,
            '{"kind":"setup","report":{"longCount":null,"shortCount":null,"note":""}}'::jsonb
            where not exists(select 1 from accessory_commands where branch=c.branch and payload->>'kind'='setup');
        end if;
        insert into accessory_commands(id,branch,actor_id,actor_name,payload) values(p_id,c.branch,c.actor_id,c.actor_name,d);
      end if;
      if mode='add' then
        if k='product' then perform tidigo_post_product(p_id,c.branch,name,'PRODUCT_OPEN',qty::bigint,c.actor_name,reason);
        else
          perform tidigo_center_assert(not exists(select 1 from accessory_balances where branch=c.branch and item_key=new_key),'CENTER_ITEM_EXISTS');
          insert into accessory_balances(branch,item_key,label) values(c.branch,new_key,name);
          perform tidigo_accessory_post(p_id,c.branch,name,'OPEN',qty::int,reason,null,null);
        end if;
        return;
      end if;
      if k='product' then perform tidigo_post_product(p_id,c.branch,bal.label,'PRODUCT_COUNT',qty::bigint,c.actor_name,reason,bal.quantity);
      else perform tidigo_accessory_post(p_id,c.branch,bal.label,'COUNT',qty::int,reason,bal.quantity::int,null); end if;
      if mode='remove' then new_key:='archived:'||p_id; name:=bal.label; end if;
      if old_key<>new_key then
        execute format('insert into %I(branch,item_key,label,quantity,archived) values($1,$2,$3,$4,$5)',balance_table)
          using c.branch,new_key,name,qty,mode='remove';
        execute format('update %I set item_key=$1 where branch=$2 and item_key=$3',ledger_table) using new_key,c.branch,old_key;
        execute format('delete from %I where branch=$1 and item_key=$2',balance_table) using c.branch,old_key;
      else
        execute format('update %I set label=$1 where branch=$2 and item_key=$3',balance_table) using name,c.branch,old_key;
      end if;
    end $$`;
}
