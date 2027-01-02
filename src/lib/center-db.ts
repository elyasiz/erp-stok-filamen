import "server-only";
import { accountSql } from "./audit-db";
import { isStaff, type Actor } from "./account-types";
import { AccessoryError } from "./accessory-input";
import { needLabel, type CenterCount, type CenterDetail, type CenterEvent, type CenterStock, type Directory } from "./center-data";
import { careAttention } from "./care";
import { careState } from "./care-db";
import type { centerCommand } from "./center-input";
import { ensureCenterSchema } from "./center-schema";

export async function centerDirectory(actor: Actor): Promise<Directory> {
  await ensureCenterSchema();
  const sql=accountSql(), staff=isStaff(actor);
  const [branches, coaches]=await sql.transaction([
    sql`select b.name, (select color from tidigo_center_colors t where t.name=b.name) color, b.display_name as "displayName", (coalesce((select sum(i.remaining_grams) from center_spools s join inventory_items i on i.id=s.item_id where s.branch=b.name),0)
      + coalesce((select sum((r.spool->>'grams')::numeric) from center_openings o
          cross join lateral jsonb_array_elements(o.data->'spools') with ordinality r(spool, pos)
          where o.branch=b.name and not exists(select 1 from center_spools s where s.branch=b.name and s.source_row=r.pos)),0))::float8 grams,
      coalesce((select sum(quantity) from accessory_balances where branch=b.name),0)::float8 units,
      (select coalesce(sum(quantity),0)::float8 from center_products where branch=b.name) as "productUnits",
      (select count(*)::int from center_products where branch=b.name and not archived) as "productItems",
      exists(select 1 from accessory_commands where branch=b.name and payload->>'kind'='setup') ready,
      coalesce((select count(*)::int from center_openings o cross join lateral jsonb_array_elements(o.data->'spools') r where o.branch=b.name and not (r ? 'deleted')),0) -
        (select count(*)::int from center_spools where branch=b.name and source_row is not null) unlinked,
      (select count(*)::int from tidigo_procurement_requests where branch=b.name and status in ('SENT','PARTIAL')) shipping,
      (select count(*)::int from tidigo_low_items where branch=b.name) low,
      (select max(week)::text from center_recaps where branch=b.name) "recapWeek"
      from accessory_branches b where not b.archived and (${staff} or tidigo_coach_center(${actor.id},b.name))
      order by exists(select 1 from center_coaches c where c.branch=b.name and c.user_id=${actor.id}) desc, b.name`,
    sql`select u.id,u.name,c.branch,
      (select coalesce(jsonb_agg(a.branch order by a.branch),'[]'::jsonb) from center_access a join accessory_branches b on b.name=a.branch and not b.archived where a.user_id=u.id) centers
      from app_users u left join center_coaches c on c.user_id=u.id where ${staff} and u.role='COACH' and u.status='ACTIVE' order by u.name`
  ]);
  return {branches:branches as Directory["branches"],coaches:coaches as Directory["coaches"]};
}
/** Printer center beserta pengingat perawatannya, untuk Stok Center dan Printing Hub. */
export async function centerPrinters(branch:string,actor:Actor) {
  const {centers}=await careState([branch]);
  return (centers.get(branch)?.printers ?? []).map(p=>({id:p.id,name:p.name,blocked:!!p.problem,due:careAttention(p.tasks,isStaff(actor)).length}));
}
export async function centerDetail(branch:string,actor:Actor):Promise<CenterDetail> {
  await ensureCenterSchema();
  const sql=accountSql();
  const [,stock,counts,history,info,linked,needs,recaps,low]=await sql.transaction([
    sql`select tidigo_center_assert(exists(select 1 from accessory_branches b where b.name=${branch} and not b.archived and
      (${isStaff(actor)} or tidigo_coach_center(${actor.id},b.name))),'CENTER_ACCESS')`,
    sql`select 'accessory' kind,item_key key,label,'' code,'' color,quantity::float8 quantity,'' status from accessory_balances where branch=${branch} and not archived
      union all select 'product',item_key,label,'','',quantity::float8,'' from center_products where branch=${branch} and not archived
      union all select 'filament',i.id::text,i.product,i.code,i.color,i.remaining_grams::float8,i.status from inventory_items i join center_spools s on s.item_id=i.id where s.branch=${branch} order by kind,label,code`,
    sql`select c.id,c.label,case when c.kind='filament' then 'g' else 'unit' end unit,c.book::float8,c.physical::float8,
      m.data->>'note' note,m.actor_name actor,m.at,c.state,r.actor_name reviewer from center_counts c join center_commands m on m.id=c.id
      left join center_commands r on r.id=c.review_id where m.branch=${branch} order by (c.state='PENDING') desc,m.at desc`,
    sql`select * from (
      select m.at,b.label,l.reason,l.delta::float8 delta,l.balance_after::float8 balance,'unit' unit,m.actor_name actor,l.note
      from accessory_ledger l join accessory_commands m on m.id=l.command_id join accessory_balances b on b.branch=l.branch and b.item_key=l.item_key
      where l.branch=${branch}
      union all select m.at,p.label,m.reason,m.delta::float8,m.balance::float8,'unit',m.actor_name,m.note
        from center_product_moves m join center_products p using(branch,item_key) where m.branch=${branch}
      union all select at,label,case purpose when 'RECEIPT' then 'SPOOL_RECEIVED' else 'SPOOL_USED' end,delta::float8,balance::float8,'g',actor_name,
        concat(case purpose when 'WORKSHOP' then 'Workshop' when 'REGULAR' then 'Reguler' when 'RECEIPT' then 'Pengadaan' else 'Nonkelas' end,' · ',note)
        from center_spool_moves where branch=${branch}
      union all select h.at,h.label,coalesce(a.action,'GRAM'),h.delta::float8,h.balance::float8,'g',coalesce(a.actor_name,'Sistem ERP'),coalesce(nullif(a.reason,''),a.activity,'')
      from center_gram_history h left join lateral (select e.action,e.reason,e.actor_name,concat_ws(' · ',case s.class_type when 'WORKSHOP' then 'Workshop' when 'REGULAR' then 'Reguler' end,nullif(s.activity_name,'')) activity from audit_events e
        left join usage_sessions s on e.entity_type='usage' and s.id::text=e.entity_id
        where e.created_at=h.at and ((e.entity_type='inventory' and e.entity_id=h.item_id::text) or exists
          (select 1 from usage_session_items si where si.session_id=s.id and si.inventory_item_id=h.item_id)) limit 1) a on true where h.branch=${branch}
      union all select (o.data->>'deliveryDay')::date::timestamp at time zone 'Asia/Jakarta',v->>'label','HISTORICAL_RECEIPT',
        null::float8,null::float8,'unit',c.actor_name,concat(v->>'delivery',' unit diterima, sudah termasuk hitungan fisik.')
        from center_openings o join center_commands c on c.id=o.command_id cross join lateral jsonb_array_elements(o.data->'accessories') v
        where o.branch=${branch} and (v->>'delivery')::int>0
      ) events order by at desc,label`,
    sql`select (select count(*)::int from tidigo_procurement_requests where branch=${branch} and status in ('SENT','PARTIAL')) shipping,
      exists(select 1 from accessory_commands where branch=${branch} and payload->>'kind'='setup') ready,
      (select data from center_openings where branch=${branch}) snapshot,
      array(select tidigo_spool_code(${branch},n) from generate_series(1,(select jsonb_array_length(data->'spools') from center_openings where branch=${branch})) n order by n) codes`,
    sql`select source_row from center_spools where branch=${branch} and source_row is not null`,
    sql`select kind,item_key key,label,workshop,regular from center_needs where branch=${branch}`,
    sql`select r.week::text,c.actor_name actor,c.at from center_recaps r join center_commands c on c.id=r.command_id where r.branch=${branch} order by r.week desc limit 1`,
    sql`select item_key key,actor_name actor,at from tidigo_low_items where branch=${branch}`
  ],{isolationLevel:"RepeatableRead",readOnly:true});
  return {stock:stock as CenterStock[],counts:counts as CenterCount[],history:history as CenterEvent[],ready:info[0].ready,shipping:info[0].shipping,snapshot:info[0].snapshot,linkedRows:linked.map(r=>r.source_row),codes:info[0].codes,printers:await centerPrinters(branch,actor),needs:needs as CenterDetail["needs"],recap:(recaps[0] as CenterDetail["recap"]) ?? null,low:low as CenterDetail["low"]};
}

export async function saveCenter(cmd:ReturnType<typeof centerCommand>,actor:Actor) {
  await ensureCenterSchema();
  const {id,branch}=cmd, sql=accountSql(), data=JSON.stringify(cmd);
  const q=[sql`select pg_advisory_xact_lock(hashtext(${branch}))`];
  if(cmd.action==="create") q.push(sql`insert into accessory_branches(name) values(${branch}) on conflict do nothing`);
  if (cmd.action === "archive" || cmd.action === "rename") {
    const replay = await sql`select 1 from center_commands where id=${id} and actor_id=${actor.id} and data=${data}::jsonb`;
    if (replay.length) return;
    q.push(sql`select name from accessory_branches where name=${branch}
      or name=${cmd.action === "archive" ? cmd.destination : null} order by name for update`);
  }
  q.push(sql`select tidigo_center_assert(exists(select 1 from accessory_branches where name=${branch} and not archived) and
    (${isStaff(actor)} or tidigo_coach_center(${actor.id},${branch})),'CENTER_ACCESS')`,
    sql`insert into center_commands(id,branch,actor_id,actor_name,data) values(${id},${branch},${actor.id},${actor.name},${data}::jsonb)`);
  if (cmd.action === "rename") {
    q.push(sql`select tidigo_center_assert(not exists(select 1 from accessory_branches where name<>${branch}
      and not archived and (upper(name)=upper(${cmd.label}) or upper(display_name)=upper(${cmd.label}))),'CENTER_NAME')`,
      sql`update accessory_branches set display_name=${cmd.label} where name=${branch}`);
  }
  if (cmd.action === "archive") {
    q.push(sql`select tidigo_center_assert(not exists(select 1 from printing_boards where branch=${branch}
      and (jsonb_array_length(data->'jobs')>0 or exists(
        select 1 from jsonb_array_elements(data->'school'->'works') item where item->>'stage'<>'delivered'
      ))),'CENTER_PRINTING')`);
    q.push(sql`select tidigo_center_assert(not exists(select 1 from center_openings where branch=${branch} and
      (exists(select 1 from jsonb_array_elements(data->'spools') spool where not (spool ? 'deleted'))
       or (not applied and jsonb_array_length(data->'accessories')>0)))
      and not exists(select 1 from center_spools where branch=${branch})
      and not exists(select 1 from accessory_balances where branch=${branch} and quantity<>0)
      and not exists(select 1 from center_products where branch=${branch} and quantity<>0)
      and not exists(select 1 from center_coaches where branch=${branch})
      and not exists(select 1 from center_counts c join center_commands m on m.id=c.id where m.branch=${branch} and c.state='PENDING'),
      'CENTER_IN_USE')`);
    if (cmd.destination) {
      q.push(sql`select tidigo_center_assert(exists(select 1 from accessory_branches where name=${cmd.destination} and not archived),'CENTER_TARGET')`,
        sql`update accessory_needs set branch=${cmd.destination} where branch=${branch} and
          (stage='SENT' or (${cmd.moveOpen===true} and stage<>'REJECTED')) and received<quantity`);
    }
    q.push(sql`select tidigo_center_assert(not exists(select 1 from accessory_needs where branch=${branch}
      and stage<>'REJECTED' and received<quantity),'CENTER_PENDING')`,
      sql`update accessory_branches set archived=true where name=${branch}`);
  }
  if (cmd.action==="manageItem") {
    q.push(sql`select tidigo_manage_center_item(${id})`);
    // Kebutuhan kelas mengikuti nama barang yang diganti, dan dilepas saat barang dihapus.
    if (cmd.kind==="accessory" && cmd.previous && cmd.previous.key!==cmd.label.toLowerCase()
      && !["Ring Besi","Ring 3D"].includes(needLabel(cmd.previous.key))) {
      const oldKey=cmd.previous.key, newKey=cmd.label.toLowerCase();
      q.push(sql`delete from center_needs where branch=${branch} and kind='accessory' and item_key=${oldKey}
          and (${cmd.mode}='remove' or exists(select 1 from center_needs where branch=${branch} and kind='accessory' and item_key=${newKey}))`,
        sql`update center_needs set item_key=${newKey},label=${cmd.label} where branch=${branch} and kind='accessory' and item_key=${oldKey}`);
    }
  }
  if (cmd.action==="need") {
    const itemKey=cmd.label.toLowerCase();
    q.push(cmd.remove ? sql`delete from center_needs where branch=${branch} and kind=${cmd.kind} and item_key=${itemKey}`
      : sql`insert into center_needs(branch,kind,item_key,label,workshop,regular)
        values(${branch},${cmd.kind},${itemKey},${cmd.label},${cmd.workshop}::int,${cmd.regular}::int)
        on conflict(branch,kind,item_key) do update set label=excluded.label,workshop=excluded.workshop,regular=excluded.regular`);
  }
  if(cmd.action==="recap") q.push(sql`select tidigo_weekly_recap(${id})`);
  // Coach wajib scan: kode dari label harus cocok dengan gulungannya.
  if(cmd.action==="spool" && !isStaff(actor)) q.push(sql`select tidigo_center_assert(tidigo_spool_code(${branch},${cmd.row}::int)=${cmd.code ?? ""},'CENTER_SCAN')`);
  if(cmd.action==="spool" && cmd.printerId) q.push(sql`select tidigo_center_assert(tidigo_center_printer(${branch},${cmd.printerId}),'CARE_PRINTER')`,
    sql`select tidigo_center_assert(not tidigo_printer_blocked(${branch},${cmd.printerId}),'PRINTER_BLOCKED')`);
  if(cmd.action==="spool") q.push(sql`select tidigo_use_spool(${id})`);
  if(cmd.action==="low") q.push(cmd.active ? sql`with saved as (insert into center_low_reports(branch,item_key,actor_name)
      select distinct branch,tidigo_need_key(item_key),${actor.name} from accessory_balances where branch=${branch} and tidigo_need_key(item_key)=${cmd.key} and not archived
      on conflict(branch,item_key) do update set actor_name=excluded.actor_name,at=clock_timestamp() returning 1)
      select tidigo_center_assert(exists(select 1 from saved),'ACCESSORY_UNKNOWN_ITEM')`
    : sql`delete from center_low_reports where branch=${branch} and item_key=${cmd.key}`);
  if(cmd.action==="use") q.push(sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload) values(${id},${branch},${actor.id},${actor.name},${data}::jsonb)`,
    sql`select tidigo_accessory_post(${id},${branch},${cmd.label},${cmd.reason},${cmd.quantity},${cmd.note},null,null)`);
  if (cmd.action === "filamentOpening") {
    q.push(sql`insert into center_openings(branch,command_id,data,applied)
      values(${branch},${id},${JSON.stringify(cmd.data)}::jsonb,false)`);
  }
  if (cmd.action === "snapshot") {
    // A matching workbook may complete a manual filament count later. Preserve source-row links.
    q.push(sql`with saved as (
      insert into center_openings(branch,command_id,data,applied)
      values(${branch},${id},${JSON.stringify(cmd.data)}::jsonb,false)
      on conflict (branch) do update set data=excluded.data, command_id=excluded.command_id
      where not center_openings.applied and center_openings.data->'accessories'='[]'::jsonb
        and center_openings.data->>'day'=excluded.data->>'day'
        and center_openings.data->'spools'=excluded.data->'spools'
      returning branch)
      select tidigo_center_assert(exists(select 1 from saved),'CENTER_SNAPSHOT_EXISTS')`);
  }
  if(cmd.action==="opening") {
    q.push(sql`select tidigo_center_assert(exists(select 1 from center_openings where branch=${branch} and not applied and
      (select array_agg(x->>'label' order by x->>'label') from jsonb_array_elements(data->'accessories') x)=
      (select array_agg(x->>'label' order by x->>'label') from jsonb_array_elements(${JSON.stringify(cmd.items)}::jsonb) x)),'CENTER_OPENING')`,
      sql`insert into accessory_commands(id,branch,actor_id,actor_name,payload) values(${id},${branch},${actor.id},${actor.name},jsonb_build_object('kind','setup','report','{"longCount":null,"shortCount":null,"note":""}'::jsonb))`);
    for(const item of cmd.items) q.push(sql`select tidigo_accessory_post(${id},${branch},${item.label},'OPEN',${item.quantity},'Saldo fisik. Kiriman sebelum opname sudah termasuk.',null,null)`);
    q.push(sql`update center_openings set applied=true where branch=${branch}`);
  }
  if(cmd.action==="link") q.push(sql`select tidigo_center_assert(${cmd.row}::int is null or exists(select 1 from center_openings where branch=${branch} and jsonb_array_length(data->'spools')>=${cmd.row}::int and not ((data->'spools'->(${cmd.row}::int-1)) ? 'deleted')),'CENTER_SOURCE')`,
    sql`with linked as (insert into center_spools(branch,item_id,source_row) select ${branch},id,${cmd.row}::int from inventory_items where upper(code)=${cmd.code} returning item_id)
    select tidigo_center_assert(exists(select 1 from linked),'CENTER_BARCODE')`);
  if(cmd.action==="count") {
    if(cmd.kind==="accessory") q.push(sql`insert into center_counts(id,kind,item_key,label,book,physical)
      select ${id},'accessory',item_key,label,quantity,${cmd.physical} from accessory_balances
      where branch=${branch} and item_key=${cmd.key} and quantity=${cmd.book} for share`);
    else if(cmd.kind==="product") q.push(sql`insert into center_counts(id,kind,item_key,label,book,physical)
      select ${id},'product',item_key,label,quantity,${cmd.physical} from center_products
      where branch=${branch} and item_key=${cmd.key} and quantity=${cmd.book} for share`);
    else q.push(sql`insert into center_counts(id,kind,item_key,label,book,physical)
      select ${id},'filament',i.id::text,concat(i.code,' · ',i.color),i.remaining_grams,${cmd.physical} from center_spools s join inventory_items i on i.id=s.item_id
      where s.branch=${branch} and i.id=${cmd.key} and i.remaining_grams=${cmd.book} and i.status not in ('IN_USE','NEEDS_WEIGHING') for share of i`);
    q.push(sql`select tidigo_center_assert(exists(select 1 from center_counts where id=${id}),'CENTER_STALE')`);
  }
  if(cmd.action==="review") q.push(sql`select tidigo_review_count(${id},${cmd.countId},${branch},${cmd.approve})`);
  if(cmd.action==="product") q.push(sql`select tidigo_post_product(${id},${branch},${cmd.label},${cmd.reason},${cmd.quantity},${actor.name},${cmd.note})`);
  try {await sql.transaction(q);}
  catch(err) {
    if((err as {code?:string}).code==="23505") {
      const prior=await sql`select actor_id=${actor.id}::uuid and data=${data}::jsonb same from center_commands where id=${id}`;
      if(prior[0]?.same) return;
      throw new AccessoryError(409,"Saldo awal, baris opname, atau barcode ini sudah terdaftar. Muat ulang data.");
    }
    throw err;
  }
}
