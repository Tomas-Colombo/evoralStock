# Spec — correcciones-negocio / reportes, proveedores, ventas, reservas, administración

**Change**: `correcciones-negocio` · **Requisitos**: `REQ-CN-01…11` · **Decisiones**: `DR-CN-01…16` (`proposal.md`)

## 1. Requisitos

### Slice A1 — Fechas de Reportes

### REQ-CN-01 — Las fechas sin hora no se convierten de zona

`cuota_financiada.fecha_vencimiento` y `pago_venta.fecha_acreditacion` son `date`. `rf_finanzas_posicion` y
`rf_finanzas_flujo` MUST compararlas directo contra `fn_hoy_tenant()`. Vencida es `fecha_vencimiento < hoy`.
"Vence este mes" MUST ir de hoy a fin de mes, como `rf_cuentas_por_cobrar` (DR-CN-12).

- **Feliz**: G1.
- **N1**: Reportes, Cuotas y la alerta de cuotas vencidas dan el mismo vencido sobre los mismos datos.
- **N2**: a las 22 h de Argentina (ya es mañana en UTC) la cuota de hoy no está vencida.
- **N3**: cuota del día 1 del mes que viene → no cuenta en este mes.
- **N4**: cuota pagada o incobrable → no suma en ninguna.
- **N5**: test de arquitectura: ninguna función vigente aplica `at time zone` a esas dos columnas. Se comprueba una vez que falla.

### Slice A2 — Deudas de revendedores y proveedores

### REQ-CN-02 — Una sola deuda de revendedores

La cuenta vive en `interno.fn_deuda_revendedoras(p_tenant uuid)`, una fila por revendedor: vendido sin las líneas
cambiadas, más diferencias de cambios, menos pérdidas por descarte, menos comisiones liquidadas, menos pagos; mínimo 0
**por revendedor**. `rf_finanzas_posicion` suma esas filas. `rf_totales_panel_revendedoras` MUST consumirla también;
`rf_cuenta_corriente_revendedora` conserva su detalle y se compara por test.
Las diferencias MUST contarse solo de ventas registradas: hoy el panel y la cuenta corriente suman también las de ventas anuladas.

- **Feliz**: G2.
- **N1**: para cada revendedor, la función = saldo de su cuenta corriente; la suma = total del panel = Reportes.
- **N2**: pago de más de uno → no descuenta la deuda de otro.
- **N3**: venta anulada que tenía un cambio → no suma ni la línea ni la diferencia, en Reportes, panel, cuenta corriente y portal (`rvp_mi_cuenta`).
- **N4**: módulo apagado → 0. Otro tenant → 0 filas.

### REQ-CN-03 — Qué se le debe a un proveedor

La condición "vendida y sin rendir" está copiada en seis lugares. MUST vivir en la vista `v_linea_pendiente_rendir`
(`security_invoker`), con el criterio de hoy: proveedor, sin rendición, no excluida, monto mayor a 0, venta registrada y
no devuelta. La consumen `preview_rendicion`, `sp_generar_rendicion`, `v_perfil_proveedor`, `rf_finanzas_posicion`,
`fn_modulo_tiene_estado_vivo` e `interno.fn_deuda_proveedores`.

La deuda vive en `interno.fn_deuda_proveedores(p_tenant uuid)`, una fila por proveedor, también los dados de baja: líneas y
monto pendientes de rendir, monto rendido sin pagar y total. La consumen `rf_finanzas_posicion`, que suma los totales, y
`rf_deuda_proveedor(p_id_proveedor uuid)` (nueva), que lee `lib/dal/inventario/proveedor.ts`. La app no suma líneas.

La ficha muestra:

| Tarjeta | Cifra | Se ve con |
| --- | --- | --- |
| "Le debés por consignación" / "Vendido y todavía sin pagarle" | Pendiente de rendir + rendiciones sin pagar | `ver_costos` o `rendiciones.ver` |
| "Mercadería suya sin vender" / "N ítems a costo, en tu local o con revendedores. No es deuda hasta que se vende." | Valor del stock consignado, como hoy | `ver_costos` |

`deuda_total_consignacion` desaparece del tipo. `tieneDeudaPendiente` usa la cifra nueva.

- **Feliz**: G3.
- **N1**: suma de las fichas de todos los proveedores = `deuda_proveedores` de Reportes.
- **N2**: sin los dos permisos → ninguna tarjeta y `null` en los datos, nunca 0.
- **N3**: solo `rendiciones.ver` → ve la deuda y no el valor de la mercadería.
- **N4**: línea excluida a mano de la rendición → no suma.
- **N5**: la cantidad de líneas y el total de `sp_generar_rendicion` no cambian respecto de hoy en este slice.
- **N6**: proveedor con más de 1.000 líneas pendientes → el total es exacto.
- **N7**: proveedor dado de baja con deuda → su ficha la muestra y Reportes la suma.

### Slice B — Cambios de prenda

### REQ-CN-04 — La deuda sigue a la prenda entregada

`sp_registrar_cambio` MUST guardar `id_proveedor` en la línea nueva. `fn_sellar_costo_cambio` conserva sus controles y MUST
llamar a `interno.fn_sellar_costo_venta_nucleo` con la venta de esa línea, sin copiar su criterio: esa función ya sella solo
lo que falta. `v_linea_pendiente_rendir` MUST excluir las líneas originales de un cambio. Las dos cosas van en la **misma migración**: por separado, la deuda se pierde o se duplica.

- **Feliz**: G4 y sus dos variantes.
- **N1**: la línea original ya está rendida → `detalle-ya-rendido`, como hoy.
- **N2**: la rendición del proveedor original no trae la prenda que volvió; la del otro sí trae la que salió.
- **N3**: la prenda que volvió se vende de nuevo → se debe una vez, por la venta nueva.
- **N4**: la prenda entregada tiene costo pendiente → `item-costo-pendiente`, sin cambios a medias.
- **N5**: anular la venta después del cambio → no se debe ninguna de las dos.
- **N6**: `sp_perdida_incobrable_venta` cuenta el costo de la prenda entregada y no el de la que volvió.
- **N7**: quien registra el cambio sin `ver_costos` puede hacerlo y no recibe el costo en la respuesta.

### REQ-CN-05 — Cuánto se cobra en un cambio

La diferencia la calcula solo la base, en `interno.fn_diferencia_cambio`:

| Caso | Diferencia |
| --- | --- |
| Mismo `id_producto` que la línea que vuelve | 0 |
| Otro producto | `producto.precio_venta` de hoy − lo pagado por la prenda que vuelve |

`cambio_venta` suma dos columnas:

- `id_detalle_entregado`, único: la línea que creó ese cambio. Sin eso, si una prenda sale, vuelve y sale otra vez en la
  misma venta, no se sabe qué cambio la entregó. `v_linea_venta` y `v_linea_venta_descuento` MUST unir por esta columna, y no
  por ítem ni por fecha y hora.
- `total_pagado`: lo pagado en total por la prenda entregada = lo pagado por la que vuelve + la diferencia de este cambio.

**Lo pagado por una prenda** es el `total_pagado` del cambio que entregó su línea; si no la entregó un cambio, el precio de la
línea. MUST calcularse en un solo lugar, `interno.fn_pagado_por_linea`, que usan el cambio y la devolución. Mirar solo la
diferencia del último cambio pierde las anteriores desde el tercer paso.

La migración completa las dos columnas en los cambios existentes, en orden de fecha. En la oficial hoy no hay ninguno.

La pantalla MUST pedir la diferencia a la base (`rf_diferencia_cambio`) y no calcularla. Con diferencia 0 no pide medio ni cuenta.

- **Feliz**: G5 a, b, c, e, f y h.
- **N1**: G5 d y g → `diferencia-negativa-no-permitida`. El mensaje MUST decir "a lo que ya pagó" y no "al original".
- **N2**: el precio cambió entre que la pantalla lo mostró y se confirmó → la acción manda la diferencia vista en `p_diferencia_vista numeric default null`, al final; si no coincide, `precio-cambio` y no se guarda nada. Con nulo no se compara: así la versión publicada sigue andando entre la migración y el push.
- **N3**: producto entregado sin precio, y es otro producto → `precio-no-resoluble`. Si es el mismo producto, se permite.
- **N4**: la prenda A sale, vuelve y sale de nuevo → `v_linea_venta` da una fila por línea.
- **N5**: canal revendedora: mismas cuentas; la diferencia va a la cuenta del revendedor.
- **N6**: dos cambios simultáneos de la misma línea → uno solo; el otro, `detalle-ya-cambiado`.
- **N7**: prenda de otro tenant → `item-not-found`.
- **N8**: `v_linea_venta_descuento` sigue la cadena de cambios: si se devuelve la última prenda entregada, el descuento de la línea original deja de contar.

### REQ-CN-06 — La diferencia se cobra como una venta

En canal local, `pago_venta` MUST guardar `costo_cobro`, `neto_acreditado`, `fecha_acreditacion` y `desglose_costo` según
`sp_calcular_costo_cobro`, igual que `fn_registrar_venta_nucleo` para un pago en una cuota. La fecha es `fn_hoy_tenant()` más los días de acreditación.

- **Feliz**: G6.
- **N1**: cuenta dada de baja o de otro tenant → `cuenta-destino-invalida`.
- **N2**: el mismo monto, medio y cuenta en una venta y en un cambio → los cuatro campos iguales.
- **N3**: Reportes muestra el neto en "por acreditar" hasta la fecha, y después como acreditado.
- **N4**: el cambio y el total de la venta: `venta.total` no cambia, como hoy.

### REQ-CN-07 — Devolver en una venta con cambio (DR-CN-14)

`sp_registrar_devolucion_cliente` MUST reintegrar lo pagado por la prenda devuelta (`interno.fn_pagado_por_linea`, REQ-CN-05). El total de la venta MUST considerarse con las diferencias sumadas, y `devolucion_venta.monto` guardar ese mismo valor.

- **Feliz**: G7, en los dos órdenes, y G7 bis (cadena de tres pasos).
- **N1**: devolver todo → el reintegro total es igual a lo pagado, nunca más.
- **N2**: venta sin cambios → todo igual que hoy.
- **N3**: en Reportes, después de devolver todo, las ventas netas de esa operación dan 0. Revisar los otros lectores de `devolucion_venta.monto`: si alguno ya suma la diferencia por su cuenta, **PARAR y avisar**.

### Slice C — Reservas y prendas comprometidas

### REQ-CN-08 — La reserva vence sola

Una reserva bloquea solo si la reserva y la línea están activas y `fecha_vencimiento > now()`. Esa condición, y la de
prenda apartada para el proveedor, MUST vivir en `interno.fn_bloqueo_items(p_tenant uuid, p_ids uuid[])`, que devuelve
por ítem el motivo y la reserva. La app la lee por `rf_bloqueo_items`.

`detalle_reserva` admite una sola línea activa por ítem, así que antes de volver a comprometer una prenda MUST cerrarse su
reserva vencida: `interno.fn_cerrar_reservas_vencidas(p_tenant uuid, p_ids uuid[])` la marca vencida entera y audita.
Se llama **antes** de bloquear los ítems y toma las reservas en orden de `id_reserva`.

Una reserva activa pasada de fecha MUST mostrarse "Vencida" en el listado, su ficha, la ficha del cliente y Nueva venta, sin
escribir en la base, y sin botón "Vender". Se eliminan el botón "Purgar vencidas", su acción, `spVencerReservas` y el tema de
ayuda. `sp_vencer_reservas` se borra en una **migración posterior al push**: antes, el botón publicado fallaría.

- **Feliz**: vence a las 18 h; a las 18:01 la prenda se vende, se reserva para otro o se da de baja sin pasos previos.
- **N1**: vender indicando una reserva que venció con el carrito abierto → `reserva-vencida`: "La reserva venció. Volvé a cargar las prendas: se cobran al precio de hoy."
- **N2**: se vende parte de una reserva → las líneas no vendidas quedan canceladas y esas prendas, libres.
- **N3**: migración de datos: líneas activas de reservas ya cerradas pasan al estado de su reserva; si está convertida en venta, a canceladas. En la oficial hoy no hay reservas.
- **N4**: dos personas reservan a la vez la prenda de una reserva vencida → una sola lo logra, la otra recibe `item-ya-reservado`, sin `40P01`.
- **N5**: producto cuya única reserva venció → se puede dar de baja (`sp_set_producto_activo`).
- **N6**: el filtro "activas" y el aviso "vencen pronto" no incluyen vencidas; el filtro "vencidas" sí las incluye.
- **N7**: una cuota vencida no se cierra ni se borra por fecha.

### REQ-CN-09 — La reserva congela el precio

`sp_calcular_precio_venta_snapshot` suma al final `p_id_detalle_reserva uuid default null`. Con una línea vigente de ese
producto, la base del cálculo es el menor entre el precio reservado y el de hoy; descuentos y recargos se aplican sobre esa
base. Un precio reservado de 0 significa "no tenía precio" y se ignora. `fn_registrar_venta_nucleo` lo pasa él mismo: MUST NOT confiar en lo que mande la pantalla.

`NuevaVentaView.tsx` tiene 2.161 líneas y un tope de 2.170: antes de sumarle nada MUST extraerse un componente, sin subir el tope.

El carrito y la ficha de la reserva muestran el precio que se va a cobrar, con "Precio reservado" cuando es el que rige.

- **Feliz**: G8.
- **N1**: en la misma venta, otra unidad del producto que no está en la reserva → precio de hoy.
- **N2**: línea de otra reserva, de otro producto o de otro tenant → se ignora, precio de hoy.
- **N3**: el producto se quedó sin precio y la reserva sí tiene → se cobra el reservado.
- **N4**: el total del carrito es igual al guardado, con y sin recargo.
- **N5**: sin el parámetro, el resultado es idéntico al de hoy. Se borra la firma anterior.

### REQ-CN-10 — Prendas comprometidas

Todas consumen `fn_bloqueo_items`:

| Operación | Reservada | Apartada para el proveedor |
| --- | --- | --- |
| Vender (`fn_registrar_venta_nucleo`, búsqueda por código) | `item-en-reserva`, salvo su propia reserva | `item-ya-en-consignacion-pendiente` |
| Reservar (`sp_crear_reserva`) | `item-ya-reservado` | `item-ya-en-consignacion-pendiente` |
| Entregar en un cambio (`sp_registrar_cambio`) | `item-en-reserva` | `item-ya-en-consignacion-pendiente` |
| Dar de baja (`sp_registrar_ajuste_inventario`) | `item-en-reserva` | `item-ya-en-consignacion-pendiente` |
| Entregar a un revendedor o apartar para el proveedor | como hoy | como hoy |

- **Feliz**: cancelada la reserva o quitada de la devolución al proveedor, la operación se puede hacer.
- **N1**: una celda, un test.
- **N2**: ajuste de inventario sin dar de baja → permitido.
- **N3**: `sp_stock_por_talle` y la búsqueda de Nueva venta no ofrecen unidades apartadas; si no queda ninguna libre, `sku-sin-stock-libre`.
- **N4**: reservar y vender a la vez → gana una; nunca quedan las dos.
- **N5**: confirmar la devolución al proveedor de la prenda apartada → funciona.
- **N6**: el portal del revendedor vende como hoy.

### Slice D — Usuarios

### REQ-CN-11 — Siempre queda un administrador

`sp_toggle_usuario_activo`, `sp_update_usuario`, `sp_eliminar_usuario` y `sp_update_rol_permisos` MUST, en este orden:

1. Controlar el permiso, bloquear la fila del tenant y volver a controlar el permiso: pudo perderlo mientras esperaba.
2. Si la operación le quita la administración a alguien que la tiene, llamar a `interno.fn_exigir_otro_administrador(p_tenant, p_id_usuario, p_id_rol)`,
   que cuenta a los **otros** administradores (DR-CN-13), sin ese usuario o sin los de ese rol. Si no hay, `ultimo-administrador`.
3. Recién entonces guardar.

MUST NOT contar después de guardar: quien se quita su propio permiso deja de ver a los demás por la RLS, la cuenta da cero y
se bloquea aunque haya otro. `toggleUsuarioEstadoAction` MUST validar con zod.

- **Feliz**: con dos administradores, uno desactiva al otro.
- **N1**: desactivarse a uno mismo → `no-podes-desactivarte`, aunque haya otros. El botón no aparece en la fila propia.
- **N2**: quitarle el rol, cambiárselo o eliminar al último → `ultimo-administrador`.
- **N3**: quitar "editar" en Administración del único rol que lo tiene → `ultimo-administrador`.
- **N4**: dos administradores se desactivan entre sí a la vez → uno solo lo logra; el otro recibe `no-permission`.
- **N5**: el otro administrador está inactivo o eliminado → no cuenta.
- **N6**: usuario de otro tenant → `usuario-not-found` y no se modifica; `sp_update_usuario` MUST filtrar por tenant en su código.
- **N7**: con otro administrador activo, uno se cambia a un rol sin Administración, o le quita todos los permisos de Administración a su propio rol → se guarda.
- **N8**: desactivar a alguien que no es administrador, o cambiarle el rol → nunca da `ultimo-administrador`.
- **N9**: estado inválido en la acción → fallo de validación, sin llegar a la base.

Mensajes: "No podés desactivar tu propio usuario." · "Tiene que quedar al menos un administrador activo."

## 2. Matriz de permisos

Ninguna función cambia el permiso que exige hoy, salvo que la fila lo diga.

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `rf_finanzas_posicion`, `rf_finanzas_flujo` | ok | `no-permission`; costos `null` sin `ver_costos` | `no-permission` | revendedores 0 | solo lo propio |
| `rf_totales_panel_revendedoras`, `rf_cuenta_corriente_revendedora` | ok | como hoy | como hoy | como hoy | 0 filas |
| `v_linea_pendiente_rendir`, `v_perfil_proveedor` | filas propias | 0 filas sin `ver_costos` ni `rendiciones.ver` | 0 filas | como hoy | 0 filas |
| `rf_deuda_proveedor` (nueva) | `inventario.ver_costos` o `rendiciones.ver` | `no-permission` | `no-permission` | No aplica | 0 filas |
| `rvp_mi_cuenta` (DEFINER, ya existe) | — | — | solo lo suyo | como hoy | 0 filas |
| `preview_rendicion`, `sp_generar_rendicion` | ok | `no-permission` | rechazo | `module-disabled` | 0 filas / `sin-lineas-pendientes` |
| `sp_registrar_cambio` | ok | `no-permission` | `no-permission` | canal revendedora: `modulo-revendedoras-deshabilitado` | `detalle-venta-not-found` |
| `rf_diferencia_cambio` (nueva) | el que exige `sp_registrar_cambio` | `no-permission` | `no-permission` | igual que el cambio | `detalle-venta-not-found` |
| `fn_sellar_costo_cambio` (DEFINER, ya existe) | ok | `no-permission` | `no-permission` | No aplica | `detalle-venta-not-found` |
| `sp_registrar_devolucion_cliente` | ok | `no-permission` | rechazo | No aplica | `detalle-venta-not-found` |
| `sp_perdida_incobrable_venta` | ok | `no-permission`; costos `null` sin `ver_costos` | rechazo | No aplica | sin datos |
| `sp_crear_reserva` | ok | `no-permission` | rechazo | No aplica | `item-not-found` |
| `sp_registrar_venta` | ok | `no-permission` | `no-permission` | como hoy | `item-not-found` |
| `sp_calcular_precio_venta_snapshot` | ok | acotada por RLS | precio de hoy | No aplica | `sin-precio-lista` |
| `rf_bloqueo_items` (nueva) | `ventas.ver` o `consignaciones.ver` | `no-permission` | `no-permission` | No aplica | 0 filas |
| `sp_registrar_ajuste_inventario`, `sp_set_producto_activo` | ok | `no-permission` | rechazo | No aplica | `*-not-found` |
| `sp_toggle_usuario_activo`, `sp_update_usuario`, `sp_eliminar_usuario`, `sp_update_rol_permisos` | ok | `no-permission` | `no-permission` | No aplica | `*-not-found` |

Las `interno.*` no se exponen por PostgREST: test de que `authenticated` no puede llamarlas por RPC.

## 3. Cifras financieras

| Cifra | Fecha que la imputa | Criterio | Fuente |
| --- | --- | --- | --- |
| Vencido, vence este mes | `fecha_vencimiento` contra hoy de la tienda | Saldo impago; mes = de hoy a fin de mes | `rf_finanzas_posicion` |
| Por acreditar | `fecha_acreditacion` | Neto, sin convertir de zona | `rf_finanzas_flujo` |
| Deuda de revendedores | Saldo a hoy | Suma de saldos positivos | `interno.fn_deuda_revendedoras` |
| Deuda con el proveedor | Saldo a hoy | Vendido sin rendir + rendido sin pagar | `interno.fn_deuda_proveedores` |
| Costo y deuda de un cambio | Fecha del cambio | De la prenda entregada | `detalle_venta_costo`, `detalle_venta_rendicion` |
| Diferencia de un cambio | Fecha del cambio; caja, la de acreditación | Precio de hoy − lo pagado; 0 si es el mismo producto | `cambio_venta`, `pago_venta` |
| Reintegro | Fecha de la devolución | Lo pagado por la prenda, con todos sus cambios | `reintegro_cliente`, `devolucion_venta` |
| Venta de una reserva | Fecha de la venta | Menor entre reservado y de hoy, con recargos y descuentos | `sp_calcular_precio_venta_snapshot` |

Golden: `specs/golden.md`, aprobado el 2026-12-28.

## 4. INVOKER contra RLS restrictiva

- **Todo es INVOKER**, menos `fn_sellar_costo_cambio` y `rvp_mi_cuenta`, que ya son DEFINER y están en la lista cerrada. No se suma ningún DEFINER.
- **Satélites**: `sp_registrar_cambio` no lee costos; los sella `fn_sellar_costo_cambio`. `rf_diferencia_cambio` usa solo precios.
- **`fn_deuda_revendedoras`**: quien ve Reportes sin permiso de revendedores puede recibir menos filas por la RLS. Test con ese rol: Reportes MUST dar lo mismo o `null`, nunca un número parcial. Si la RLS lo impide, **PARAR y preguntar**.
- **`fn_deuda_proveedores`**: las líneas y las rendiciones se leen con `ver_costos` o `rendiciones.ver`; sin ninguno, `rf_finanzas_posicion` MUST dar `null` y no 0.
- **`fn_bloqueo_items`**: `detalle_reserva` y `consignacion_detalle` no se filtran por permiso, solo por tenant y revendedora. Un vendedor sin `consignaciones.ver` recibe el motivo y no los datos de la devolución. En el portal el núcleo ya corre dentro de una función DEFINER: test de que ahí también bloquea.
- **`fn_exigir_otro_administrador`**: `usuario` y `rol` se leen con algún permiso de Administración. Quien la llama lo tiene **antes** de guardar y puede perderlo después; por eso cuenta antes.

## 5. Migraciones

- Una por slice, con el siguiente número libre al momento de escribirla. El slice C lleva otra, posterior al push, que solo borra `sp_vencer_reservas`.
- La versión publicada tiene que seguir andando entre la migración y el push: parámetros nuevos opcionales y al final, y nada que la app publicada llame se borra antes.
- `pnpm sp:last <nombre>` antes de tocar cada función; mostrar solo el diff buscado. Rige lo que haya en main ese día.
- `-- DOWN:` ejecutable. El de `cambio_venta` borra las dos columnas; el de la migración posterior recrea `sp_vencer_reservas`; los estados de reservas no se restauran.
- Cambios de firma: borrar la anterior y repetir `revoke` y `grant`.
- Orden de candados: tenant (solo usuarios), reservas, ítems por `id_item`, producto.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `interno.fn_deuda_revendedoras`, `v_linea_pendiente_rendir`, `interno.fn_deuda_proveedores`, `interno.fn_pagado_por_linea`, `interno.fn_diferencia_cambio`, `interno.fn_bloqueo_items`, `interno.fn_cerrar_reservas_vencidas`, `interno.fn_exigir_otro_administrador` | Las funciones de cada requisito | Una regla, un lugar |
| `lib/reservas/dominio/estado.ts` | Listado, ficha, cliente, Nueva venta | Estado a mostrar según la fecha; puro. Antes, buscar si ya existe algo igual |
| `lib/dal/reservas/reserva.ts` | Las dos búsquedas por código | `getReservasActivasDeItems` pasa a leer `rf_bloqueo_items` |
| `lib/validation/acceso.ts` (existe) | `toggleUsuarioEstadoAction` | Junto a `eliminarUsuarioSchema` |

Slugs nuevos: `reserva-vencida`, `precio-cambio`, `ultimo-administrador`, `no-podes-desactivarte`. Van en `lib/errores/mensajes.ts` y su inventario.
Ayuda: proveedores, cambios, reservas, reportes y usuarios en `lib/ayuda/guia/`.
