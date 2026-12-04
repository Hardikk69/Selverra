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
Genuine / Doubtful / Not genuine, and reasons. Scores are kept in
`node_modules/.cache/lead-scores-2.json`; a lead is only sent again when its
details or messages change, so only new or changed leads cost a model call. It is a warning only: nothing moves stage on its own.
Check: `node --experimental-strip-types server/score.check.ts`.

Reps, tasks, visits, the team and stage changes have no Meta source and stay
empty until the CRM has a backend. `/api/meta` runs under `npm run dev` and
`npm run preview` only; a production host needs its own server for it.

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
| `#/tasks` | Tasks grouped overdue / today / later |
| `#/calendar` | Week and list view of what is booked |
| `#/sync` | Meta sync status, lead forms, sync history |
| `#/settings` | Teams, people, and what each role can do |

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

`src-old/` is the previous Meta-ads CRM build, kept for reference.
