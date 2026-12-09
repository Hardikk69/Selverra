-- Salvera CRM database. Run in Supabase -> SQL Editor -> New query -> Run.
-- Safe to run again: it only creates what is missing.
--
-- Only the server touches these tables, with the service_role key (server/db.ts). Row level security
-- is on with no policies, so the public anon key reads and writes nothing.
-- Every table has an `extra` jsonb column: fields the app adds later land there until they get a column.

-- The first key-value table: held only a test sign-in.
drop table if exists public.kv;

-- ---------- Staff and sign-in ----------

-- Staff accounts. The owner is not here: the owner signs in with ADMIN_EMAIL / ADMIN_PASSWORD.
create table if not exists public.staff (
  id          text primary key,
  name        text not null,
  email       text not null unique,
  phone       text,
  role        text not null check (role in ('owner', 'manager', 'sales', 'bdm')),
  campaigns   text[],                 -- Meta campaign ids this person may see
  active      boolean not null,
  must_change boolean not null,       -- ask for a new password at next sign-in
  salt        text not null,
  hash        text not null,          -- PBKDF2-SHA256 of the password, never the password
  ver         integer not null,       -- bumped on a password change: older sessions stop working
  created_at  timestamptz,
  last_login  timestamptz,
  extra       jsonb
);

create table if not exists public.sessions (
  token_hash text primary key,        -- SHA-256 of the sign-in cookie, never the cookie itself
  user_id    text not null,           -- staff.id, or 'owner'
  ver        integer not null,
  expires_at timestamptz not null
);

-- Wrong-password counter: 8 wrong tries lock an email for 15 minutes.
create table if not exists public.login_failures (
  email      text primary key,
  count      integer not null,
  expires_at timestamptz not null
);

-- ---------- Leads ----------

-- Leads added by hand, imported, walk-ins and event guests. Meta leads are in meta_leads / meta_conversations.
create table if not exists public.manual_leads (
  id         text primary key,
  name       text,
  meta_name  text,
  phone      text,
  email      text,
  source     text,
  campaign   text,
  adset      text,
  collection text,
  stage      text,
  status     text,
  rep        text,
  created    timestamptz,
  answers    jsonb,
  thread     jsonb,
  extra      jsonb
);

-- What the team did with each lead, whatever its source: stage, salesperson, visit, contact edits.
create table if not exists public.crm_leads (
  id                  text primary key,  -- meta_leads.id, meta_conversations.key or manual_leads.id
  stage               text,
  rep                 text,              -- salesperson's name
  status              text,
  collection          text,
  category            text,              -- Regular, HNI, Ultra HNI
  event_id            text,              -- the event they came through
  ref_by              text,
  contacted_at        timestamptz,       -- first call or message
  assigned_at         timestamptz,
  auto                boolean,           -- assigned by the rotation
  visit_at            text,              -- booked store visit, store local time 'YYYY-MM-DDTHH:MM'
  visit_confirmed     boolean,
  visit_arrived       timestamptz,
  visit_no_show       boolean,
  visit_consultant    text,
  visit_outcome       text,
  contact_name        text,              -- typed in by hand; overrides what Meta sent
  contact_phone       text,
  contact_alt         text,
  contact_email       text,
  contact_city        text,
  contact_birthday    text,
  contact_anniversary text,
  contact_address     text,
  extra               jsonb
);
create index if not exists crm_leads_rep on public.crm_leads (rep);
create index if not exists crm_leads_stage on public.crm_leads (stage);

create table if not exists public.lead_notes (
  lead_id  text not null references public.crm_leads (id) on delete cascade,
  position integer not null,           -- 0 = newest
  at       timestamptz,
  who      text,
  text     text,
  extra    jsonb,
  primary key (lead_id, position)
);

-- Each lead's timeline: stage moves, assignments, calls, visits, purchases.
create table if not exists public.lead_log (
  lead_id  text not null references public.crm_leads (id) on delete cascade,
  position integer not null,           -- 0 = oldest
  at       timestamptz,
  who      text,
  kind     text,
  text     text,
  extra    jsonb,
  primary key (lead_id, position)
);

create table if not exists public.lead_purchases (
  lead_id  text not null references public.crm_leads (id) on delete cascade,
  position integer not null,           -- 0 = first purchase
  items    text,
  weight   text,
  amount   numeric,                    -- rupees
  bill     text,
  at       timestamptz,
  source   text,                       -- Event, Walk-in, Reference, Repeat, or the lead's own source
  event_id text,
  ref_by   text,
  by       text,                       -- who recorded it
  extra    jsonb,
  primary key (lead_id, position)
);

create table if not exists public.tasks (
  id      text primary key,
  type    text,
  title   text,
  lead    text,                        -- lead's name when the task was made
  lead_id text,
  context text,
  rep     text,                        -- whose task: a name, or 'BDM' for every BDM
  done    boolean,
  date    text,                        -- 'YYYY-MM-DD', store local
  at      text,                        -- 'HH:MM', store local
  urgent  boolean,
  auto    text,                        -- the automatic rule that made it
  extra   jsonb
);
create index if not exists tasks_rep on public.tasks (rep);
create index if not exists tasks_lead on public.tasks (lead_id);

-- ---------- Events ----------

create table if not exists public.events (
  id          text primary key,
  name        text,
  date        date,
  host        text,
  venue       text,
  notes       text,
  shared_with text[],                  -- managers who may see it
  came        text[],                  -- lead ids checked in
  walk_ins    integer,
  by          text,
  at          timestamptz,
  extra       jsonb
);

create table if not exists public.event_expenses (
  event_id text not null references public.events (id) on delete cascade,
  position integer not null,
  label    text,
  is_on    boolean,
  amount   numeric,
  note     text,
  extra    jsonb,
  primary key (event_id, position)
);

-- ---------- Sales modules ----------

create table if not exists public.catalogue (
  id           text primary key,
  position     integer,
  sku          text,
  name         text,
  collection   text,
  category     text,
  metal        text,
  weight       text,
  approx_price numeric,
  tagline      text,
  accent       text,
  extra        jsonb
);

-- Occasions, budget and wishlist per lead.
create table if not exists public.lead_profiles (
  lead_id      text primary key,
  birthday     text,
  anniversary  text,
  wedding_date text,
  occasion     text,
  budget       text,
  metal        text,
  wishlist     jsonb,
  total_spend  numeric,
  referrals    numeric,
  extra        jsonb
);

create table if not exists public.estimates (
  id             text primary key,
  lead_id        text,
  item           text,
  metal          text,
  weight_grams   numeric,
  rate_per_gram  numeric,
  making_charges numeric,
  gst_pct        numeric,
  total          numeric,
  created_at     timestamptz,
  extra          jsonb
);

create table if not exists public.custom_orders (
  id         text primary key,
  lead_id    text,
  title      text,
  stage      text,
  due_date   text,
  advance    numeric,
  total      numeric,
  notes      text,
  created_at timestamptz,
  extra      jsonb
);

-- Repairs, old-gold exchanges and savings schemes.
create table if not exists public.services (
  id         text primary key,
  lead_id    text,
  kind       text,
  title      text,
  amount     numeric,
  status     text,
  due        text,
  created_at timestamptz,
  extra      jsonb
);

create table if not exists public.activity_log (
  id        text primary key,
  lead_id   text,
  lead_name text,
  at        timestamptz,
  actor     text,
  type      text,
  summary   text,
  detail    text,
  extra     jsonb
);
create index if not exists activity_log_lead on public.activity_log (lead_id);

create table if not exists public.reengage_batches (
  id         text primary key,
  name       text,
  occasion   text,
  count      numeric,
  created_at timestamptz,
  template   text,
  extra      jsonb
);

create table if not exists public.teams (
  id         text primary key,
  position   integer,
  name       text,
  blurb      text,
  base_role  text,
  reports_to text,
  members    jsonb,
  built_in   boolean,
  extra      jsonb
);

create table if not exists public.collections (
  name     text primary key,
  position integer,
  team     text,
  words    text,                       -- comma-separated match words
  is_on    boolean,
  extra    jsonb
);

-- Backups, exports and imports, newest first.
create table if not exists public.backup_history (
  position integer primary key,        -- 0 = newest
  what     text,
  detail   text,
  ok       boolean,
  at       timestamptz,
  by       text,
  extra    jsonb
);

-- Settings, one row each: crm.assign, crm.auto, crm.access, crm.sheet, modules.pipeline,
-- modules.rates, meta_pull.account, meta_pull.pages, meta_pull.warnings, meta.hook, sheet.nightly.
create table if not exists public.settings (
  key   text primary key,
  value jsonb
);

-- ---------- Meta (Facebook / Instagram), refreshed every 10 minutes ----------

create table if not exists public.meta_campaigns (
  id               text primary key,
  name             text,
  objective        text,
  effective_status text,
  start_time       timestamptz,
  insights         jsonb,
  extra            jsonb
);

create table if not exists public.meta_adsets (
  id               text primary key,
  campaign_id      text,
  name             text,
  effective_status text,
  daily_budget     text,
  lifetime_budget  text,
  destination_type text,
  start_time       timestamptz,
  targeting        jsonb,
  insights         jsonb,
  extra            jsonb
);

create table if not exists public.meta_ads (
  id               text primary key,
  adset_id         text,
  campaign_id      text,
  name             text,
  effective_status text,
  creative         jsonb,
  insights         jsonb,
  extra            jsonb
);

create table if not exists public.meta_forms (
  id          text primary key,
  name        text,
  status      text,
  leads_count numeric,
  page        text,
  extra       jsonb
);

-- Lead form submissions.
create table if not exists public.meta_leads (
  id            text primary key,
  created_time  timestamptz,
  campaign_name text,
  adset_id      text,
  adset_name    text,
  ad_name       text,
  platform      text,
  form          jsonb,
  field_data    jsonb,                 -- the form's answers: name, phone, email, questions
  extra         jsonb
);
create index if not exists meta_leads_created on public.meta_leads (created_time);

-- Messenger and Instagram DMs and comments, one row per person per source.
create table if not exists public.meta_conversations (
  key          text primary key,       -- 'source|id'
  id           text,
  source       text,
  name         text,
  psid         text,
  link         text,
  post         text,
  created_time timestamptz,            -- their first message
  thread       jsonb,                  -- every message, oldest first
  extra        jsonb
);

-- AI genuineness score per lead.
create table if not exists public.lead_scores (
  lead_id  text primary key,
  score    numeric,
  label    text,
  parts    jsonb,
  red_flag boolean,
  reasons  jsonb,
  hash     text,                       -- of what was scored: a lead is scored again only when it changes
  extra    jsonb
);

-- A lead's number, shown as SLN-0001. Postgres hands the numbers out, so a Meta lead and a lead
-- typed in by hand can never get the same one, even when both arrive in the same second.
create table if not exists public.lead_numbers (
  lead_id    text primary key,
  no         bigint generated by default as identity unique,
  created_at timestamptz not null default now()
);

-- ---------- Access ----------

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Optional: clear expired sign-ins nightly. Enable pg_cron first (Database -> Extensions).
-- select cron.schedule('sweep-sessions', '0 3 * * *',
--   $$delete from public.sessions where expires_at < now(); delete from public.login_failures where expires_at < now()$$);
