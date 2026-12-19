# Tareas — devoluciones-y-anulaciones

**Change**: `devoluciones-y-anulaciones` · **Spec**: `specs/REQ-DEV.md` · **Golden**: `specs/golden.md`

Slices en orden estricto. Cada slice es dueño exclusivo de sus archivos y se
encarga con la plantilla de `docs/protocolo-agentes.md`. Los gates humanos no
los tilda un agente.

**Convivencia**:
- No empezar hasta que el Slice 3 de `correccion-costo` esté commiteado: comparten la base local.
- Número de migración: el siguiente libre al aplicar (`ls supabase/migrations | tail -1`).
- `pnpm gate:db` hace `db reset`. Correrlo con `GATE_BASE=origin/main`, y nunca a la vez que otro agente.
- Las migraciones las aplica la persona (`supabase db push`) antes del `git push`.
  Ningún agente aplica SQL a mano (psql, MCP).
- Commits con archivos por nombre, nunca `git add -A`.

---

## Gate humano 0 — Aprobación (antes de implementar)

- [x] `proposal.md §4` (DR-DEV-01…06) aprobado por la persona (2026-12-18).
- [x] `specs/golden.md` (G1…G7) aprobado por la persona (2026-12-18).
- [x] Cambio de `devueltos_clientes` y `mercaderia_terceros` en `finanzas-panel/specs/golden.md` (DR-DEV-01) aprobado por la persona (2026-12-18).

---

## Slice 1 — Base de datos: stock y consignación

Cierra: REQ-DEV-01, REQ-DEV-02, REQ-DEV-03 y REQ-DEV-04 (SQL).

Archivos:
- `supabase/migrations/<siguiente>_devoluciones_y_anulaciones.sql`
- `tests/db/devoluciones-y-anulaciones.test.ts`
- `tests/db/finanzas.test.ts`: solo el test de posición que espera `devueltos_clientes: 20000` después de una devolución (línea 482). Se le pasa `p_estado_destino: 'devuelto_cliente'`; las aserciones no se tocan
- Si otro test existente falla, **PARAR** y decir si está mal el test o el código, citando el spec
- `supabase/README.md`, solo si lista las funciones de `interno`

Tareas:
- [ ] `pnpm sp:last` de `sp_anular_venta`, `sp_registrar_devolucion_cliente` y `sp_registrar_cambio`. El núcleo de anulación está en `00169`; confirmar con `rg` que ninguna migración posterior lo redefine.
- [ ] Tests primero, con el número de cada caso en el nombre. Mostrar en rojo **por el comportamiento**, contra el SQL actual: G1, G2, G3 y G4 (estados), y devolución que no repone.
- [ ] `fn_anular_venta_nucleo`: solo líneas vivas, comprobadas después del lock de la venta, siempre con `p_tenant`.
- [ ] Núcleo `interno` INVOKER que devuelve la prenda a la revendedora y reabre la consignación; lo usan la anulación y el cambio. Falla cerrada (REQ-DEV-04 N7).
- [ ] Parámetros nuevos al final, con `drop function` de la firma vieja y los mismos grants (`REQ-DEV.md §5`). Test de que queda una sola función con cada nombre.
- [ ] Devolución: comprobar la devolución previa antes que el estado del ítem (REQ-DEV-02 N2).
- [ ] Tests de REQ-DEV-01 (cambio) y REQ-DEV-04 N6 con un rol que tenga solo el permiso de la operación.
- [ ] `-- DOWN:` ejecutable con las firmas y los grants anteriores.
- [ ] `GATE_BASE=origin/main pnpm gate:db` y reporte. **PARAR**: la persona prueba G1…G4 a mano antes del Slice 2.

---

## Slice 2 — Base de datos: finanzas

Cierra: REQ-DEV-05.

Archivos:
- `supabase/migrations/<siguiente>_finanzas_reversas.sql`
- `tests/db/finanzas-reversas.test.ts`

Tareas:
- [ ] Tests primero con las cifras de G1, G2, G3, G5, G6 y G7; mostrar en rojo las marcadas ❌.
- [ ] `rf_finanzas_resultados`: partir de `pnpm sp:last rf_finanzas_resultados` y mostrar solo el diff de `anulaciones` y del costo anulado.
- [ ] `finanzas.test.ts`, `finanzas-cambio.test.ts` y `finanzas-revendedoras.test.ts` pasan **sin tocarlos en este slice**.
- [ ] `-- DOWN:` ejecutable.
- [ ] `GATE_BASE=origin/main pnpm gate:db` y reporte. **PARAR**: revisión antes de `supabase db push`.

---

## Slice 3 — Servidor, pantalla y ayuda

Cierra: REQ-DEV-06 y la parte de servidor de REQ-DEV-02, 03 y 04.

Archivos:
- `lib/validation/ventas.ts` (+ test)
- `lib/dal/ventas/venta.ts`
- `app/(app)/ventas/actions.ts` (+ `actions.test.ts`)
- `app/(app)/ventas/[id]/page.tsx`
- `app/(app)/ventas/[id]/_components/VentaDetalleView.tsx`
- `app/(app)/ventas/[id]/_components/DevolverItemDialog.tsx` (+ `.test.tsx`)
- `app/(app)/ventas/[id]/_components/CambiarItemModal.tsx` (+ `.test.tsx`)
- `tests/arquitectura-tamano.test.ts` (solo bajar o sacar el tope de `VentaDetalleView`)
- `lib/ayuda/guia/ventas.ts`, `lib/ayuda/guia/revendedoras.ts`
- `openspec/changes/finanzas-panel/design.md` (DC-12: nota "reemplazada en parte por DR-DEV-01") y su `specs/golden.md`, solo las dos cifras de DR-DEV-01 y solo si el gate 0 está aprobado

Tareas:
- [ ] Commit aparte: extraer el diálogo de devolución y el modal de cambio **sin cambiar comportamiento**. `VentaDetalleView` está en su tope (896): solo puede bajar.
- [ ] Casilla "Está fallada, dejar para revisar" con `components/ui/Checkbox`, en los dos. En el payload va un booleano; el DAL lo traduce al estado.
- [ ] `devolverItemVentaAction` revalida las mismas rutas que `cambiarItemVentaAction`: ahora cambia el stock. `anularVentaAction` suma las de la revendedora.
- [ ] Textos de Anular según el canal, y aviso de consignación reabierta.
- [ ] Enlace a la ficha del ítem en líneas devueltas o cambiadas; el permiso se resuelve en `page.tsx`.
- [ ] Copy en español, voseo, punto final. Ayuda actualizada (`cobertura.test.ts`).
- [ ] Verificar en el navegador contra la base **local**: G1, G4 y G5. Si no se puede, va en "No verificado".
- [ ] `GATE_BASE=origin/main pnpm gate:full` y reporte.

---

## Gate humano 1 — Antes del deploy

- [ ] La persona corre `diagnostico.sql` (solo lectura) y decide si hace falta corregir datos existentes.
- [ ] La persona aplica las dos migraciones con `supabase db push` y después hace el `git push`.

## Gate humano 2 — Prueba en pantalla

- [ ] G1: la campera sigue vendida a Bea y el jean vuelve al stock.
- [ ] G3 o G4: la consignación se reabre y la revendedora puede devolver la prenda.
- [ ] G5: la prenda fallada no aparece para vender; se puede reponer o dar de baja.
- [ ] Reportes: la ganancia de G1 da $20.000.
