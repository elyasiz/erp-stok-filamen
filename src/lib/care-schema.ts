import type { accountSql } from "./audit-db";

type Sql = ReturnType<typeof accountSql>;

// Semua kejadian perawatan disimpan berurutan; keadaan printer dibaca dari catatan terakhirnya.
export const careTables = (sql: Sql) => [
  sql`create table if not exists care_events (
    id uuid primary key, branch text not null references accessory_branches, printer_id text not null default '', printer_name text not null default '',
    kind text not null check (kind in ('DONE','PROBLEM','RESOLVED')), task text not null default '', note text not null default '',
    done_at timestamptz not null, actor_id uuid not null, actor_name text not null, digest text not null, at timestamptz not null default clock_timestamp())`,
  sql`create index if not exists care_events_last on care_events(branch, printer_id, kind, task, done_at desc)`,
  sql`create table if not exists care_photos (event_id uuid primary key references care_events on delete cascade, jpeg bytea not null)`,
  sql`create table if not exists care_tools (
    branch text not null references accessory_branches, item text not null, state text not null check (state in ('OK','LOW','OUT')),
    actor_name text not null, at timestamptz not null default now(), primary key (branch, item))`,
  sql`create table if not exists care_intervals (task text primary key, every integer not null check (every between 1 and 730), actor_name text not null, at timestamptz not null default now())`,
  sql`create or replace function tidigo_printer_blocked(p_branch text, p_printer text) returns boolean language sql stable as $$
    select coalesce((select kind='PROBLEM' from care_events where branch=p_branch and printer_id=p_printer and kind in ('PROBLEM','RESOLVED') order by at desc limit 1),false) $$`,
  sql`create or replace function tidigo_center_printer(p_branch text, p_printer text) returns boolean language sql stable as $$
    select exists(select 1 from printing_boards b, jsonb_array_elements(b.data->'printers') p where b.branch=p_branch and p->>'id'=p_printer) $$`,
];
