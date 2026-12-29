# Tareas — correcciones-negocio

**Spec**: `specs/REQ-CN.md` · **Golden**: `specs/golden.md`

Un prompt, una revisión y un commit por slice, con la plantilla de `docs/protocolo-agentes.md`. Tests primero, con el número del
caso en el nombre. Los gates humanos no los tilda un agente. El gate completo lo corre la persona al cerrar cada slice, y las
migraciones las aplica la persona en la oficial **antes** del push.

| Slice | Resultado | Depende de |
| --- | --- | --- |
| A1 | Reportes muestra bien las fechas de cuotas y acreditaciones | `precios-regla-unica` en producción · **en producción antes del 15/1/2027** (vence la primera cuota) |
| A2 | Reportes y la ficha del proveedor muestran bien las deudas | A1 (los dos tocan `rf_finanzas_posicion`) |
| B | Cambios: se cobra y se debe lo que corresponde | A2 (usa `v_linea_pendiente_rendir`) |
| C | Reservas con precio firme que vencen solas | B (los dos tocan `sp_registrar_cambio`) y el slice 4 de `precios-regla-unica` en main (los dos tocan `sp_set_producto_activo`) |
| D | Siempre queda un administrador | — |

Un solo agente escribe por vez en esta carpeta. Orden: cerrar `precios-regla-unica`, y después A1, A2, B, C y D.

## Gate humano 0 — Antes de implementar

- [x] `proposal.md §4` (DR-CN-11 a 16) confirmado por la persona.
- [x] `specs/golden.md` (G1 a G8, con G5 h y G7 bis) aprobado por la persona.
- [ ] `precios-regla-unica` cerrado: migraciones aplicadas en la oficial y commits pusheados.

## Slice A1 — Fechas de Reportes

Cierra: REQ-CN-01. Son dos funciones, sin cambios en la app salvo la ayuda.

- [ ] G1 en rojo primero.
- [ ] Fechas de `rf_finanzas_posicion` y `rf_finanzas_flujo`, y el test de arquitectura de N5.

**Gate humano A1**
- [ ] La persona compara el vencido de Reportes con el de Cuotas.
- [ ] `gate:full` en verde.

## Slice A2 — Deudas de revendedores y proveedores

Cierra: REQ-CN-02 y 03.

- [ ] G2 y G3 en rojo primero.
- [ ] `interno.fn_deuda_revendedoras`, consumida por Reportes y el panel. Incluye REQ-CN-02 N3 en panel, cuenta corriente y portal.
- [ ] `v_linea_pendiente_rendir` y sus seis consumidores, sin cambiar qué trae una rendición.
- [ ] `interno.fn_deuda_proveedores` y `rf_deuda_proveedor`.
- [ ] Ficha del proveedor, tipo, proyección por permisos y ayuda.
- [ ] Los tests existentes que fijen cifras viejas: decir cuál, por qué y avisar antes de tocar la aserción.

**Gate humano A2**
- [ ] La persona compara Reportes con la cuenta corriente de un revendedor y con la ficha de un proveedor.
- [ ] `gate:full` en verde.

## Slice B — Cambios de prenda

Cierra: REQ-CN-04, 05, 06 y 07.

- [ ] G4, G5, G6, G7 y G7 bis en rojo primero.
- [ ] `id_detalle_entregado` y `total_pagado` en `cambio_venta`, `interno.fn_pagado_por_linea`, `v_linea_venta` y `v_linea_venta_descuento`.
- [ ] `interno.fn_diferencia_cambio` y `rf_diferencia_cambio`; el modal deja de calcular.
- [ ] Proveedor, sello y exclusión de la línea original en la misma migración.
- [ ] Cobro con comisión y acreditación.
- [ ] Reintegro de devoluciones.
- [ ] Mensajes y ayuda.

**Gate humano B**
- [ ] La persona prueba: cambio de talle, por algo más caro con tarjeta, segundo y tercer cambio, y devolución.
- [ ] `gate:full` en verde.

## Slice C — Reservas y prendas comprometidas

Cierra: REQ-CN-08, 09 y 10.

- [ ] Extraer un componente de `NuevaVentaView.tsx`, sin cambiar qué hace.
- [ ] G8 en rojo primero, y un test por celda de la tabla de REQ-CN-10.
- [ ] `fn_bloqueo_items`, `rf_bloqueo_items` y `fn_cerrar_reservas_vencidas`; todas las operaciones las consumen.
- [ ] Cierre de las líneas no vendidas y migración de datos.
- [ ] Precio congelado en el cálculo, el núcleo de venta, el carrito y la ficha.
- [ ] "Vencida" por fecha en las cuatro pantallas. Se va "Purgar vencidas" de la app.
- [ ] Concurrencia: REQ-CN-08 N4 y REQ-CN-10 N4.
- [ ] Mensajes y ayuda.

**Gate humano C**
- [ ] La persona reserva, cambia el precio, vende la reserva y deja vencer otra.
- [ ] `gate:full` en verde.

**Después del push**
- [ ] Migración aparte que borra `sp_vencer_reservas`, y su caso en `tests/db/rls-por-permiso.test.ts`.

## Slice D — Usuarios

Cierra: REQ-CN-11.

- [ ] N1 a N9 en rojo primero, incluida la carrera de N4.
- [ ] `interno.fn_exigir_otro_administrador` y las cuatro funciones, contando antes de guardar.
- [ ] Zod en la acción, botón oculto en la fila propia, mensajes y ayuda.

**Gate humano D**
- [ ] La persona intenta desactivarse y sacarle el permiso al único rol administrador.
- [ ] `gate:full` en verde.
