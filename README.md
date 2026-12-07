# Selverra CRM

Leads CRM for Selverra Jewellers: Meta ad leads, a call-stage pipeline,
store visits and per-role dashboards. React 19 + Vite + Tailwind 4.

Built from the Selverra CRM design canvas (13 artboards).

## Live Meta data

Copy `.env.example` to `.env` and set `META_ACCESS_TOKEN` (optionally
`META_AD_ACCOUNT_ID`). On load the app calls `/api/meta`, a Vite server
middleware (`server/meta.ts`) that reads campaigns, ad sets, ads (this month's
insights), Pages, lead forms and leads from the Graph API. The token stays on
the server. `src/data/meta.ts` maps the result into the arrays in
`src/data/store.ts`. There is no sample data: without a token, or if Meta
returns an error, the screens are empty and an error banner shows.

## AI genuineness check

Set `OPENAI_API_KEY` in `.env` (optionally `OPENAI_MODEL`, default `gpt-5-mini`).
Every app load (and every import or added lead) sends all leads to `/api/score`
(`server/score.ts`), which asks the model how likely each lead is a real person
with a real enquiry (not whether they will buy) and returns a 0-100 score (intent 35 + contact 25 + identity 20 + clarity 20, capped at 15 on a red flag),
Genuine / Doubtful / Not genuine, and reasons. Scores are kept in the
`lead_scores` table; a lead is only sent again when its
details or messages change, so only new or changed leads cost a model call. It is a warning only: nothing moves stage on its own.
Check: `node --experimental-strip-types server/score.check.ts`.

## Database (Supabase)

Everything is in Supabase Postgres, one table per kind of record: staff, sessions,
leads and their notes, timeline and purchases, tasks, events, the sales modules,
settings, the Meta pull and AI scores. `supabase/schema.sql` creates them all
(run it in Supabase -> SQL Editor; safe to run again).

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Project Settings -> API) in
`.env` for `npm run dev`, and as Worker secrets for production
(`npx wrangler secret put SUPABASE_URL`, same for the key). The key bypasses row
level security: server only, never a `VITE_` variable. Dev and production share
the same tables.

`server/db.ts` maps the app's records to the tables and on each save writes only
the rows that changed. Check (offline, no database needed):
`node --experimental-strip-types server/db.check.ts`.

## CRM data (shared by the whole team)

Stages, owners, notes, calls, purchases, store visits, tasks, added leads and
settings (`server/crm.ts`) are served by the Worker as one document, assembled
from the tables above; under `npm run dev` a Vite middleware does the same.

- `GET /api/crm`: the document as the signed-in user may see it (own leads only
  on "Only their own", phones masked when switched off). Runs auto-assignment
  and the unassigned-lead alert first.
- `POST /api/crm` `{ ops: [...] }`: up to 500 edits. The same `applyOps`
  runs in the browser (instant) and on the server (final say), so permission
  rules and automatic tasks are one piece of code. A refused edit returns 403
  with the reason and the current document.
- `POST /api/sheet` (owner only): sends every tab to a Google Apps Script web
  app (`https://script.google.com/macros/s/.../exec`) that rewrites the sheet.
  Setup steps and the script are on Sync Data.

Automatic tasks (Tasks page rules): a call outcome or stage move makes the next
task; "No answer" walks Call 1, 2, 3 then No reply; a visit adds a confirm call
2 hours before; no-shows and "left without buying" get a next-day call; a sale
closes open tasks and books a thank-you call.

Lead assignment (Settings): turns (round robin over the pool, skipping paused
people and anyone at their daily cap, reassigning if not contacted in time) or
manual. Leads waiting past the alert time get a manager task and a dashboard
banner.

Access (Settings, Teams & access) is enforced on the server: each team's
`section.open`, `section.scope` and action switches decide pages, which leads
and tasks are sent, and which edits are allowed. Owners can do everything.

Check: `node --experimental-strip-types server/crm.check.ts`.

`/api/meta` runs under `npm run dev` and `npm run preview` only; a production
host needs its own server for it.

## Run

```bash
npm install
npm run dev     # dev server
npm run build   # typecheck + production build
```

## Screens

Routes are hash-based (`#/leads`), so no router dependency.

| Route | Screen |
| --- | --- |
| `#/dashboard` | Dashboard — switches by role (owner / manager / salesperson) |
| `#/leads` | Leads, list view with seven filters |
| `#/kanban` | Leads, kanban across the 11 stages |
| `#/lead` | Lead detail: source, form answers, history, stage change |
| `#/campaigns` | Campaign overview with spend, cost per lead, sales value |
| `#/campaign` | Campaign detail: ad sets and ads |
| `#/tasks` | Tasks grouped overdue / today / later, automatic task rules |
| `#/visits` | Store visits: confirm, check in, walk-ins, no-shows, outcome |
| `#/reports` | Funnel, lead volume, spend vs sales, salesperson leaderboard |
| `#/calendar` | Week and list view of what is booked |
| `#/events` | Events: spent vs business, guest list upload, check-ins, expenses, references |
| `#/sync` | Meta sync status, Google Sheets backup, sync history |
| `#/settings` | Teams, people, and what each role can do |

Roles: owner, manager, salesperson, BDM. A BDM sees every HNI / Ultra HNI lead plus their own,
and runs events; managers see only events shared with them.

Use the "Preview as" switch on the dashboard to change role. A salesperson
sees no campaigns or sync screen; a manager sees no sync screen.

## Layout

```
src/
  App.tsx            routes + role gating
  components/        Shell (nav rail), ui primitives, icons
  data/              types.ts (stages, roles), store.ts (app data), meta.ts (Meta loader)
  lib/format.ts      currency, number and bar-width helpers
  pages/             one file per screen
```

