<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# What this is

Utopía: multi-tenant SaaS to run a clothing store (inventory, pricing, sales,
instalments, consignment, expenses). Resold product: nothing hardcoded to one store.
Next.js 16 App Router + React 19 + TS 5 + Tailwind 4 + Supabase (Postgres + RLS).
Package manager **pnpm**. Windows host: only `rg` installed (no `bat`, `fd`, `sd`, `eza`, `jq`, `brew`).

This file is the single source of truth for every agent (Claude, Codex, Copilot).
Personal preferences live in provider memory, never here. `CLAUDE.md` is only `@AGENTS.md`.
Where docs disagree with code, code wins. Protocol: `docs/protocolo-agentes.md`.

# Commands

| Need | Command | Needs |
| --- | --- | --- |
| Dev server | `pnpm dev` | `.env.local` |
| Gate: typecheck + lint + unit | `pnpm gate` | — |
| Gate + `db reset` + `tests/db` + DOWN check | `pnpm gate:db` | Docker + `supabase start` + `.env.local` |
| Gate:db + build | `pnpm gate:full` | same as above |
| Unit tests (use while working) | `npx vitest run --exclude 'tests/db/**'` | — |
| Last definition of a SQL function | `pnpm sp:last <name>` | — |
| Pre-commit hook (once per clone) | `pnpm hooks:install` | — |
| E2E | `pnpm test:e2e` | dev server + DB |
| New customer | `pnpm provision-tenant` | `.env.local` |

Run `pnpm gate` (fast), `pnpm gate:db` (touching SQL) or `pnpm gate:full` (closing a slice). Report only `.gate/report.txt`. Exit code 2 means "not verified" (no Docker, Supabase stopped, DB suites skipped): report it as such, never as passing.

# Architecture (non-negotiable)

```
app/**               routes, pages, Server Actions   — no SQL
components/**        UI                               — no SQL
lib/<m>/dominio/     pure rules (no DAL/Next/Supabase)
lib/<m>/aplicacion/  use cases (DAL + dominio; server-only)
lib/dal/**           the ONLY place that queries Supabase
supabase/            migrations + stored procedures  — business invariants live here
```
Layers detail: `docs/capas.md`.

- **Tenant isolation is the one invariant.** Every domain table has `id_tenant`; RLS filters by JWT `tenant_id`, plus restrictive policies for revendedoras and per permission (a read from another module returns 0 rows, no error). The service-role key bypasses RLS: only `lib/dal/supabase*.ts`, `scripts/provision-tenant.mts`, `tests/db/`, `e2e/` may touch it.
- **Every `sp_*` checks `auth_tiene_permiso`**, as the OR of all its entry points:
  a new Action on one widens that OR. Detail: `supabase/README.md`.
- **Writes go through `sp_*` stored procedures** called from `lib/dal`. A
  multi-table write assembled in TypeScript breaks between two awaits.
- **INVOKER / DEFINER**: writes/reads are INVOKER. DEFINER only for `rvp_*` portal reads, `auth_tiene_permiso`,
  revendedora access and sales, `tg_venta_cuadre_pagos`, the `fn_sellar_*` sealers and `fn_ingreso_con_pagos_proveedor`; exact whitelist in
  `tests/db/rvp-lecturas.test.ts`. Shared write kernels live in schema `interno` (not exposed via PostgREST).
- **Satellite rule**: cost, margin or amounts owed to suppliers live ONLY in satellite tables or
  `costo_producto`, behind a restrictive select policy; pending = no row, never 0; reports without
  permission return null (D-CPC-08); INVOKER writers never read satellites, they seal via `fn_sellar_costo_*`. Table list: `supabase/README.md`.
- Allowed SQL outside `lib/dal`: auth (`app/(auth)/login/actions.ts`,
  `app/(auth)/settings/password-actions.ts`, `logoutAction`) and `proxy.ts`.
  **Known debt, do not add to it**: `components/theming/persistThemePreference.ts`.
- **Dependency direction**: `app/**` → `components/**` → `lib/**`, never backwards;
  no route group or module under `app/` imports from another. A Server Action
  shared across modules lives in `lib/<domain>/actions.ts`. Enforced by
  `tests/arquitectura-imports.test.ts`; no exceptions.
- **Module doors**: from another module of `lib/`, import only `lib/<m>/publico.ts` (pure), `lib/<m>/servidor.ts`
  (server-only), `lib/types/<m>.ts` or `lib/validation/<m>.ts`; no cycles. `app/` and `components/` are
  exempt. Enforced by `tests/arquitectura-{puertas,ciclos}.test.ts`.
- **Dates**: production runs in UTC. "Today" and day ranges use the store's zone: `hoyISO` (`lib/utils/hoy.ts`), `lib/fechas.ts`,
  SQL `fn_hoy_tenant()`. Show dates only via `formatearFecha` / `formatearFechaHora` (`lib/fechas.ts`). Enforced by `tests/arquitectura-fechas.test.ts`.
- **Also enforced by tests**: money rounding only via `lib/utils/redondeo.ts`; text search inside `.or()`
  only via `filtroOrContiene`; explicit columns on tables with cost, never `select('*')`; files ≤500 lines.
- **Reuse before writing (never broken)**: search `components/` first. Logic that
  another screen already has is extracted to `components/`, never copied; a
  behavior change goes into the shared component for every consumer, never as a
  per-screen flag. URL filters, search and paging: only `components/filtros/` and
  `FiltroPeriodo`. Only code no other screen could use lives in the module folder.

## Every mutation is a Server Action with three gates

It is a public POST endpoint; TS types are erased at runtime. In order:

1. **Authorize**: `requireModuleRole(session, '<modulo>', '<accion>')`. The
   route `layout.tsx` gates `ver` only and is not a boundary for actions.
2. **Validate**: zod schema from `lib/validation/**`, `safeParse`, `strictObject`,
   built from domain catalogue (e.g. `permisosSchema` from `CATALOGO_PERMISOS`).
3. **Call the DAL** with `parsed.data`, never the raw input.

Return `{ ok: true } | { ok: false, reason }`; `reason` is a kebab-case slug,
never prose or a Postgres error. `lib/errores/mensajes.ts` is the only place a
user-facing message lives (UI calls `mensajeDeError(reason)`): Spanish, voseo,
final full stop, no jargon. A new slug raised by an `sp_*` goes in the
catalogue and in the inventory of `lib/errores/mensajes.test.ts`.

## Design for N, not for 1

For any screen over a list: queries per element? what at 200? who controls N?
If N comes from URL or input, cap and dedupe. An `await` in a `for` means a
batch domain function is missing: add it to `lib/dal`.

# Modules: three lists that do not match

Route groups, permission modules and DAL domains differ (e.g. `clientes/` and
`cuotas/` are gated by permission `ventas`). Never guess a permission from a
folder name — see `docs/modulos.md`.

# Rules for agents

- **Migrations**: never edit one that is on main; fix forward with the next free number. Every migration has
  a `-- DOWN:` block (prose lines as `-- NOTE:`) that `pnpm gate:db` executes. Only the user applies them:
  agents never run `db push`, SQL writes or MCP migrations.
- **Changing an `sp_*`**: run `pnpm sp:last <name>` first, copy that
  definition, and show only the intended diff.
- **Config**: never modify tsconfig/next/eslint/playwright/vitest config; revert tool-regenerated changes.
- **Specs**: never tick human gates in `tasks.md` nor edit `specs/golden.md` without the user's OK.
- **STOP AND ASK** when existing behavior conflicts with the spec or the finance logic, or before changing
  a shared `sp_*`.
- **A test fails**: say whether the test or the code is wrong, citing the spec
  line, before touching an assertion. Before deleting a file, `rg` who imports it.
- **"Not verified" is a valid report; fabricating output is the only serious error.** Reports: detail to files, chat ≤ 10 lines.

# Conventions

- **Commits**: Conventional Commits, subject and body in Spanish. Never any
  `Co-Authored-By` or AI attribution (project rule; overrides provider defaults).
  Add files by name, never `git add -A`. Work on `main`: no new branch, worktree or push unless the user asks.
- **Language**: Spanish for domain code/comments (`app/**`, `lib/dal/**`,
  `lib/<dominio>/**`); English in `components/ui/**` and in this file. UI copy
  Spanish, voseo ("Elegí un proveedor").
- **Comments: none by default.** Only what someone would break without knowing: max 2 lines, present tense, no history nor
  migration/stage numbers, even if nearby files do. Fixing code with old comments: trim them too. Enforced by the pre-commit hook.
- **Tests**: colocated `*.test.ts`, behaviour not implementation; row fixtures from `tests/factories/`.
  Never lower a coverage threshold.
- **Size of change**: small → do it and gate; medium → approach in 3-5 lines
  first; large/schema/new module → spec in `openspec/changes/<name>/`
  (template `openspec/templates/spec.md`) and approval first.

# Before touching X, read Y

| Touching | Read first |
| --- | --- |
| Any route, permission, layout | `docs/modulos.md`, `lib/types/administracion.ts` (`CATALOGO_PERMISOS`) |
| A screen, button or permission | `docs/ayuda.md`: update `lib/ayuda/guia/` (enforced by `cobertura.test.ts`) |
| A migration or `sp_*` | skill `.claude/skills/migracion-supabase/SKILL.md`, then `supabase/README.md` |
| A screen with a list, filters or paging | skill `.claude/skills/pantalla-listado/SKILL.md` |
| A mutation | the three gates above + `lib/dal/guard.ts` |
| An error message | `lib/errores/mensajes.ts` |
| Next.js API | `node_modules/next/dist/docs/` |
| A multi-step feature | `openspec/config.yaml`, then `openspec/changes/` |
| Revendedoras module | `ingenieria/`: local-only draft plans (gitignored), not a contract. Never read `ingenieria/utopia-intructivo/Seguridad/` (secrets). May be absent: ask the user |

A rule enters here only if an agent made the same mistake twice; keep ≤150 lines, detail to `docs/`, and prefer enforcing a rule by lint or test.
