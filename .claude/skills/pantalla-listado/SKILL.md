---
name: pantalla-listado
description: "Trigger: list screen, listado, tabla, filtros, búsqueda, paginado, período, nueva pantalla. Build a filtered and paged list screen with shared pieces."
license: Proprietary
metadata:
  author: "Tomas-Colombo"
  version: "1.0"
---

## Activation Contract

Load before adding a screen that lists records, or adding filters, search, paging or totals to an existing one.

## Hard Rules

- Filter, search, sort and page in the database. Never load everything and slice in memory: PostgREST cuts at 1000 rows without an error.
- URL state only through `components/filtros/` and `FiltroPeriodo`. No `router.push` with a query string.
- Always add a unique column as the last `order`; without it rows repeat between pages.
- Totals cover the whole filter, not the visible page, and use the same filters as the list.
- Resolve every URL param on the server against a closed list or schema. Never trust it.
- Timestamps shown need `timeZone: ZONA_HORARIA`; `formatearFecha` is only for `YYYY-MM-DD`.
- Search `components/` before writing UI. Extract a shared piece, never copy it.

## Decision Gates

| Case | Do |
| --- | --- |
| Period over sales | `resolverPeriodoVentas`: without `ventas.ver_historial` it forces today |
| Other period | `inicioDelDia` and `inicioDelDiaSiguiente` from `lib/fechas.ts`, half-open range |
| Showing a date | `formatearFecha` or `formatearFechaHora` from `lib/fechas.ts`, never a local formatter |
| Text search over one column | `ilike` with `escaparPatronLike` |
| Text search over several columns | `.or(filtroOrContiene(columns, text))` |
| Totals or joins PostgREST cannot do | View or `rf_*`: load the `migracion-supabase` skill |
| Costs or margins | Check the permission; without it show nothing, never 0 |

## Execution Steps

1. Read `docs/modulos.md` for the permission; it does not follow the folder name.
2. Add the DAL function: explicit columns, `count: 'exact'`, `.range()`, `PGRST103` returns an empty page.
3. Build the page with `PageBand`, the filters and a table from `components/ui/TableParts.tsx`. Add `loading.tsx`.
4. If the page is past the end, redirect to the first one keeping the filters.
5. Write two empty states: nothing yet, and nothing matches the filter.
6. Update `lib/ayuda/guia/`, and `docs/modulos.md` if the route needs its own permission.
7. Test the param rules in `lib/<m>/dominio/`, then run `pnpm gate`.

## Output Contract

Return the route and its permission, the shared components reused or extracted, `.gate/report.txt`, and what was not checked on screen.

## References

- `app/(app)/ventas/devoluciones/page.tsx`: reference screen.
- `lib/dal/ventas/devolucion-cambio.ts`: reference queries.
- `docs/ayuda.md`: how to update the guide.
