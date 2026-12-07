# RCOMSDEP — Digital Workspace

A records, communications and operations workspace built with **Next.js 16 (App Router)** and
**Supabase** (Postgres, Auth, Row Level Security). It replaces the original PHP + Express/MySQL
implementation, which is preserved under [`legacy/`](./legacy) for reference.

- **Frontend + server actions:** Next.js at the repository root
- **Data, auth and security:** Supabase
- **Deploy target:** Vercel

---

## What is implemented (phase 1)

| Module | Status | Notes |
| --- | --- | --- |
| Authentication | Done | Supabase email/password, session refresh in `proxy.ts` |
| Dashboard | Done | Greeting, activity counts, pending approvals, recent memos, projects, notifications |
| Memos | Done | Draft → submit → approval trail; type-routed workflows; returned memos resubmit |
| Approvals | Done | Inbox, approve / return / reject with comments, delegation-aware resolution |
| Projects / Kanban | Done | Boards, drag-and-drop persistence, task CRUD, duplicate, project settings |
| Administration | Done | Directory, add user (Supabase Admin API), departments, roles and permission counts |
| Notifications | Done | Per-user list, mark one/all read, deep links |
| Global search | Done | Permission-filtered memos, projects, tasks and people |
| Petty cash, Stores, Procurement, Correspondence, Helpdesk, Leave, Documents, Staff Hub, Appraisals, Management reports | Phase 2 | Routes render a “phase 2” notice instead of a 404 |

The navigation shows phase-2 modules with a **Soon** badge and no active link. Direct visits to their
old URLs (`/leave`, `/staff-hub`, `/documents`, …) show a placeholder page.

---

## Prerequisites

- Node.js 20.12+ (uses `process.loadEnvFile`)
- A Supabase project — [supabase.com](https://supabase.com) → **New project**
- Optional: Vercel account for deployment

No Supabase CLI or Docker is required; the migration is applied through the Supabase SQL editor.

---

## 1. Create the Supabase project

1. Create the project and wait for provisioning.
2. Open **Project Settings → API Keys** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **public client key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`. On newer projects this is the
     **Publishable key** (`sb_publishable_…`); set `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` instead —
     both names are accepted.
   - **secret key** → `SUPABASE_SERVICE_ROLE_KEY` (server only — never expose it). Legacy projects
     call it `service_role`; newer ones show `sb_secret_…`. `SUPABASE_SECRET_KEY` is also accepted.

## 2. Apply the database migration

Open **SQL Editor → New query**, paste the full contents of
[`supabase/migrations/20261203000000_core.sql`](./supabase/migrations/20261203000000_core.sql), and run it.

The migration creates:

- `departments`, `profiles` (linked to `auth.users`), `roles`, `permissions`, `role_permissions`,
  `user_roles`, `delegations`
- workflow definitions / instances / actions
- memos, recipients and attachments
- projects and project tasks
- notifications, audit events, reference data and reference sequences
- helper functions (`has_permission`, `has_role`, `department_scope`, `next_reference`, …),
  the `auth.users` → `profiles` trigger, and Row Level Security policies

## 3. Configure environment variables

```powershell
Copy-Item .env.example .env.local
# (or just create a plain .env; both are loaded, .env.local wins)
```

Then edit `.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR-ANON-KEY
# or: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR-KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR-SERVICE-ROLE-KEY
# or: SUPABASE_SECRET_KEY=sb_secret_YOUR-KEY
```

`.env.local` is git-ignored. The service-role key is only used in server code, after the caller has
been authenticated and authorized by `lib/auth.ts`.

## 4. Seed synthetic demo data

```powershell
npm install
npm run seed
```

The seed script is idempotent for the organisation: departments, roles, permissions, demo users,
workflow definitions and reference data are upserted. Sample memos and projects are only created
when those tables are empty.

It creates 9 departments, 11 roles, and 14 synthetic users. Demo accounts (all use
`Password123!`):

| Account | Role |
| --- | --- |
| `sysadmin@rcs.example` | System Administrator |
| `admin_officer@rcs.example` | Admin (Administration) |
| `employee_mining_01@rcs.example` | Employee (Mining) |
| `employee_mining_02@rcs.example` | Employee (Mining), delegate for HOD Mining |
| `hod_mining@rcs.example` | HOD (Mining) |
| `hod_reclaim@rcs.example` | HOD (Reclamation) |
| `finance_officer@rcs.example` | Finance |
| `it_officer@rcs.example` | IT Support |
| `front_desk@rcs.example` | Front Desk |
| `procurement_officer@rcs.example` | Procurement |
| `stores_officer@rcs.example` | Stores |
| `hr_officer@rcs.example` | HR |
| `management_viewer@rcs.example` | Management |
| `employee_reclaim_01@rcs.example` | Employee (Reclamation) |

The seed leaves a pending HOD memo approval and a Finance-stage purchase memo so the approvals
inbox is populated on first sign-in.

## 5. Run locally

```powershell
npm run dev
```

Open <http://localhost:3000>. Useful scripts:

```powershell
npm run dev        # Next dev server (port 3000)
npm run build      # Production build
npm run start      # Serve the production build
npm run typecheck  # tsc --noEmit
npm run seed       # Seed synthetic Supabase data
```

---

## Deploy to Vercel

1. Push the repository (root = Next app) to GitHub/GitLab/Bitbucket.
2. In Vercel, **Add New → Project** and import the repository. Framework preset: **Next.js**.
   Build command `npm run build`, output is handled automatically.
3. Add the three environment variables from step 3 to **Production**, **Preview** and **Development**.
4. Deploy. Then open the deployment URL and sign in with a demo account.

Notes:

- The app is fully server-rendered/streamed; no separate API server is needed.
- The service-role key must stay server-side. Do not prefix it with `NEXT_PUBLIC_`.
- Supabase Auth → **URL Configuration** should list your Vercel domain as the Site URL.

---

## Architecture

```
app/
  (app)/                 authenticated shell + pages
    page.tsx             dashboard
    memos/               list, new, detail, server actions
    approvals/           inbox + decisions
    projects/            list, Kanban board, task/project actions
    admin/               directory, users, departments, roles
    notifications/       list + mark-read actions
    search/              permission-filtered global search
    <phase-2 modules>/   “coming in phase 2” placeholders
  api/projects/move/     authenticated Kanban move endpoint
  login/                 sign-in page + server action
  auth/signout/          POST sign-out route
components/              app shell, Kanban board, icons, UI primitives
lib/
  auth.ts                current user, roles, permissions, department scope
  data.ts                scoped queries (memos, projects, dashboard, search, notifications)
  workflow.ts            workflow engine, approval inbox, audit + notifications
  supabase/              browser/server/admin clients
supabase/migrations/     core Postgres schema, RLS, functions
scripts/seed.mjs         synthetic demo seed
legacy/                  original PHP frontend + Express/MySQL backend
proxy.ts                 Next 16 proxy (session refresh + route protection)
```

**Authorization model.** Server code resolves the Supabase session, loads the user’s profile, role
grants and permission strings, then applies department scope before querying with the service-role
client. RLS on every table is the defense-in-depth layer for any direct anon/authenticated access.
Workflow approval decisions additionally verify that the action is assigned to the acting user.

**Workflows.** Definitions live in `workflow_definitions` (`module`, `request_type`, ordered
`stages`). Approvers are resolved from: direct user, role, line manager, department head,
manager-or-HOD, delegate-of, department, or department+role. Delegations are honoured while active,
and the initiator can never approve their own request.

---

## Legacy application

The previous PHP frontend and Express/MySQL API were moved to `legacy/`:

- `legacy/index.php`, `legacy/pages/`, `legacy/inc/` — PHP UI
- `legacy/backend/` — Express API, old migrations and seed
- `legacy/start-stack.ps1` — old local stack launcher (MySQL + Apache + Node API)

The Next app does not read MySQL and does not call the legacy API. `tsconfig.json` excludes
`legacy/`, so it is reference material only and is not part of the Vercel build.

---

## Test data and safety

- All people, memos, projects and tasks are **synthetic demonstration data**.
- No real employee records, payroll data or production credentials are included.
- No SSO/federation, email delivery or external storage is configured.
