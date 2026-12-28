# Tareas — precios-regla-unica

**Spec**: `specs/REQ-PRE.md` · **Golden**: `specs/golden.md`

Slices en orden estricto, con la plantilla de `docs/protocolo-agentes.md`. Se encargan por tandas:
un prompt, una revisión y un gate completo por tanda, con un commit por slice.

| Tanda | Slices | Resultado |
| --- | --- | --- |
| A | 1, 2 y 3 | Una sola fórmula, sin regla no toca el precio, precio fijo |
| B | 4 y 5 | El precio acompaña al costo y al dólar |
| C | 6 y 7 | Control como bandeja y "Nueva regla" sin el catálogo |

Tests primero, con el número del caso en el nombre. Los gates humanos no los tilda un agente.
El gate completo lo corre la persona al cerrar cada tanda. Las migraciones las aplica la
persona en la base oficial **antes** del push. Los fixes chicos no corren el gate.

## Gate humano 0 — Antes de implementar

- [x] `proposal.md §3` (DR-PRE-01…09) aprobado por la persona.
- [x] `specs/golden.md` (G0…G6) aprobado por la persona.
- [x] Antes del slice 4: G4 bis y G7 aprobados por la persona en chat (2026-12-28).

## Slice 1 — Una sola fuente (sin cambiar precios)

Cierra: REQ-PRE-01. Es un refactor. "Sin regla, el costo" y "recalcular sin costo borra el precio"
**siguen igual** en este slice, ahora escritos una sola vez y junto al `estado`, para que el slice 2
los cambie en un solo lugar.

Lo único que cambia de comportamiento:

| Hoy | Desde este slice |
| --- | --- |
| Recalcular sin que cambie nada vuelve a auditar y a mover la fecha | No escribe ni audita (N7) |
| `sp_control_de_precios` por RPC, sin `ver_margenes`, devuelve el costo como proyectado | Devuelve nulo (N6); la pantalla ya lo ocultaba |
| `sp_recalcular_precio_venta` devuelve y audita más de 2 decimales | Redondeado, igual que lo guardado |
| El lote sin `ver_costos` o `ver_margenes` devuelve precios nulos sin error | `no-permission` |
| En el lote, el error de un producto se traga y siguen los demás | Todo o nada |

El lote MUST seguir devolviendo una fila por id distinto, con precio nulo si el producto no existe o es de otro tenant.

- [ ] Test que fija lo que hoy dan Control, impacto, aplicar, recalcular y lote sobre los mismos productos: porcentaje, monto, sin regla, sin costo y sin precio. Pasa antes y después.
- [ ] `interno.fn_precios_proyectados` e `interno.fn_aplicar_precios`; las seis funciones pasan a consumirlas.
- [ ] Los tests existentes pasan **sin tocarlos**: `impacto-regla-margen`, `marca-precio-regla`, `producto-baja`, `costo-unico`, `correccion-costo`, `rls-por-permiso`. Si uno falla por la tabla de arriba, **PARAR y preguntar**.
- [ ] Vista previa de "Nueva regla" y ejemplo "$ 1.000 queda en…" pedidos a la base. Se borra la rama de margen de `precioConRegla`.
- [ ] Listas cerradas N1, tipo N2, paridad N3 y concurrencia N8.

## Slice 2 — Quedar sin regla no toca el precio

Cierra: REQ-PRE-02.

- [ ] G1 en rojo primero, salvo el caso c, que va en el slice 4. Pasa a regir la tabla de `estado` de REQ-PRE-01, sin tocar a los que la consumen.
- [ ] `producto-baja.test.ts` N6 supone "sin regla, proyectado = costo": revisar la aserción contra DR-PRE-02 y avisar antes de tocarla.
- [ ] `sp_marcar_precio_desactualizado_by_producto` conserva firma y permisos, y pasa a usar `interno.fn_refrescar_marca_precio`: un costo nuevo marca solo si el precio cambia. `sp_aplicar_ultimo_costo` no se toca.
- [ ] `sp_impacto_baja_regla` y la confirmación de baja con cantidades.
- [ ] Control muestra "Sin regla" en vez de "Sin regla → costo".

## Slice 3 — Precio fijo

Cierra: REQ-PRE-03.

- [ ] Migración aparte para el valor del enum; `check` y fórmula en la siguiente.
- [ ] G2 en rojo primero. N4: una regla vieja "Precio final" da la misma cifra.
- [ ] Zod en `createReglaAction`. Formulario, lista de reglas y ayuda.

## Slice 4 — Precio junto con el costo

Cierra: REQ-PRE-04 y los textos de REQ-PRE-07 que toca.

- [ ] G3, G4, G4 bis y G7 (a, c, d) en rojo primero. La vista previa y el resultado se comparan en el mismo test.
- [ ] Simulación de costo y proveedor, y `interno.fn_huella_precios`.
- [ ] `p_actualizar_precio` y `p_huella_precios` en las seis funciones. G1 c.
- [ ] Casilla y lista compartidas en `components/precios/`. Se elimina el cierre que manda a Control.

## Slice 5 — Dólar en un solo paso

Cierra: REQ-PRE-05.

- [ ] G5, con las siete cifras del resumen, y G7 b en rojo primero.
- [ ] Bloqueo en orden de `id_producto` y N8.
- [ ] Medir 5.000 productos en la base local e informar los tiempos (con `ANALYZE`, con precio y regla: resumen `809 ms`, ejecución `2.877 ms`, tope 4 s / 6 s; sin precio y sin regla: resumen `859 ms`, ejecución `5.871 ms`, tope 7 s). Costos y precios se escriben en conjunto desde `interno.fn_aplicar_ultimos_costos` (DR-PRE-11).

## Slice 6 — Control de precios

Cierra: REQ-PRE-06, salvo "Nueva regla", y el resto de REQ-PRE-07.

- [ ] Skill `pantalla-listado` antes de empezar. G6 en rojo primero.
- [ ] `interno.fn_estado_precios`, consumida por la lista, el contador y el filtro de Precios (N8).
- [ ] `rf_control_precios` paginada, motivos, avisos y "Aplicar a todos" sobre lo filtrado. `sp_control_de_precios` no se toca.
- [ ] Los enlaces `?regla=` y `filtro=regla-no-aplicada` siguen andando.
- [ ] Medir la lista y "Aplicar a todos" con 5.000 productos e informar los tiempos.

## Slice 7 — "Nueva regla" sin traer el catálogo

Cierra: lo que queda de REQ-PRE-06.

- [ ] Producto elegido con `BuscadorCatalogo`; costo y precio pedidos al elegirlo.
- [ ] `fn_especificidad_alcance` y `rf_conflictos_regla_margen`, que se suma a las listas de N1. Se borra `conflictosRegla.ts` y su paridad.
- [ ] `sp_control_de_precios` queda sin uso: su borrado va en una migración posterior al push.

## Gate humano final — Prueba en pantalla

- [ ] G1 b: dar de baja una regla y recalcular deja el precio en $30.000.
- [ ] G2: el precio fijo no se mueve al corregir el costo.
- [ ] G3 y G4: el precio cambia junto con el costo y la lista previa coincide.
- [ ] G5: el resumen del dólar coincide con lo aplicado.
- [ ] G7: con el resumen abierto, cambiar la regla en otra pestaña y confirmar vuelve a mostrar el resumen.
- [ ] Un usuario sin permiso de precios carga costos y el precio queda pendiente en Control.
