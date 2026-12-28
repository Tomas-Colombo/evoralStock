# Spec — producto-baja-no-vendible / inventario, ventas, precios

**Change**: `producto-baja-no-vendible` · **Requisitos**: `REQ-PBAJA-01…08` · **Decisiones**: `DR-PBAJA-01…09`

**Origen.** En Glam, dar de baja la regla "VIKO PERLAS" (21/12/2026) marcó como
desactualizados los 38 productos activos cargados hasta entonces; 37 ya tenían
el precio correcto. Al revisarlo apareció que un producto dado de baja se puede
seguir vendiendo, y la tienda usa la baja para sacar productos duplicados o mal
cargados.

**Decisiones**

- **DR-PBAJA-01**: un producto dado de baja no se vende ni se compromete. Reemplaza
  la regla de `a522dfe` ("las unidades en stock se pueden seguir vendiendo").
- **DR-PBAJA-02**: la prohibición vive en `interno.fn_transicion_item_producto_nucleo`,
  por donde pasan la venta local, la del portal, el cambio y la entrega a
  revendedora. MUST NOT copiarse en cada `sp_*` de venta.
- **DR-PBAJA-03**: no se da de baja un producto con unidades comprometidas.
- **DR-PBAJA-04**: la revaluación USD saltea los productos dados de baja; se ponen al día al reactivarlos.
- **DR-PBAJA-05**: la marca `precio_venta_desactualizado` se decide comparando el
  precio actual con el proyectado. Si quien opera no ve costos **o no ve márgenes**,
  no se puede comparar y se marca (conservador). Un producto sin costo vigente no tiene
  proyectado: conserva la marca que tenía.
- **DR-PBAJA-06**: al dar de baja un producto con stock, la persona elige qué pasa con
  las unidades: **error de carga** (nunca existieron; no afectan la ganancia) o
  **pérdida** (existían; su costo resta en "bajas de inventario" del período). En los dos
  casos salen del stock. No hay una tercera opción que las deje en stock.
- **DR-PBAJA-07**: la salida de las unidades es definitiva (`baja` no tiene transiciones
  de salida). Reactivar el producto no las devuelve: se cargan con un ingreso nuevo.
  Aprobado por la persona el 23/12/2026.
- **DR-PBAJA-08**: a un producto dado de baja no le entra stock nuevo. Las unidades que
  vuelven por una anulación o una devolución sí quedan `disponible` (REQ-PBAJA-01 N7):
  para sacarlas se reactiva el producto y se lo vuelve a dar de baja.
- **DR-PBAJA-09**: orden de bloqueo de la baja: **primero las unidades, después el producto**.
  La venta, la reserva y el cambio bloquean la unidad y recién después el producto (por la FK
  de `detalle_venta` y `detalle_reserva`). Al revés, las dos operaciones se esperan entre sí y
  Postgres cancela una con un error crudo.

## 1. Requisitos

### REQ-PBAJA-01 — Un producto dado de baja no se puede vender

La transición de una unidad a `vendido`, o de `disponible` a `en_revendedora`,
MUST rechazarse con `producto-dado-de-baja` si su producto tiene `activo = false`.
El resto de las transiciones MUST NOT cambiar. `activo` se lee en una sentencia aparte,
después de bloquear la unidad.

- **Feliz**: producto activo → venta local, venta del portal, cambio y entrega a revendedora funcionan igual que hoy.
- **N1**: `sp_registrar_venta` con una unidad de un producto dado de baja → `producto-dado-de-baja`; no queda venta, pago ni movimiento.
- **N2**: una venta con una unidad activa y otra dada de baja → rollback total.
- **N3**: `sp_registrar_cambio` entregando una unidad dada de baja → `producto-dado-de-baja`; el ítem original sigue `vendido`.
- **N4**: `sp_registrar_venta_revendedora` con una unidad `en_revendedora` de un producto dado de baja (caso armado con service role) → `producto-dado-de-baja`.
- **N5**: `sp_confirmar_consignacion_revendedora` sobre un borrador cuyo producto se dio de baja después → `producto-dado-de-baja`.
- **N6**: `sp_transicion_item_producto` por RPC directo a `vendido` → `producto-dado-de-baja`.
- **N7**: anular la venta, registrar la devolución o devolver al proveedor una unidad de un producto dado de baja → sigue permitido.
- **N8**: ítem de otro tenant → `item-not-found`, sin revelar si el producto está de baja.

### REQ-PBAJA-02 — Un producto dado de baja no se puede reservar

`sp_crear_reserva` MUST rechazar con `producto-dado-de-baja`. No pasa por el
núcleo de transición: la unidad reservada sigue `disponible`.

- **Feliz**: producto activo → la reserva se crea igual que hoy.
- **N1**: unidad de un producto dado de baja → `producto-dado-de-baja`; no queda la cabecera de la reserva.
- **N2**: baja y reserva simultáneas sobre la misma unidad → gana una sola; nunca queda una reserva activa sobre un producto dado de baja.
  Las dos bloquean primero la unidad (DR-PBAJA-09). Si gana la baja, la reserva falla con
  `item-no-disponible-para-reserva`; si gana la reserva, la baja falla con
  `producto-con-unidades-comprometidas`. Ninguna MUST fallar con `40P01` (deadlock).
  El chequeo de `activo` va en una sentencia aparte, después de bloquear la unidad.

### REQ-PBAJA-03 — Baja y reactivación por `sp_set_producto_activo`

La baja y la reactivación MUST pasar por
`sp_set_producto_activo(p_id_producto uuid, p_activo boolean, p_motivo_stock text default null, p_unidades_esperadas integer default null, p_ip inet default null) returns jsonb`,
que devuelve `{activo, unidades_dadas_de_baja, costo_revaluado}`. `updateProducto` y `updateProductoSchema` MUST NOT aceptar `activo`.

El motivo se guarda en una columna nueva, `item_producto.motivo_baja text null`,
con check `in ('perdida', 'error_carga')`, que solo puede tener valor en estado `baja`.
`null` en una unidad ya dada de baja significa pérdida, como hasta hoy. MUST NOT hacerse
backfill: `rf_finanzas_resultados` fecha la pérdida por `updated_at`, y un `update`
masivo movería pérdidas viejas al mes actual.

Orden de la baja (DR-PBAJA-09):

1. Permiso y tenant.
2. Bloquear las unidades `disponible` del producto con `for update`, en orden de `id_item`.
3. Bloquear el producto con `for update`.
4. Si ya estaba dado de baja, terminar sin cambios (N4).
5. En sentencias nuevas, volver a contar las disponibles y buscar comprometidas. Recién
   ahí validar motivo, cantidad esperada y máximo.
6. Cambiar el producto y las unidades, grabar `motivo_baja` y auditar.

La reactivación bloquea solo el producto. Quedan dos choques raros sin cubrir: una venta o
reserva con dos o más unidades del mismo producto bloqueadas en otro orden, y un ingreso que
en ese momento le pone costo a unidades viejas que no lo tenían. En los dos, Postgres cancela
una de las operaciones completa, sin datos a medias.

- **Feliz (baja sin stock)**: pone `activo = false` y audita `'baja'`. No pide motivo.
- **Feliz (baja con stock)**: pasa cada unidad `disponible` a `baja` por el núcleo de transición, en orden de `id_item`, y graba `motivo_baja`. Producto y unidades cambian en la misma transacción. La auditoría incluye motivo y cantidad.
- **Feliz (reactivación)**: pone `activo = true` y audita `'reactivar'`. Si el costo vigente es USD con original, la cotización está vigente y quien opera tiene `precios.editar_cotizacion` e `inventario.ver_costos`, aplica el costo nuevo con `sp_aplicar_ultimo_costo` (motivo `'reactivacion'`). Después refresca la marca de precio (REQ-PBAJA-05).
- **N1**: sin `inventario.editar`, o sesión revendedora → `no-permission`.
- **N2**: producto inexistente o de otro tenant → `producto-not-found`.
- **N3**: con unidades comprometidas → `producto-con-unidades-comprometidas`; no cambia ni el producto ni ninguna unidad. Son comprometidas las unidades `reservado`, `en_revendedora` o `devuelto_cliente`, las de una `detalle_reserva` activa y las de una consignación (a proveedor o a revendedora) sin cerrar.
- **N4**: ya estaba en el estado pedido → no cambia nada, no audita y no revalúa (idempotente).
- **N5**: reactivar sin permisos de costo, o sin cotización vigente → se reactiva igual, con `costo_revaluado = false`. MUST NOT fallar.
- **N6**: reactivar un producto cuyo costo y precio ya están al día, con `inventario.ver_costos` y `precios.ver_margenes` → no queda marcado como desactualizado.
- **N7**: baja con stock y sin motivo, o con un motivo desconocido → `motivo-baja-invalido`.
- **N8**: el stock disponible no coincide con `p_unidades_esperadas` (alguien vendió o cargó mientras el cuadro estaba abierto), o hay stock y `p_unidades_esperadas` es `null` → `stock-cambio`, sin cambios. Es una acción irreversible: no se ejecuta sobre una cantidad que la persona no vio.
- **N9**: reactivar después de una baja con stock → las unidades siguen en `baja`.
- **N10**: reactivar sin `inventario.ver_costos` o sin `precios.ver_margenes` → se reactiva y queda marcado como desactualizado (DR-PBAJA-05).
- **N11**: baja y venta simultáneas de la misma unidad → gana una sola, nunca con `40P01`. Si gana la venta, la baja devuelve `stock-cambio`; si gana la baja, la venta falla y no deja venta ni pago.
- **N12**: baja de un producto con 500 unidades, con el rol `authenticated` → termina dentro de su `statement_timeout` (8 s). El test lleva timeout explícito. Si no entra, PARAR y preguntar.
- **N13**: más de 500 unidades disponibles → `baja-excede-maximo`, sin cambios. Es el mismo máximo que `MAX_UNIDADES_OPERACION` (`lib/inventario/dominio/limites.ts`); el test toma el número de esa constante para que no se separen.
- **N14**: unidad que volvió a `disponible` por anular una venta de un producto dado de baja → reactivar y volver a dar de baja la saca del stock.

### REQ-PBAJA-04 — La revaluación USD saltea los productos dados de baja

`sp_revaluar_costos_usd_vigentes` y `countProductosCostoUsdVigentes` MUST considerar solo productos activos.

- **Feliz**: un activo y uno dado de baja, ambos en USD → `revaluados = 1`; el de baja conserva `costo_producto` e `item_costo`.
- **N1**: sin `precios.editar_cotizacion` + `inventario.ver_costos` → `no-permission` (sin cambios).
- **N2**: un producto dado de baja con costo USD sin original → no suma en `omitidos_sin_original`.
- **N3**: el número del cuadro de confirmación coincide con lo que después procesa el SP.
- **N4**: ejecutar dos veces seguidas → la segunda informa `sin_cambios` y no genera historial.

### REQ-PBAJA-05 — Las reglas de margen marcan solo lo que cambia

> Reemplazado en parte por `precios-regla-unica` (REQ-PRE-02, slice 2): sin regla no hay proyectado y el producto no se marca.

`sp_marcar_precio_desactualizado_by_regla` MUST marcar únicamente productos activos
cuyo precio cambia por la regla creada o dada de baja. Conserva firma y permisos.

Se apoya en un helper INVOKER, `interno.fn_refrescar_marca_precio(p_tenant uuid, p_ids uuid[])`,
que para cada producto activo fija
`precio_venta_desactualizado` así:

| Situación | Marca |
| --- | --- |
| Quien opera no tiene `inventario.ver_costos` o no tiene `precios.ver_margenes` | `true` |
| Tiene los dos y el producto no tiene costo vigente | No se toca |
| Tiene los dos y hay costo vigente | `precio_venta is distinct from proyectado` |

Los permisos MUST consultarse con `auth_tiene_permiso`, no deducirse de que falte la fila:
sin `ver_margenes` la RLS esconde la regla, el proyectado daría el costo y se marcaría un
precio correcto. El proyectado da lo mismo que `sp_control_de_precios` (redondeado a 2; sin
regla, el costo) y se calcula con `fn_calcular_precio_con_margen`, sin copiar la fórmula.

Productos que se refrescan:

- **Alta**: aquellos cuyo `resolver_regla_margen` devuelve la regla nueva.
- **Baja**: los que tienen esa regla en `id_regla_margen_aplicada`, más los que ya
  estaban marcados. Lo segundo limpia el caso de crear una regla mal, borrarla y rehacerla.

Escenarios:

- **Feliz (caso Glam)**: reglas para los proveedores A y B, precios al día. Dar de baja la de A marca los productos de A y ninguno de B.
- **N1**: sin `precios.crear` ni `precios.eliminar` → `no-permission` (sin cambios).
- **N2**: productos de otro tenant → no se tocan.
- **N3**: crear una regla global cuando todos tienen una regla más específica → 0 marcados.
- **N4**: crear una regla y darla de baja sin aplicarla → los productos vuelven a quedar sin marca.
- **N5**: un producto marcado porque cambió su costo → la baja de una regla ajena no le saca la marca.
- **N6**: quien opera no tiene `inventario.ver_costos` → se marcan los alcanzados y no se desmarca ninguno.
- **N7**: regla de descuento o recargo → 0 marcados (sin cambios).
- **N8**: producto sin costo vigente alcanzado por la regla, con los dos permisos → conserva la marca que tenía.

### REQ-PBAJA-06 — Pantallas, mensajes y ayuda

- **Buscadores de venta y consignación**: por QR, SKU, nombre o `id_producto`, un producto dado de baja devuelve `{ ok: false, reason: 'producto-dado-de-baja' }` antes de pedir talle. Afecta `app/api/ventas/lookup-item/route.ts` y las dos funciones de `lib/dal/revendedoras/lookup.ts`.
  La decisión vive en **una** función pura, `motivoProductoNoOperable`, en `lib/inventario/dominio/codigo.ts`, con su test; los tres buscadores la llaman y MUST NOT repetir la comparación. Por QR, este chequeo va antes que el de estado de la unidad.
  `app/api/consignaciones/lookup-item/route.ts` no cambia: es la devolución al proveedor, que sigue permitida (REQ-PBAJA-01 N7).
- **Ficha, producto con stock**: cuadro con tres acciones. El foco inicial MUST NOT caer en una de las dos bajas, porque no se deshacen. `Modal` ya enfoca su botón "Cerrar", que equivale a "Cancelar": no hace falta modificarlo.
  - Título: "¿Seguro que querés dar de baja este producto?"
  - Texto: "Tiene N unidades en stock. Al darlo de baja salen del inventario y no vuelven si después lo reactivás. Elegí qué pasó con ellas:"
  - **"Dar de baja: cargado por error"** — "Las unidades nunca existieron o están duplicadas. No afecta tus estadísticas de ganancia."
  - **"Dar de baja y registrar como pérdida"** — "Las unidades existían y se perdieron o se rompieron. Su costo se resta de la ganancia de este mes."
  - **"Cancelar"**
- **Ficha, producto sin stock**: la confirmación simple de hoy, sin elegir motivo.
- **Mensajes** en `lib/errores/mensajes.ts` y en el inventario de `mensajes.test.ts`:
  - `producto-dado-de-baja`: "Ese producto está dado de baja. Reactivalo desde su ficha para poder usarlo."
  - `motivo-baja-invalido`: "Elegí qué pasó con las unidades en stock."
  - `stock-cambio`: "El stock cambió mientras tenías el cuadro abierto. Revisá la cantidad y probá de nuevo."
  - `baja-excede-maximo`: "Tiene más de 500 unidades en stock. Dá de baja unidades sueltas hasta llegar a 500 y probá de nuevo."
  - `producto-con-unidades-comprometidas`: "Tiene unidades reservadas, en consignación o en revisión. Resolvelas antes de darlo de baja."
- **Ayuda**:
  - `inventario-producto-baja`: corregir el detalle "Efecto de la baja" y explicar las dos opciones, el bloqueo por unidades comprometidas, que no se le puede cargar stock y cómo sacar una unidad que volvió por una anulación.
  - `precios-control-revaluar-usd`: aclarar que alcanza solo a productos activos. Corregir "Invariante de stock físico": dice que no toca las unidades en stock, pero el SP las actualiza (`p_sincronizar_unidades = true`).
  - "Productos desactualizados": aclarar que solo se marcan los que cambian de precio.
- **N1**: una pantalla de venta abierta antes de la baja → al confirmar muestra el mensaje de `producto-dado-de-baja`, no un error genérico.

### REQ-PBAJA-07 — El error de carga no cuenta como pérdida

`rf_finanzas_resultados` MUST excluir de `bajas_inventario` las unidades con `motivo_baja = 'error_carga'`.

- **Feliz**: baja como `perdida` → `bajas_inventario` sube por el costo de las unidades y `ganancia_final` baja lo mismo.
- **N1**: baja como `error_carga` → `bajas_inventario` y `ganancia_final` no cambian.
- **N2**: una unidad dada de baja antes de este cambio (`motivo_baja` null) → sigue contando como pérdida, en su período original.
- **N3**: una baja individual desde la ficha de la unidad (`sp_registrar_ajuste_inventario`) → sigue siendo pérdida (sin cambios).
- **N4**: las ventas anteriores del producto → no cambian con ninguna de las dos opciones.

### REQ-PBAJA-08 — A un producto dado de baja no le entra stock

`sp_confirmar_ingreso` y `sp_crear_stock_directo`, las dos únicas funciones que insertan en
`item_producto`, MUST rechazar con `producto-dado-de-baja` si algún producto tiene `activo = false`.
El chequeo va **después** de insertar las unidades, en una sentencia aparte: la FK a `producto`
espera a una baja en curso, y la sentencia siguiente ya ve el valor confirmado. Conservan firma
y permisos.

- **Feliz**: ingreso y alta directa de productos activos → igual que hoy.
- **N1**: confirmar un borrador con un producto que se dio de baja después → `producto-dado-de-baja`; el ingreso sigue sin confirmar y no queda ninguna unidad.
- **N2**: ingreso con un producto activo y otro dado de baja → rollback total.
- **N3**: `sp_crear_ingreso_completo` y `sp_crear_ingreso_con_stock` con un producto dado de baja → `producto-dado-de-baja`; no queda la cabecera. Lo heredan de `sp_confirmar_ingreso`: MUST NOT copiarse el chequeo ahí.
- **N4**: `sp_crear_stock_directo` sobre un producto dado de baja → `producto-dado-de-baja`, sin unidades ni costo.
- **N5**: baja e ingreso simultáneos → nunca queda un producto dado de baja con unidades `disponible` de ese ingreso. Con las unidades existentes ya costeadas, ninguna falla con `40P01`.
- **N6**: reconfirmar un ingreso ya confirmado cuyo producto se dio de baja después → sigue devolviendo 0 (idempotente).

## 2. Matriz de permisos

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_set_producto_activo` (nueva) | ok | `no-permission` | `no-permission` | — (núcleo) | `producto-not-found` |
| `rf_finanzas_resultados` | ok | `no-permission` | `no-permission` | sin cambios | 0 filas |
| `sp_crear_reserva` | ok | `no-permission` | `no-permission` | sin cambios | `item-not-found` |
| `sp_confirmar_ingreso` | ok | `no-permission` | `no-permission` | — (núcleo) | `ingreso-not-found` |
| `sp_crear_stock_directo` | ok | `no-permission` | `no-permission` | — (núcleo) | `producto-not-found` |
| `sp_revaluar_costos_usd_vigentes` | ok | `no-permission` | `no-permission` | — (núcleo) | 0 filas |
| `sp_marcar_precio_desactualizado_by_regla` | ok | `no-permission` | `no-permission` | — (núcleo) | 0 filas |
| `interno.fn_transicion_item_producto_nucleo` | hereda del llamador | — | hereda del portal | hereda | `item-not-found` |
| `interno.fn_refrescar_marca_precio` (nueva) | hereda del llamador | — | 0 filas (RLS) | — | 0 filas |

## 3. Cifras financieras

| Cifra | Fecha del evento que la imputa | Criterio | Fuente |
| --- | --- | --- | --- |
| Bajas de inventario y ganancia final | `updated_at` de la unidad (sin cambios) | **Cambia**: suma el costo de las unidades en `baja`, salvo `error_carga` | `rf_finanzas_resultados` |
| Capital propio | Momento de la consulta | Sin cambios de fórmula: las unidades dadas de baja dejan de sumar porque salen del stock | `rf_finanzas_posicion` |

Escenario a mano, aprobado por la persona el 23/12/2026. Producto con 2 unidades a
$10.000 de costo; antes de la baja, capital propio $50.000 y ganancia final del mes $30.000:

| Opción | Bajas de inventario | Ganancia final | Capital propio |
| --- | --- | --- | --- |
| Cargado por error | 0 | 30.000 | 30.000 |
| Registrar como pérdida | 20.000 | 10.000 | 30.000 |

Ninguna de las dos opciones modifica el ingreso original ni lo que se le debe al proveedor.

Los productos dados de baja antes de este cambio ya se borraron en producción
(23/12/2026): no hay datos que regularizar.

## 4. INVOKER contra RLS restrictiva

Todas las funciones nuevas o modificadas son INVOKER. No se agrega ninguna DEFINER.

- **`fn_transicion_item_producto_nucleo`**: la revendedora no ve `producto` por RLS, pero llega por `sp_registrar_venta_revendedora`, que es DEFINER, y lo lee. Filtrar por `p_tenant` explícito. El chequeo es `activo = false`; producto no visible MUST NOT tratarse como dado de baja.
- **`fn_refrescar_marca_precio`**: sin `inventario.ver_costos`, `costo_producto` da 0 filas; sin `precios.ver_margenes`, las reglas de margen dan 0 filas. Por DR-PBAJA-05 los dos casos marcan, nunca desmarcan. `ver_margenes` ya hace falta para crear o dar de baja una regla de margen, pero **no** para reactivar un producto: por eso el helper consulta los dos permisos.
- **`sp_set_producto_activo`**: quien tiene solo `inventario.editar` no lee costos. Consultar los permisos antes de revaluar y seguir sin error si faltan (REQ-PBAJA-03 N5).

## 5. Migraciones

- Una sola migración, con **el siguiente número libre** al momento de escribirla.
- Partir de `pnpm sp:last` para cada función existente y mostrar solo el diff buscado:
  `rf_finanzas_resultados`, `interno.fn_transicion_item_producto_nucleo` (con el schema en el nombre),
  `sp_crear_reserva`, `sp_confirmar_ingreso`, `sp_crear_stock_directo`,
  `sp_revaluar_costos_usd_vigentes`, `sp_marcar_precio_desactualizado_by_regla`.
- Funciones nuevas: `set search_path`, `revoke all … from public, anon`, `grant execute … to authenticated`.
- `-- DOWN:` con la definición anterior completa de las siete, `drop function` de las dos nuevas y `drop column` de `motivo_baja`.
- No toca datos. La aplica la persona con `supabase db push` **antes** de pushear el código. Producción está al día hasta `00191` (verificado el 23/12/2026).

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/dal/inventario/producto.ts` | `app/(app)/inventario/_actions/productos.ts` | Wrapper `spSetProductoActivo`, con `errorDeRpc`. Quitar `activo` de `updateProducto`. |
| `lib/validation/inventario.ts` | la misma action | `cambiarActivoProductoSchema` (`strictObject`: id uuid, activo, motivo y unidades esperadas). |
| `app/(app)/inventario/_actions/productos.ts` | `FichaProductoView.tsx` | `cambiarActivoProductoAction` con las tres compuertas (`inventario.editar`). |
| `app/(app)/inventario/productos/[id]/ficha/_components/BajaProductoButton.tsx` | `FichaProductoView.tsx` | Cuadro de tres acciones sobre `components/ui/Modal`; ninguna otra entidad tiene stock que resolver. |
| `lib/inventario/dominio/codigo.ts` | `app/api/ventas/lookup-item/route.ts`, `lib/dal/revendedoras/lookup.ts` | `motivoProductoNoOperable`: regla pura, una sola vez. Ya es el dominio común de los buscadores. |
| `lib/dal/precios/cotizacion.ts` | Control de precios | Conteo con `producto!inner(activo)`. |
| `tests/db/producto-baja.test.ts` | suite `tests/db` | REQ-PBAJA-01…04, 07 y 08. |
| `tests/db/marca-precio-regla.test.ts` | suite `tests/db` | REQ-PBAJA-05. |

`BajaProductoButton` delega en `components/acciones/BajaReactivarButton.tsx` cuando no hay
stock o el producto está de baja. Ese componente compartido queda sin cambios ni flags.

En `supabase/README.md`: sumar `fn_refrescar_marca_precio` a la lista de núcleos de `interno`, y
una sección corta con `motivo_baja` y el orden de bloqueo de DR-PBAJA-09.

## 7. Orden de trabajo

Un solo slice, TDD. Commits:

1. `feat(db)`: migración y tests de base (REQ-PBAJA-01…05, 07 y 08), con `supabase/README.md`.
2. `feat(inventario)`: action de baja y reactivación, buscadores, conteo, mensajes, ficha y ayuda (REQ-PBAJA-06).

Si un test existente falla porque afirmaba el comportamiento anterior, citar el
requisito que lo reemplaza antes de cambiarlo. Cierre: `pnpm gate:full`.

**Compuertas humanas**

- [x] Aprobar el escenario de pérdida y error de carga (sección 3). OK del 23/12/2026.
- [x] Aplicar la migración en producción. `00192`, 23/12/2026.
- [x] Probar en pantalla: dar de baja con cada opción y mirar Finanzas, intentar vender, reactivar, y crear y borrar una regla por proveedor. OK del 23/12/2026.
