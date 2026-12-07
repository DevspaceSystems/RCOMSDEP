# RCOMSDEP — Next.js + Supabase workspace

Production app lives at the repository root. The original PHP + Express/MySQL app is preserved
under `legacy/` as reference and is **not** part of the build.

## URLs / ports

- **App (dev):** http://localhost:3000 — `npm run dev` (Next.js 16 App Router).
  - Pages: `/` (dashboard), `/login`, `/memos`, `/memos/new`, `/memos/[id]`, `/approvals`,
    `/projects`, `/projects/[id]` (Kanban), `/admin`, `/notifications`, `/search`,
    `/departments/[code]`.
  - Phase-2 implemented (CRUD + status workflow): `/helpdesk`, `/petty-cash`, `/stores`,
    `/procurement`, `/correspondence`, `/leave`, `/documents`, `/staff-hub`, `/appraisals`, `/management`.
  - Phase-2 schema in `supabase/migrations/20261203020000_phase2.sql`; `npm run seed:phase2`.
- **API route:** `POST /api/projects/move` (authenticated Kanban move).
- **Supabase:** hosted project; credentials in `.env.local` (not committed).

## Structure

- `app/` — App Router. `app/(app)/` is the authenticated shell; server actions sit next to pages.
- `components/` — app shell, Kanban board (client), icons, UI primitives, login form, phase-2 notice.
- `lib/auth.ts` — session → profile + roles + permission strings; `requireUser`, `hasPermission`,
  `globalScope`.
- `lib/data.ts` — scoped reads for memos, approvals list, projects/boards, dashboard, search,
  notifications; `scopedDepartmentIds`.
- `lib/workflow.ts` — approver resolution (manager, HOD, role, delegate), start/act workflow,
  notifications, audit, `syncRecordStatus`.
- `lib/supabase/` — `server.ts` (SSR client), `admin.ts` (service role), `config.ts`.
- `lib/nav.ts`, `components/app-shell.tsx` — sidebar/topbar and role-filtered navigation.
- `supabase/migrations/20261203000000_core.sql` — schema, helper functions, triggers, RLS.
- `supabase/migrations/20261203020000_phase2.sql` — phase-2 schema + RLS.
- `scripts/seed.mjs` — synthetic departments, roles, users, workflows, memos, projects.
- `scripts/seed-phase2.mjs` — synthetic phase-2 data (`npm run seed:phase2`).
- `proxy.ts` — Next 16 proxy (session refresh + redirect to `/login`). Do **not** add
  `middleware.ts`; Next 16 uses `proxy.ts`.
- `legacy/` — old PHP frontend (`legacy/index.php`, `legacy/pages/`) and Express API
  (`legacy/backend/`), including the old migrations/seed and its tests.

## How to run

Quick start: `start-stack.cmd` (wrapper for `start-stack.ps1`), or manually:

```powershell
npm install
Copy-Item .env.example .env.local   # then fill in the Supabase keys
npm run seed                        # after applying the migration
npm run dev
```

Supabase setup:

1. Create a Supabase project.
2. Run `supabase/migrations/20261203000000_core.sql` in the SQL editor.
   (Then `supabase/migrations/20261203020000_phase2.sql` for phase-2 modules.)
3. Put the project URL, anon key and service-role key in `.env.local`.
4. `npm run seed` (idempotent for organisation data; sample records only when tables are empty).
   Then `npm run seed:phase2` for phase-2 synthetic data.

If `.env.local` is missing, the login page shows the setup checklist instead of the form.

## Synthetic test accounts (all: `Password123!`)

`employee_mining_01@rcs.example`, `employee_mining_02@rcs.example`, `hod_mining@rcs.example`,
`hod_reclaim@rcs.example`, `employee_reclaim_01@rcs.example`, `finance_officer@rcs.example`,
`admin_officer@rcs.example`, `stores_officer@rcs.example`, `sysadmin@rcs.example`,
`hr_officer@rcs.example`, `it_officer@rcs.example`, `procurement_officer@rcs.example`,
`front_desk@rcs.example`, `management_viewer@rcs.example`.

Seeded state leaves a pending HOD approval (general memo) and a Finance-stage purchase memo.

## Checks

```powershell
npm run typecheck
npm run build
```

Legacy backend tests (reference only): `cd legacy\backend; node --test tests`.

## Notes

- Authorization is enforced in server code (profile + `user_roles` + `role_permissions` + department
  scope) before using the service-role client. RLS is defense-in-depth for direct client access.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser or prefix it with `NEXT_PUBLIC_`.
- Workflow `request_type` values are lowercase (`general`, `purchase`, `technical`, `announcement`,
  `petty cash`). Reference numbers come from `public.next_reference(type)` as `PREFIX-YYYY-0001`.
- User ids are Supabase UUIDs; departments/roles/projects keep serial integer ids.
- Do not add real employee data or policy values; seed data is synthetic.
- Vercel: import the repo root, add the three env vars, deploy. Set the Supabase Site URL to the
  deployment domain.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
