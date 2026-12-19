# Tareas — correccion-costo

**Change**: `correccion-costo` · **Spec**: `specs/REQ-CORR.md` · **Golden**: `specs/golden.md`

Slices en orden estricto. Cada slice es dueño exclusivo de sus archivos y se
encarga con la plantilla de `docs/protocolo-agentes.md`. Los gates humanos no
los tilda un agente.

**Convivencia**:
- Número de migración: el siguiente libre al aplicar (`ls supabase/migrations | tail -1`).
- `pnpm gate:db` hace `db reset`: no correrlo mientras otro agente use la DB local.
  Correrlo con `GATE_BASE=origin/main` para que el chequeo de DOWN vea la migración.
- Las migraciones las aplica la persona (`supabase db push`) antes del `git push`.
  Ningún agente aplica SQL a mano (psql, MCP).
- Commits con archivos por nombre, nunca `git add -A`.

---

## Gate humano 0 — Aprobación

- [x] `proposal.md §6` (DR-CORR-01…05) aprobado por la persona en chat (2026-12-17).
- [x] `specs/golden.md` (G1…G5) aprobado por la persona en chat (2026-12-17).
- [x] Ajustes tras la revisión del Slice 1 (DR-CORR-01, 02, 05, 06, 07; golden G6 y G7) y arreglo de Cancelar ingreso, aprobados por la persona en chat (2026-12-18).

---

## Slice 1 — Base de datos

Cierra: REQ-CORR-02, REQ-CORR-03, REQ-CORR-04 (parte SQL), REQ-CORR-07 (línea).

Archivos:
- `supabase/migrations/<siguiente>_correccion_costo_ingreso.sql`
- `tests/db/correccion-costo.test.ts`
- `supabase/README.md` (lista de satélites)
- `AGENTS.md` (lista de satélites de "Regla de satélites")

Tareas:
- [ ] `pnpm sp:last sp_aplicar_ultimo_costo` y `pnpm sp:last sp_completar_costo_ingreso`: partir de esas definiciones como referencia (no se modifican).
- [ ] Tests primero, con los casos de REQ-CORR-02 N1…N8, REQ-CORR-03 N1 y REQ-CORR-04 N1…N2 en el nombre; mostrar que fallan.
- [ ] Tabla `ingreso_detalle_costo_correccion` con RLS por tenant, policy restrictiva de select por `ver_costos`, insert por `cargar_costos`, trigger de inmutabilidad (`correccion-inmutable`).
- [ ] `sp_corregir_costo_ingreso_linea`, INVOKER, gate `cargar_costos` AND `ver_costos`, `for update` sobre la línea, regla de línea más reciente (DR-CORR-01), estados de DR-CORR-04, moneda original leída de la línea (REQ-CORR-07).
- [ ] Escenarios G1, G2, G3 y G5 del golden como tests de cifras.
- [ ] `-- DOWN:` ejecutable.
- [ ] `pnpm gate:db` y reporte. **PARAR**: seguridad crítica (RLS nueva).

---

## Slice 1b — Correcciones de la revisión y Cancelar ingreso

Cierra: REQ-CORR-02, 03, 04 y 07 con los ajustes del 2026-12-18, y REQ-CORR-08.
Reemplaza lo que el Slice 1 (commit `9c73ad7`) dejó distinto de este spec.

Archivos:
- `supabase/migrations/00181_correccion_costo_ingreso.sql` (se corrige en el mismo archivo: no está en `origin/main` ni en la nube)
- `supabase/migrations/<siguiente>_cancelar_ingreso_confirmado.sql`
- `tests/db/correccion-costo.test.ts`
- `tests/db/cancelar-ingreso-confirmado.test.ts`
- `lib/errores/mensajes.ts`, `lib/errores/mensajes.test.ts` (solo si aparece un slug nuevo)

Tareas:
- [ ] Tests primero, contra el SQL actual: mostrar en rojo talles (G6), ingreso posterior con costo pendiente (REQ-CORR-03 N2), dólar revaluado (G7), rol sin `crear` (REQ-CORR-02 N1) y cancelar un confirmado (REQ-CORR-08).
- [ ] `sp_corregir_costo_ingreso_producto` reemplaza a `sp_corregir_costo_ingreso_linea`; actualizar el `-- DOWN:`.
- [ ] Trigger de inmutabilidad: deja pasar la cascada (línea o tenant inexistentes) y el `id_usuario` a `null`; nada más.
- [ ] `sp_cancelar_ingreso`: partir de `pnpm sp:last sp_cancelar_ingreso` y mostrar solo el diff del orden de borrado y la captura de `foreign_key_violation`.
- [ ] G1, G2, G3 y G5 siguen dando las mismas cifras.
- [ ] `GATE_BASE=origin/main pnpm gate:db` y reporte. **PARAR**: revisión antes de `supabase db push`.

---

## Slice 2 — Dominio, validación, DAL y Actions

Cierra: REQ-CORR-01 (servidor), REQ-CORR-05 (lógica pura), REQ-CORR-06 (mensajes), REQ-CORR-07 (producto).

Archivos:
- `lib/inventario/dominio/correccion-costo.ts` (+ `.test.ts`)
- `lib/validation/inventario.ts` (+ `.test.ts`): schema `corregirCostoSchema`
- `lib/dal/inventario/correccion-costo.ts`
- `app/(app)/inventario/_actions/costos.ts` (+ `.test.ts`)
- `lib/errores/mensajes.ts`, `lib/errores/mensajes.test.ts`

Tareas:
- [ ] Tests primero (REQ-CORR-01 N1…N5, incluido el id de otro tenant de N2, y REQ-CORR-07 para el producto en USD).
- [ ] Función pura que arma los avisos de REQ-CORR-05 a partir de conteos y flags.
- [ ] `corregirCostoProductoAction`: los tres gates de AGENTS.md (`crear`, `cargar_costos`, `ver_costos`); lee el producto bajo RLS antes de llamar a `spSetCostoProducto`; compara con el costo vigente (`costo-sin-cambios`).
- [ ] `corregirCostoIngresoAction` (ingreso + producto): gates `crear` + `cargar_costos` + `ver_costos`; llama a `sp_corregir_costo_ingreso_producto` vía DAL.
- [ ] DAL batch para el detalle del ingreso: últimas correcciones de todas sus líneas en una sola consulta (nada de `await` en un `for`).
- [ ] DAL de lectura para los avisos de REQ-CORR-05, por producto del ingreso y en una sola consulta: unidades sin vender y vendidas, moneda, cotización que se va a usar y si el costo del producto cambia.
- [ ] Slugs nuevos en el catálogo y en el inventario del test.
- [ ] `ingreso-con-items-movidos` sin número (unidad vendida o reservada que ya volvió a stock, REQ-CORR-08 N2): el mensaje no puede pedir "revertí esas operaciones", porque ya están revertidas. Decir que el ingreso no se puede cancelar y que el costo se corrige desde el ingreso. Con número, queda como está.
- [ ] Agregar a `tests/db/correccion-costo.test.ts` el caso real de REQ-CORR-07 N2 (cotización cargada y `costo_original_usd` nulo): hoy el test prueba una línea en pesos común.
- [ ] `pnpm gate` y reporte.

---

## Slice 2b — Ajustes de la revisión del Slice 2

Cierra: REQ-CORR-01 N3, REQ-CORR-05 (datos de los dos caminos). Sin migraciones ni cambios en `sp_*`.

Archivos: los del Slice 2, más un test en `tests/db/` para las lecturas.

Tareas:
- [ ] **Costo que redondea a cero** (0,004): hoy `corregirCostoProductoAction` devuelve `ok: true` sin guardar nada, porque `sp_aplicar_ultimo_costo` retorna null con costo 0. Tiene que dar `costo-invalido`, en pesos y en dólares. Si `spSetCostoProducto` no devuelve id, tampoco es éxito.
- [ ] **Costo actual del ingreso**: `getAvisosCorreccionIngresoProducto` devuelve el costo original aunque la línea ya tenga una corrección. Tiene que devolver el último corregido, que es contra el que compara el SP.
- [ ] **Conteos hechos por la base**: hoy trae todas las unidades del producto y las cuenta en memoria, y `max_rows` (1000) corta la lista. Es la misma falla ya corregida en `lib/dal/inventario/item.ts:441`. La búsqueda de un ingreso posterior tampoco puede depender de una lista cortada.
- [ ] **Lectura de avisos de la ficha (camino A)**: falta. Unidades de compra sin vender, vendidas y en consignación sin vender.
- [ ] **Actions de lectura de avisos** para los dos caminos, con los mismos tres permisos y zod: se llaman al abrir el modal, un producto por vez. La pantalla no consulta avisos por cada fila.
- [ ] **Ejecutar las lecturas contra la base local** (mock de `@/lib/dal/supabase` con un cliente autenticado, como `tests/db/busqueda-ventas-producto.test.ts`): avisos de los dos caminos, últimas correcciones y `getContextoCorreccionProducto` con un producto de otro tenant → `null`.
- [ ] En G2, G3, G6 y consignación, los conteos del aviso previo coinciden con lo que después devuelve el SP.
- [ ] `corregirCostoIngresoAction`: casos negativos (cada permiso faltante, costo y motivo inválidos, slug del SP propagado). Hoy solo tiene el caso feliz.
- [ ] `GATE_BASE=origin/main pnpm gate:db` y reporte.

---

## Slice 3 — Pantallas y ayuda

Cierra: REQ-CORR-01…05 (pantalla), REQ-CORR-06 (ayuda).

Archivos:
- `app/(app)/inventario/_components/CorregirCostoForm.tsx` (+ `.test.tsx`)
- `app/(app)/inventario/_components/CorregirCostoModal.tsx`
- `app/(app)/inventario/ingresos/[id]/_components/IngresoLineasTable.tsx`
- `app/(app)/inventario/ingresos/[id]/_components/IngresoDetalleView.tsx`
- `app/(app)/inventario/ingresos/[id]/page.tsx`
- `app/(app)/inventario/productos/[id]/ficha/_components/FichaProductoView.tsx` y su `page.tsx`
- `tests/arquitectura-tamano.test.ts` (solo bajar o sacar los topes de `IngresoDetalleView` y `FichaProductoView`)
- `lib/ayuda/guia/inventario.ts`

Tareas:
- [ ] Buscar en `components/` antes de escribir (modal, campo de moneda, avisos).
- [ ] Extraer la tabla de líneas a `IngresoLineasTable` **sin cambiar comportamiento**; commit aparte.
- [ ] `FichaProductoView` también está en su tope (546): extraer una sección a un componente propio en su carpeta, **sin cambiar comportamiento**, antes de sumar el costo y el botón; commit aparte. Nunca subir un tope.
- [ ] Un solo `CorregirCostoForm` para los dos caminos (costo en la moneda original, motivo opcional, avisos de REQ-CORR-05).
- [ ] Los avisos se piden al abrir el modal con `leerAvisosCorreccionProductoAction` / `leerAvisosCorreccionIngresoAction`, un producto por vez; mientras cargan o si fallan, no se puede confirmar a ciegas.
- [ ] Casos negativos de esas dos Actions en `costos.test.ts` (cada permiso faltante, id inválido): hoy el título los promete y el test no los prueba.
- [ ] Test en `tests/db/correccion-costo-lecturas.test.ts` de los avisos en dólares ya revaluados (G7: cotización del ingreso 1.000, del producto 1.200).
- [ ] Detalle del ingreso: "Corregir costo" por producto, visible con los tres permisos; avisa que corrige todos sus talles. En cada línea, costo original tachado + corregido + motivo/usuario/fecha.
- [ ] El nombre de quien corrigió solo se muestra si la lectura lo trae: la RLS de `usuario` (`00159:117`) lo limita a uno mismo o a Administración. Sin nombre, se muestran fecha y motivo; no se amplía la policy.
- [ ] Ficha de producto: costo vigente y botón, visibles solo con los permisos de REQ-CORR-01; aviso si hay unidades en consignación.
- [ ] Al guardar con precio desactualizado: enlace a Control de precios.
- [ ] Copy en español, voseo, punto final.
- [ ] Ayuda actualizada (`cobertura.test.ts`).
- [ ] `pnpm gate:full` y reporte.

---

## Slice 3b — Correcciones de la revisión del Slice 3

Cierra: REQ-CORR-04 y REQ-CORR-05 (pantalla). Sin migraciones ni cambios en ningún `sp_*`.

Archivos:
- `lib/inventario/dominio/correccion-costo.ts` (+ `.test.ts`)
- `app/(app)/inventario/_components/CorregirCostoForm.tsx` (+ `.test.tsx`)
- `lib/dal/inventario/correccion-costo.ts`, `lib/dal/inventario/ingreso.ts`
- `app/(app)/inventario/ingresos/[id]/_components/IngresoLineasTable.tsx` (+ `.test.tsx`)
- `tests/db/correccion-costo-lecturas.test.ts`

Tareas:
- [ ] Aviso en dólares con la cotización que se va a usar (REQ-CORR-05, REQ-CORR-07). Hoy el camino ingreso solo usa `cotizacionIngreso` y `cotizacionProducto` se lee y no se usa. Si `actualizaCostoProducto` y las dos difieren, mostrar los dos equivalentes: el del registro del ingreso y el del costo del producto. Caso G7 con US$ 8: registro $8.000 (cotización 1.000) y producto $9.600 (cotización 1.200). En compra, las unidades quedan en 9.600; en consignación, en 8.000.
- [ ] Total de la lista de ingresos y del perfil del proveedor con el costo corregido (REQ-CORR-04: el costo actual de una línea es el de su última corrección). Hoy `listIngresosConResumen` y `listIngresosDeProveedor` suman el costo original y no coinciden con el total del detalle. El cálculo está repetido en las dos: una sola función para ambas.
- [ ] Test contra la base: ingreso corregido **dos veces** → la lista, el perfil del proveedor y el detalle dan el mismo total, con el último costo.
- [ ] Costo tachado = el **original** de la línea, también en dólares y con más de una corrección. Hoy en dólares tacha el anterior: US$ 10 → 8 → 7 muestra 8 tachado y tiene que mostrar 10. Test de `IngresoLineasTable` en pesos y en dólares con dos correcciones.
- [ ] `pnpm gate:full` y reporte.

---

## Gate humano 4 — Prueba en pantalla

- [ ] La persona reproduce G1…G7 en `utopia-dev` y las cifras coinciden con el golden.
- [ ] Un rol sin `ver_costos` no ve ni el costo ni los botones.
- [ ] Cancelar un ingreso confirmado sin unidades movidas lo saca de la lista.
