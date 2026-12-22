import type { accountSql } from "./audit-db";

type Sql = ReturnType<typeof accountSql>;

// Sisa fisik lebih kecil = pemakaian per kelas. Sisa lebih besar = hitungan yang diperiksa Admin.
export function weeklyRecapFunction(sql: Sql) {
  return sql`create or replace function tidigo_weekly_recap(p_id uuid) returns void language plpgsql as $$
    declare c center_commands%rowtype; item jsonb; bal record; cls record; ids jsonb := '{}'; extra uuid;
    begin
      select * into strict c from center_commands where id=p_id;
      perform tidigo_accessory_require_open(c.branch);
      perform tidigo_center_assert(not exists(select 1 from center_recaps where branch=c.branch and week>=(c.data->>'week')::date),'CENTER_WEEK_DONE');
      insert into center_recaps(branch,week,command_id) values(c.branch,(c.data->>'week')::date,p_id);
      perform 1 from accessory_balances where branch=c.branch and not archived order by item_key for update;
      perform tidigo_center_assert((select count(*) from accessory_balances where branch=c.branch and not archived)
        =jsonb_array_length(c.data->'items'),'CENTER_RECAP_STALE');
      for item in select value from jsonb_array_elements(c.data->'items') loop
        select b.item_key,b.label,b.quantity into bal from accessory_balances b where b.branch=c.branch and b.item_key=item->>'key' and not b.archived;
        perform tidigo_center_assert(found and bal.quantity=(item->>'book')::integer,'CENTER_RECAP_STALE');
        for cls in select * from (values ('WORKSHOP',(item->>'workshop')::integer),('REGULAR',(item->>'regular')::integer)) v(reason,units) where units>0 loop
          if not ids ? cls.reason then
            extra := gen_random_uuid();
            insert into accessory_commands(id,branch,actor_id,actor_name,payload)
              values(extra,c.branch,c.actor_id,c.actor_name,jsonb_build_object('kind','center-recap','recapId',p_id));
            ids := ids||jsonb_build_object(cls.reason,extra);
          end if;
          perform tidigo_accessory_post((ids->>cls.reason)::uuid,c.branch,bal.label,cls.reason,cls.units,c.data->>'note',null,null);
        end loop;
        if (item->>'physical')::integer>bal.quantity then
          extra := gen_random_uuid();
          insert into center_commands(id,branch,actor_id,actor_name,data)
            values(extra,c.branch,c.actor_id,c.actor_name,jsonb_build_object('action','count','note',(c.data->>'note')||'. Sisa fisik lebih banyak dari stok ERP.'));
          insert into center_counts(id,kind,item_key,label,book,physical)
            values(extra,'accessory',bal.item_key,bal.label,bal.quantity,(item->>'physical')::integer);
        end if;
      end loop;
    end $$`;
}

// Gulungan opname tanpa barcode: saldo berkurang saat filamen akan dipakai.
export function useSpoolFunction(sql: Sql) {
  return sql`create or replace function tidigo_use_spool(p_id uuid) returns void language plpgsql as $$
    declare c center_commands%rowtype; doc jsonb; spool jsonb; pos integer; remaining numeric;
    begin
      select * into strict c from center_commands where id=p_id;
      select data into doc from center_openings where branch=c.branch for update;
      pos := (c.data->>'row')::integer-1;
      spool := doc->'spools'->pos;
      perform tidigo_center_assert(spool is not null and not (spool ? 'deleted') and spool->>'brand'=c.data->>'brand'
        and spool->>'color'=c.data->>'color' and (spool->>'grams')::numeric=(c.data->>'book')::numeric
        and not exists(select 1 from center_spools where branch=c.branch and source_row=pos+1),'CENTER_STALE');
      remaining := (spool->>'grams')::numeric-(c.data->>'grams')::numeric;
      perform tidigo_center_assert(remaining>=0,'CENTER_SPOOL_SHORT');
      update center_openings set data=jsonb_set(data,array['spools',pos::text,'grams'],to_jsonb(remaining)) where branch=c.branch;
      insert into center_spool_moves(command_id,branch,source_row,label,purpose,delta,balance,note,actor_name)
        values(p_id,c.branch,pos+1,concat('Gulungan ',pos+1,' · ',spool->>'brand',' ',spool->>'color'),c.data->>'purpose',
          -(c.data->>'grams')::numeric,remaining,c.data->>'note',c.actor_name);
    end $$`;
}

// Filamen yang diterima langsung menjadi gulungan milik center, satu baris per gulungan.
export function receiveSpoolsFunction(sql: Sql) {
  return sql`create or replace function tidigo_receive_spools(p_id uuid, p_request uuid, p_quantity integer, p_brand text, p_color text, p_grams numeric)
    returns void language plpgsql as $$
    declare c accessory_commands%rowtype; kind text; total integer; added jsonb;
    begin
      select * into strict c from accessory_commands where id=p_id;
      select category into kind from accessory_needs where id=p_request;
      if kind<>'FILAMENT' then return; end if;
      perform tidigo_center_assert(p_brand is not null and p_color is not null and p_grams>0,'PROCUREMENT_SPOOL_DETAIL');
      perform tidigo_center_assert(p_quantity<=50,'PROCUREMENT_SPOOL_LIMIT');
      perform pg_advisory_xact_lock(hashtext(c.branch));
      insert into center_commands(id,branch,actor_id,actor_name,data) values(p_id,c.branch,c.actor_id,c.actor_name,c.payload);
      select jsonb_agg(jsonb_build_object('brand',p_brand,'color',p_color,'grams',p_grams)) into added from generate_series(1,p_quantity);
      insert into center_openings(branch,command_id,data,applied) values(c.branch,p_id,jsonb_build_object(
          'day',to_char(c.at at time zone 'Asia/Jakarta','YYYY-MM-DD'),'deliveryDay','','accessories','[]'::jsonb,'spools',added),false)
        on conflict(branch) do update set data=jsonb_set(center_openings.data,'{spools}',(center_openings.data->'spools')||added)
        returning jsonb_array_length(data->'spools') into total;
      insert into center_spool_moves(command_id,branch,source_row,label,purpose,delta,balance,note,actor_name)
        select p_id,c.branch,n,concat('Gulungan ',n,' · ',p_brand,' ',p_color),'RECEIPT',p_grams,p_grams,
          concat('PG-',(select seq from accessory_commands where id=p_request)),c.actor_name
        from generate_series(total-p_quantity+1,total) n;
    end $$`;
}
