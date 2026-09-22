# DoctorFPL

FPL content and tools site — fixtures, stats, leaks, expert picks, and a full team planner — in English and Arabic.

## Stack

- **Next.js 15** (App Router, SSR/ISR)
- **TypeScript**
- **Tailwind CSS v4** (CSS-first — no `tailwind.config.ts`; tokens live in `src/app/globals.css`)
- **Prisma + PostgreSQL** (Neon)
- **Auth.js** (email + password, Google, Facebook)
- **Redis** (Upstash) — live cache + notification queue
- **Vercel** — hosting

## Prerequisites

- Node.js **20 or newer**
- npm

## Local setup

```bash
git clone <repo-url>
cd <repo-folder>
npm install
```

Create your local environment file and fill in the values:

```bash
cp .env.example .env.local        # macOS / Linux
copy .env.example .env.local      # Windows
```

Start the dev server:

```bash
npm run dev
```

The app runs at **http://localhost:3000**.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start the dev server at http://localhost:3000 |
| `npm run build` | Create an optimized production build |
| `npm run start` | Serve the production build (run `build` first) |
| `npm run typecheck` | Type-check with `tsc --noEmit` (no build output) |

> **Build note:** running `npm run dev` wipes the production build inside `.next`. If `npm run start` reports *"Could not find a production build"*, run `npm run build` again. If a build ever fails with `PageNotFoundError: Cannot find module for page: /_document`, delete `.next` and rebuild — that error means stale or mixed dev/prod artifacts.

## Project structure

```
src/
  app/        Next.js App Router — routes, root layout, global styles
  lib/        Pure shared modules (planned: player-image resolver, planner rules engine)
docs/         Source of truth for every spec (see below)
public/       Static assets — fonts, images (created as needed)
```

Local AI-tooling config (`opencode.json`, `skills-lock.json`, `.agents/`) is also committed; `.opencode/` and `.cortexkit/` are local-only and ignored.

## Documentation

`docs/` is the source of truth. Read the relevant file before starting any session.

| File | Contents |
|---|---|
| `docs/01-prd.md` | Product requirements — the 15 features, palettes, localization, compliance, roadmap |
| `docs/02a-data-model.md` | Prisma schema (41 models), data flow, ad-slot placement maps |
| `docs/02b-api-contract.md` | Route Handlers, Server Actions, caching, sync jobs, auth flows |
| `docs/02c-player-card.md` | Shared PlayerCard spec — site component + social share image |

## Current status

Bootable Next.js shell only: layout, design tokens, and a placeholder page. **No database, auth, or features are wired yet.**
