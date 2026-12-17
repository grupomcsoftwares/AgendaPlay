# AgendaPlay

AgendaPlay helps barbershops manage bookings, walk-in queues, clients, payments, and customer loyalty.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/barber-app run electron:build:win` — build portable Windows ZIP
- `pnpm --filter @workspace/barber-app run electron:build:win:installer` — build Windows installer (requires Wine on Linux)
- `pnpm --filter @workspace/barber-app run electron:build:mac` — build macOS .dmg (needs macOS)
- `pnpm --filter @workspace/barber-app run electron:build:linux` — build Linux AppImage
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/barber-app` — barber management web app.
- `artifacts/agenda-tv` — Expo app for the live queue and mobile use.
- `artifacts/api-server` — authenticated API routes and service integrations.
- `lib/db/src/schema` — PostgreSQL schema source of truth.
- `lib/api-spec/openapi.yaml` — API contracts used to generate clients and schemas.
- `artifacts/api-server/src/lib/fiscalApi.ts` — FiscalAPI NFS-e provider integration.
- `artifacts/barber-app/src/components/FiscalSettingsCard.tsx` — per-shop fiscal setup and invoice history.

## Architecture decisions

- NFS-e uses a separate FiscalAPI company for each shop account; the A1 certificate and its password are relayed to FiscalAPI and are not stored in AgendaPlay.
- Fiscal invoice references are stable per appointment or walk-in queue entry to prevent duplicate issuance when completion requests retry.
- NFS-e is optional and disabled by default; the barber can keep using the app without fiscal setup or activation.
- Production NFS-e stays disabled until the shop completes homologation and explicitly activates production.
- The Windows desktop app is an Electron client for `https://agendaplay.net`; it requires internet access and uses the same online account and data.

## Product

AgendaPlay includes online appointments, barber queues, client management, loyalty points, and per-shop NFS-e configuration with automatic invoice requests after appointment or walk-in completion.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Configure `FISCALAPI_TEST_API_KEY` and `FISCALAPI_API_KEY` through Replit Secrets before using FiscalAPI. The test key handles municipality checks and homologation; the production key is needed for company and certificate setup and production invoices.
- Use accountant-confirmed tax codes, rates, DPS series, and next production number. The current client profile has no CPF/CNPJ, so NFS-e takers are sent as unidentified; verify local rules before enabling production.
- After adding DB schema, try the normal development push first. If Drizzle stops for an interactive named-schema conflict, use additive development SQL only; never force-push unrelated schema drift.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
