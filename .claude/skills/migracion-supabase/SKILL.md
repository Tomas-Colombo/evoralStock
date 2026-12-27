---
name: migracion-supabase
description: "Trigger: migration, migración, sp_*, rf_*, SQL function, RLS, policy, supabase/migrations. Write or change a Supabase migration safely."
license: Proprietary
metadata:
  author: "Tomas-Colombo"
  version: "1.0"
---

## Activation Contract

Load before creating or editing anything in `supabase/migrations/`, or changing any SQL function, view, policy or trigger.

## Hard Rules

- Never apply SQL: no `db push`, no `psql` writes, no MCP migrations. The user applies.
- Never edit a migration that is on `origin/main`. Add the next free number.
- Never change a shared `sp_*` without asking the user first.
- Start from `pnpm sp:last <name>`. Copying an older migration reverts later fixes.
- Changing the parameters creates an overload: `drop function` the old signature in the same migration.
- Every `sp_*` starts with `auth_tiene_permiso`, as the OR of all its callers.
- `security invoker` and `set search_path = public, extensions, pg_temp`. DEFINER needs an approved spec.
- After a new function or signature: `revoke all ... from public, anon`, then `grant execute ... to authenticated`. Views: also revoke from `authenticated`, use `security_invoker = on`, grant only `select`.
- Dates use `fn_hoy_tenant()` or `fn_rango_tenant()`, never `current_date` or `now()::date`.
- Lock `item_producto` ordered by `id_item`, then `producto`.

## Decision Gates

| Case | Do |
| --- | --- |
| Column with cost, margin or supplier amount | Satellite table: follow `supabase/README.md` |
| Writes to several tables | One `sp_*`, never several awaits in TypeScript |
| Work grows with units or rows | Set-based SQL; must finish well under the 8 s timeout at `MAX_UNIDADES_OPERACION` |
| New error slug | `lib/errores/mensajes.ts` and the inventory in `mensajes.test.ts` |
| New table | `id_tenant`, RLS enabled, restrictive tenant policy, index starting with `id_tenant` |

## Execution Steps

1. Write the header: what changes and why, then `-- DOWN:` with executable SQL. Restoring a function requires its full previous body.
2. Write the migration, then the `lib/dal` call, parsing errors with `errorDeRpc`.
3. Add tests in `tests/db/`: success, missing permission, another tenant.
4. Run `pnpm gate`. Ask the user to run `pnpm gate:db` before the push; after it, the DOWN check has nothing to compare.
5. Ask the user to run `npx supabase db push --remote` BEFORE pushing the code.

## Output Contract

Return the migration files, the functions changed with only the intended diff, `.gate/report.txt`, and whether `gate:db` and production are still pending.

## References

- `supabase/README.md`: permissions, satellites, apply order.
- `docs/protocolo-agentes.md`: DOWN block convention.
- `supabase/migrations/00201_alta_proveedor_con_condicion.sql`: compact example.
