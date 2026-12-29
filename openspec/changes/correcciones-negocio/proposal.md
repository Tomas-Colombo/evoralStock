# Propuesta — correcciones-negocio

**Estado**: aprobada por la persona en chat (2026-12-28), con las decisiones 1 a 16. Nada implementado.

## 1. Problema

Cosas que la app registra o muestra distinto de como funciona el negocio.

| Hoy | Dónde | Consecuencia |
| --- | --- | --- |
| Reportes corre un día para atrás las fechas de cuotas y acreditaciones | `rf_finanzas_posicion`, `rf_finanzas_flujo`: `fecha at time zone zona` sobre una columna `date` | Una cuota figura vencida el mismo día que vence; la del 1/2 cuenta como de enero. Cuotas lo muestra bien |
| La deuda de revendedores en Reportes suma la prenda original y la del cambio, y no resta las pérdidas por descarte | `rf_finanzas_posicion` | No coincide con la cuenta corriente del revendedor |
| "Deuda por consignación" del proveedor suma lo que está en el local, cuenta prendas devueltas y omite lo rendido sin pagar | `lib/dal/inventario/proveedor.ts`, `proveedores/[id]/page.tsx` | Muestra una deuda que no existe y esconde una que sí |
| En un cambio se le sigue debiendo al proveedor de la prenda que volvió, y nada al de la que salió | `sp_registrar_cambio`, `fn_sellar_costo_cambio` (sella 0) | Se le paga al proveedor equivocado |
| Cambiar un talle cobra la diferencia si el precio subió o hubo descuento | `sp_registrar_cambio` | Al cliente se le cobra de nuevo la misma prenda |
| Un segundo cambio ignora la diferencia ya pagada | Ídem: compara contra el precio original | Se cobra dos veces |
| La diferencia se guarda sin comisión del medio de cobro ni fecha de acreditación | Ídem, `insert into pago_venta` | Reportes no descuenta la comisión ni la muestra por acreditar |
| Una reserva muestra un precio y cobra otro | `detalle_reserva.precio_snapshot` solo se muestra | Se cobra más de lo prometido |
| Una reserva vencida bloquea hasta que alguien toca "Purgar vencidas" | `sp_vencer_reservas` | Prendas libres que no se pueden vender |
| Si de una reserva se vende una parte, el resto queda bloqueado y no hay forma de liberarlo | `fn_registrar_venta_nucleo` cierra la reserva, pero no sus otras líneas | Prendas trabadas para siempre |
| Se puede dar de baja o entregar en un cambio una prenda reservada, y vender una apartada para el proveedor | `sp_registrar_cambio`, `sp_registrar_ajuste_inventario`, `fn_registrar_venta_nucleo`, `sp_crear_reserva` | Se promete dos veces la misma prenda |
| Un administrador puede desactivarse o dejar la tienda sin administradores | `sp_toggle_usuario_activo`, `sp_update_usuario`, `sp_eliminar_usuario`, `sp_update_rol_permisos` | Nadie puede volver a dar acceso |

## 2. Decisiones aceptadas

- **DR-CN-01 — Vencida desde el día siguiente.** El día del vencimiento es "Vence hoy". Cuotas ya lo muestra así; se corrige Reportes.
- **DR-CN-02 — Deuda del proveedor.** Se le debe lo vendido sin rendir más lo rendido sin pagar. Su mercadería sin vender (en el local o en manos de revendedores) va aparte y no se suma. Misma cifra que Reportes.
- **DR-CN-03 — La deuda sigue a la prenda entregada.** En un cambio, la que vuelve deja de deberse y la que sale empieza a deberse. Una prenda ya rendida sigue sin poder cambiarse.
- **DR-CN-04 — Precio de un cambio.** Mismo producto: sin cargo, aunque el precio haya cambiado o hubiera descuento. Otro producto: precio de hoy menos lo ya pagado por esa prenda, incluidas las diferencias de cambios anteriores. Si da negativo, sigue bloqueado.
- **DR-CN-05 — La diferencia es un cobro como cualquiera.** Guarda comisión, neto y fecha de acreditación con la misma función que una venta.
- **DR-CN-06 — Deuda de revendedores única.** Reportes usa la misma cuenta que la cuenta corriente.
- **DR-CN-07 — La reserva congela el precio** mientras está vigente.
- **DR-CN-08 — Sin proceso programado.** Una reserva vencida deja de bloquear por fecha y se ve "Vencida" sola. Desaparece "Purgar vencidas". Las cuotas no se purgan nunca: una deuda vencida sigue siendo deuda.
- **DR-CN-09 — Prendas comprometidas.** Una prenda reservada o apartada para el proveedor no se vende, no se da de baja ni se entrega en un cambio. La venta de su propia reserva sí.
- **DR-CN-10 — Siempre queda un administrador**, y nadie se desactiva a sí mismo.

## 3. Criterio técnico

Cada regla vive en un solo lugar de la base y los demás la consumen (`specs/REQ-CN.md §6`).

## 4. Decisiones de detalle (aprobadas el 2026-12-28)

- **DR-CN-11 — Detalles de la reserva.** Vencida: precio del día, como venta común. Si el precio bajó, se cobra el menor. Los recargos y descuentos del momento se aplican sobre el precio congelado.
- **DR-CN-12 — "Vencen este mes" en Reportes** cuenta desde hoy hasta fin de mes, sin las vencidas, como Cuotas. Hoy las cuenta dos veces: ahí y en "vencidas".
- **DR-CN-13 — Quién es administrador.** Usuario no inactivo ni eliminado, cuyo rol permite editar en Administración. Un invitado cuenta, porque ya puede entrar: en la oficial hay un administrador en ese estado.
- **DR-CN-14 — Devolver una prenda de una venta con cambio** (encontrado al escribir la spec). Hoy, devolver *otra* prenda de esa venta también reintegra la diferencia del cambio. Debe reintegrar solo lo pagado por la prenda devuelta.
- **DR-CN-16 — Diferencia de una venta anulada** (encontrado al escribir la spec). Si un revendedor anula una venta que tenía un
  cambio, la diferencia le sigue figurando como deuda en el panel y la cuenta corriente. Debe dejar de sumar.
- **DR-CN-15 — Funciones compartidas que cambian.** Aprobar esta propuesta autoriza a modificar las listadas en `specs/REQ-CN.md §2`, con el alcance de cada requisito.

## 5. Relación con otros cambios

- `precios-regla-unica` cruza con el slice C en dos funciones, así que el slice C va **después de su slice 4**:
  - `sp_set_producto_activo`: allá suma parámetros para reactivar con precio; acá cambia qué reserva impide la baja.
  - `sp_calcular_precio_venta_snapshot`: allá la cubre un test de paridad; acá suma un parámetro opcional al final.
- Este cambio empieza cuando `precios-regla-unica` esté cerrado: sus migraciones aplicadas en la oficial y sus commits pusheados.
- `precios-regla-unica §6` dejó afuera el precio de las reservas: se resuelve acá.
- `finanzas-panel`: cambian las cifras de `specs/golden.md` de este cambio.

## 6. Fuera de alcance

- **Saldo a favor** cuando la prenda nueva es más barata: estudio y spec aparte.
- Productos sin regla y resumen de precios: `precios-regla-unica`.
- Consignación sin proveedor: verificado en la base oficial el 2026-12-28, no queda ninguna prenda en ese estado.
- Otros usos de `current_date` o UTC (`sp_cobrar_cuota`, `sp_generar_liquidacion`, `rvp_mi_cuenta`, `resolver_recargo_cuotas`, `sp_terminar_regla_comision`, `sp_crear_revendedora`): pueden correr un día entre las 21 y las 24. Van en un cambio propio.
- Cobrar la diferencia de un cambio en varias cuotas.
