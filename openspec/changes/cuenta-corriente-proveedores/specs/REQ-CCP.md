# Spec — cuenta-corriente-proveedores / inventario, proveedores, reportes

**Change**: `cuenta-corriente-proveedores` · **Requisitos**: `REQ-CCP-01…12` · **Decisiones**: `DR-CCP-01…18`

**Estado**: aprobada por la persona el 2026-12-23. Corregida después de la revisión contra el
código, con las correcciones también aprobadas (§8).

**Origen.** Una tienda compra mercadería y la paga después: a los X días o cuando
el proveedor viene a cobrar. Paga **toda** la mercadería, se haya vendido o no. Hoy
el sistema supone que toda compra se paga al recibirla y no registra deuda ni pagos.

**Qué no es.** No es consignación: la mercadería es propia desde que entra.
Consignaciones y Rendiciones MUST NOT cambiar.

## 0. Decisiones

- **DR-CCP-01 — Condición de pago, no tipo.** `contado` o `cuenta_corriente`. MUST NOT
  agregarse un valor a `tipo_ingreso` ni a `tipo_proveedor`: un ingreso en cuenta
  corriente es una `compra`. `tipoIngresoDeProveedor` no cambia.
- **DR-CCP-02 — El plazo es opcional.** Sin plazo significa "paga cuando viene a cobrar":
  suma al saldo y nunca vence.
- **DR-CCP-03 — La deuda vive en la moneda de la compra.** Los saldos se llevan por
  moneda y MUST NOT sumarse entre sí. Costo y ganancia siguen en pesos como hoy.
- **DR-CCP-04 — Moneda como código de texto** (`ARS`, `USD`) con `check`, sin booleanos
  ni columnas nuevas con la moneda en el nombre. Sumar otra moneda amplía el `check`.
- **DR-CCP-05 — Pago a cuenta del saldo.** Baja primero lo más viejo de esa moneda.
  Opcionalmente se dirige a un cargo puntual: un ingreso o el saldo inicial.
- **DR-CCP-06 — La imputación se calcula, no se guarda.** Saldo = cargos − pagos no
  anulados. Así corregir un costo o anular un pago no obliga a reescribir imputaciones.
- **DR-CCP-07 — El total es un monto a proveedor**: vive en una satélite con policy
  propia. Total incompleto = sin fila, nunca `0` (D-CPC-03).
- **DR-CCP-08 — La condición, la moneda y el vencimiento no son montos**: viven en
  `ingreso_mercaderia`. Si vivieran en la satélite, `rf_finanzas_flujo` (INVOKER) no
  vería la condición y contaría como contado una compra que no se pagó.
- **DR-CCP-09 — El flujo cuenta al pagar.** Una compra en cuenta corriente no resta al
  recibirse; resta cada pago, en los pesos del día del pago.
- **DR-CCP-10 — La diferencia de cambio no entra en la ganancia** en esta entrega.
- **DR-CCP-11 — Los pagos son inmutables.** Un error se anula con motivo y se carga de nuevo.
  Un pago anulado se trata como si nunca hubiera existido, en todos los períodos.
- **DR-CCP-12 — Lo ya cargado queda como contado.** Si una compra que está en el sistema
  sigue impaga, se cambia la condición de **ese ingreso**. El saldo inicial es solo para
  deuda que no está en el sistema: usarlo para una compra ya cargada la restaría dos veces
  del flujo.
- **DR-CCP-13 — Dos funciones `SECURITY DEFINER` nuevas** (§4). La lista es cerrada:
  aprobar esta spec las aprueba.
- **DR-CCP-14 — El vencimiento de una factura por partes es el de la primera parte.**
- **DR-CCP-15 — Pagar de más se permite** y deja saldo a favor. Rechazarlo impediría dejar
  una seña o pagar un ingreso al que le falta un costo. La pantalla avisa antes.
- **DR-CCP-16 — El pago se dirige a un cargo, no a un ingreso.** Así sirve también para el
  saldo inicial. Cada parte de una factura tiene su cargo: el pago dirigido baja esa parte y lo
  que sobra sigue la regla general, del más viejo al más nuevo.
- **DR-CCP-17 — Las reglas de la condición viven en la base, no solo en los `sp_*`.**
  `ingreso_mercaderia` no tiene policies por permiso: cualquier empleado puede escribirla por
  PostgREST. Los triggers de §4 cubren ese camino.
- **DR-CCP-18 — Un solo orden de bloqueo**: proveedor → ingresos → unidades → producto (§4).

**Fuera de alcance**: avisos de vencimiento, devolución de compras al proveedor, caja en
dólares (`cuenta_destino` no tiene moneda), diferencia de cambio como resultado, monedas
fuera de ARS y USD, y cuenta corriente en ingresos sin proveedor.

## 1. Requisitos

### REQ-CCP-01 — Paquete opcional independiente

El módulo `cuenta_corriente` MUST ser un paquete propio (`cuentaCorriente`), que se
enciende y apaga sin relación con `consignacionProveedor`. Con el paquete apagado, las
pantallas y los resultados MUST ser iguales a los de hoy.

- **Feliz**: las cuatro combinaciones (ninguno, solo uno, solo el otro, ambos) funcionan.
- **N1**: apagarlo con saldo distinto de cero en cualquier proveedor y moneda → `modulo-con-estado-vivo`.
- **N2**: apagarlo con un ingreso en cuenta corriente al que le falta un costo → `modulo-con-estado-vivo`.
- **N3**: apagarlo con todo saldado → se apaga; el flujo de meses pasados no cambia y sigue mostrando la fila de pagos si tiene monto.
- **N4**: otro tenant con deuda → no impide apagar el propio.

### REQ-CCP-02 — Permisos propios

| Acción | Permite |
| --- | --- |
| `cuenta_corriente.ver` | Ver saldos, vencimientos y pagos |
| `cuenta_corriente.pagar` | Registrar y anular pagos |
| `cuenta_corriente.editar` | Definir la condición del proveedor, cambiar la de un ingreso y cargar el saldo inicial |

`pagar` y `editar` requieren `ver` por la dependencia que ya existe en
`lib/permisos/dependencias.ts`. El rol Administrador de cada tenant recibe las tres.

- **Feliz**: un vendedor con `inventario.crear` y sin permisos de este módulo carga mercadería; la condición del proveedor se aplica sola y no ve montos.
- **N1**: ese vendedor consulta por PostgREST `cargo_proveedor` y `pago_proveedor` → 0 filas.
- **N2**: con `ver` y sin `pagar`, registrar o anular un pago → `no-permission`.
- **N3**: revendedora → 0 filas en las cuatro tablas nuevas y rechazo en todos los `sp_*`.
- **N4**: `cuenta_corriente.ver` sin `inventario.ver_proveedores` → ve los nombres en Cuenta corriente, pero no entra a `/proveedores`.

### REQ-CCP-03 — Condición habitual del proveedor

`sp_set_condicion_proveedor` MUST guardar condición, plazo opcional (1 a 365 días) y
moneda habitual en `proveedor_condicion_pago`. Sin fila, el proveedor es contado en pesos.
Cambiarla MUST NOT modificar ingresos ya cargados.

- **Feliz**: proveedor en cuenta corriente, 30 días, USD → los ingresos siguientes la toman.
- **N1**: sin `cuenta_corriente.editar` → `no-permission`, aunque tenga `inventario.editar`.
- **N2**: proveedor de otro tenant → `proveedor-not-found`.
- **N3**: módulo apagado → `module-disabled`.
- **N4**: plazo `0`, negativo, mayor a 365 o con condición `contado` → `plazo-invalido`; moneda fuera del catálogo → `moneda-invalida`.

### REQ-CCP-04 — Todo ingreso guarda su condición

Cada ingreso nuevo MUST guardar `condicion_pago`, `moneda` y `fecha_vencimiento` (nula si
no hay plazo; si hay, fecha del ingreso en la zona del tenant + plazo). La base resuelve los
valores: los que manda quien llama o, si no manda, los habituales del proveedor.
Vale para las tres entradas: Nuevo ingreso, Nuevo producto con stock y agregar una parte.

- **Feliz**:
  - Compra a proveedor en cuenta corriente → queda en cuenta corriente sin que el vendedor elija nada.
  - Con `cuenta_corriente.editar`, se cambia la condición de ese ingreso antes de guardar.
  - Ingreso sin costos y sin moneda elegida → toma la moneda habitual del proveedor.
- **N1**: mandar una condición, un plazo o "sin plazo" distintos de los habituales sin `cuenta_corriente.editar` → `no-permission`. Vale también por escritura directa en PostgREST: el `INSERT` con esos valores y el `UPDATE` de condición, vencimiento o moneda (trigger, §4). Al crear, la moneda de la compra la puede elegir quien carga.
- **N2**: agregar una parte → hereda condición, moneda y vencimiento del origen e ignora lo que mande quien llama; un costo en otra moneda → `moneda-ingreso-distinta`. Si el origen es anterior a este cambio (`moneda` nula), hereda la condición y guarda la moneda con la que se carga la parte.
- **N3**: módulo apagado → el ingreso entra como `contado`, también una parte cuyo origen estaba en cuenta corriente; pedir `cuenta_corriente` de forma explícita → `module-disabled`.
- **N4**: `cuenta_corriente` en una consignación o sin proveedor → `condicion-pago-invalida`, también por escritura directa a la tabla (trigger).
- **N5**: se manda un costo sin moneda a un proveedor cuya moneda habitual no es ARS → `moneda-requerida`. Evita guardar pesos como dólares. Con moneda habitual ARS, sin proveedor o con el módulo apagado, un costo sin moneda es en pesos, como hoy.

La moneda "no elegida" MUST llegar a la base como `null`: hoy el DAL la completa con `'ARS'`
(`lib/dal/inventario/ingreso.ts` y `producto.ts`) y taparía la habitual. En Nuevo ingreso y Nuevo
producto, elegir un proveedor propone su moneda habitual.

### REQ-CCP-05 — La deuda nace al confirmar

Al confirmar un ingreso en cuenta corriente, `fn_sellar_cargo_ingreso` MUST crear su cargo
con el total en la moneda del ingreso: suma de cantidad × costo vigente de la línea (última
corrección o, si no hay, el del remito). En USD usa el costo original en dólares, nunca los
pesos divididos por una cotización.

- **Feliz**: 10 unidades a US$ 20 → cargo de US$ 200, sin importar la cotización.
- **N1**: falta el costo de al menos una línea → sin cargo; figura "Falta cargar el costo", nunca `$ 0`. El costo heredado del catálogo no cuenta: es una estimación, no lo que cobró el proveedor.
- **N2**: completar el último costo → crea el cargo. Corregir un costo → recalcula el total, también si ya hay pagos; si queda pagado de más, el proveedor tiene saldo a favor.
- **N3**: ingreso de contado o en consignación → nunca tiene cargo.
- **N4**: ejecutar el sellador dos veces → el mismo cargo, sin duplicar. Si falla, falla toda la operación.
- **N5**: ejecutarlo sobre un ingreso sin confirmar → no hace nada.

### REQ-CCP-06 — Completar costos en la moneda del ingreso

`sp_completar_costo_ingreso` hoy guarda siempre pesos. Si el ingreso tiene `moneda = 'USD'`,
MUST recibir el costo en dólares y la cotización, y guardar ambos. Los ingresos anteriores
(`moneda` nula) y los de pesos MUST comportarse igual que hoy.

- **Feliz**: ingreso en USD sin costo → se completa US$ 20 → guarda US$ 20, la cotización vigente y su equivalente en pesos; el cargo queda en USD.
- **N1**: sin `inventario.cargar_costos` → `no-permission`.
- **N2**: ingreso de otro tenant → `ingreso-not-found`.
- **N3**: ingreso en USD sin cotización disponible → `sin-cotizacion-dolar`.
- **N4**: ingreso en USD y costo solo en pesos → `moneda-ingreso-distinta`.

### REQ-CCP-07 — Registrar un pago

`sp_registrar_pago_proveedor` MUST guardar fecha, moneda de la deuda, monto entregado y su
moneda, cotización (salvo pesos contra deuda en pesos), medio, cuenta opcional, referencia
opcional y cargo puntual opcional (`p_id_cargo`). La base calcula lo aplicado a la deuda y el
equivalente en pesos: MUST NOT aceptarlos de quien llama.

| Deuda | Entrega | Aplicado a la deuda | Equivalente en pesos |
| --- | --- | --- | --- |
| ARS | ARS | monto | monto |
| USD | ARS | `round(monto / cotización, 2)` | monto |
| USD | USD | monto | `round(monto × cotización, 2)` |
| ARS | USD | `round(monto × cotización, 2)` | `round(monto × cotización, 2)` |

La pantalla propone la cotización vigente y permite cambiarla.

- **Feliz**: deuda de US$ 200, entrega $ 150.000 a $ 1.500 → aplica US$ 100 y quedan US$ 100.
- **N1**: sin `cuenta_corriente.pagar` → `no-permission`.
- **N2**: proveedor, cuenta o cargo de otro tenant → `proveedor-not-found`, `cuenta-not-found`, `cargo-not-found`.
- **N3**: módulo apagado → `module-disabled`.
- **N4**: doble clic o reintento con el mismo `p_id_operacion` → un solo pago y el mismo id.
- **N5**: monto `0`, negativo o `NaN`, o que aplicado redondea a `0` → `monto-invalido`; falta la cotización → `cotizacion-requerida`; fecha futura según `fn_hoy_tenant()` → `fecha-invalida`.
- **N6**: cargo de otro proveedor o de otra moneda → `cargo-invalido`. Un ingreso sin valorizar no tiene cargo: la pantalla no lo ofrece como destino.
- **N7**: pago mayor al saldo → se registra y queda saldo a favor (DR-CCP-15).
- **N8**: proveedor dado de baja con deuda → se le puede pagar.

### REQ-CCP-08 — Anular un pago

`sp_anular_pago_proveedor` MUST insertar una fila en `pago_proveedor_anulacion` con motivo
obligatorio. MUST NOT modificar ni borrar el pago.

- **Feliz**: el saldo vuelve al valor anterior y el pago se sigue viendo, marcado como anulado.
- **N1**: sin `cuenta_corriente.pagar` → `no-permission`.
- **N2**: pago de otro tenant → `pago-not-found`.
- **N3**: motivo vacío o de más de 200 caracteres → `motivo-invalido`.
- **N4**: anular dos veces, también en paralelo → `pago-ya-anulado`. `UPDATE` o `DELETE` directo → `pago-proveedor-inmutable`.
- **N5**: eliminar un cargo que tuvo un pago dirigido ya anulado → el pago se conserva y queda sin destino (§4). Si el pago está vigente, el cargo no se puede eliminar → `cargo-con-pagos`.

### REQ-CCP-09 — Saldo inicial

`sp_registrar_saldo_inicial_proveedor` MUST crear un cargo con origen `saldo_inicial`, moneda,
monto, fecha y vencimiento opcional. Hay como máximo uno por proveedor y moneda. Se corrige con
`sp_eliminar_saldo_inicial_proveedor`, que audita el monto eliminado, y cargándolo de nuevo.

La pantalla MUST avisar: "Usalo solo para deuda que no está cargada en Utopía. Si la compra ya
está cargada, cambiá la condición de ese ingreso."

- **Feliz**: suma al saldo sin crear stock, costo ni compras en Reportes.
- **N1**: sin `cuenta_corriente.editar` → `no-permission`.
- **N2**: proveedor de otro tenant → `proveedor-not-found`.
- **N3**: módulo apagado → `module-disabled`.
- **N4**: segundo saldo inicial de la misma moneda → `saldo-inicial-duplicado`; eliminarlo si hay un pago vigente dirigido a él o si el saldo quedaría negativo → `cargo-con-pagos`.

### REQ-CCP-10 — Cambiar la condición de un ingreso confirmado

`sp_cambiar_condicion_ingreso` MUST cambiar condición y vencimiento de un ingreso, y de todas
las partes de su factura, y volver a sellar los cargos. La pantalla avisa que cambia el
movimiento de plata del mes de la compra.

- **Feliz**: compra vieja de contado, todavía impaga → pasa a cuenta corriente, deja de restar en su mes y aparece en el saldo.
- **N1**: sin `cuenta_corriente.editar` → `no-permission`.
- **N2**: ingreso de otro tenant → `ingreso-not-found`; borrador → `ingreso-no-confirmado`.
- **N3**: módulo apagado → `module-disabled`; consignación o sin proveedor → `condicion-pago-invalida`.
- **N4**: pasar a contado con un pago vigente dirigido a cualquiera de sus partes, o si el saldo quedaría negativo → `cargo-con-pagos`.
- **N5**: factura anterior con `moneda` nula → se deduce entre todas sus partes, de la moneda ya guardada o de sus costos: todo USD → USD; todo pesos, o ningún costo cargado → ARS; mezclado → `moneda-ingreso-mezclada`. La deducción MUST hacerla `fn_sellar_cargo_ingreso`.
- **N6**: el mismo caso lo ejecuta alguien con `cuenta_corriente.editar` y sin `inventario.ver_costos` → la misma moneda. Con INVOKER leería 0 costos y una compra en dólares quedaría como deuda en pesos.

### REQ-CCP-11 — Eliminar un ingreso

`sp_cancelar_ingreso` MUST rechazar con `cargo-con-pagos` si el ingreso tiene un pago vigente
dirigido o si sin su cargo el saldo de esa moneda quedaría negativo. Sin cargo no hay bloqueo.
El resto MUST NOT cambiar.

- **Feliz**: sin pagos → se elimina como hoy y el cargo se va con él.
- **N1**: quien elimina no tiene permisos de cuenta corriente → rige el mismo bloqueo; el mensaje no muestra montos.
- **N2**: otro tenant → `ingreso-not-found`, igual que hoy.
- **N3**: ingreso de contado → igual que hoy, con el módulo encendido o apagado.
- **N4**: eliminar y pagar el mismo ingreso en paralelo → se serializan; nunca queda un pago vigente sin su cargo. Con el pago dirigido ya anulado → se puede eliminar.
- **N5**: `DELETE` directo por PostgREST sobre un ingreso en cuenta corriente → rige el mismo bloqueo (trigger, §4).
- **N6**: borrador o ingreso sin valorizar de un proveedor con saldo a favor → se elimina como hoy.

### REQ-CCP-12 — Pantallas y reportes

- **`/cuenta-corriente`** (grupo Finanzas): saldo y vencido por moneda, cantidad de ingresos sin valorizar y proveedores paginados, con búsqueda y filtro "Con deuda / Vencidos / Todos".
- **`/cuenta-corriente/[idProveedor]`**: saldo por moneda, facturas (partes agrupadas) con total, pagado, resta y estado, pagos, "Registrar pago", saldo inicial y condición habitual. Una factura con más de una parte muestra la resta de cada una, y el destino opcional del pago se elige por parte.
- **Proveedor dado de baja**: sigue en la lista, marcado "De baja", mientras tenga saldo distinto de cero o ingresos sin valorizar.
- **Estados**: Pagado, Parcial, Pendiente, Vencido, Sin vencimiento, Falta cargar el costo. Siempre con texto, no solo color.
- **Ficha del proveedor**: saldo por moneda y enlace. "Deuda total" pasa a "Deuda por consignación"; las dos MUST NOT sumarse.
- **Nuevo ingreso y Nuevo producto**: texto con la condición que se aplica ("Entra en cuenta corriente: vence el 09/04." / "Entra en cuenta corriente, sin vencimiento."). El selector aparece solo con `cuenta_corriente.editar` y tipo compra.
- **Movimiento de plata**: "Se asumen pagadas al recibirlas" pasa a "Compras al contado, pagadas al recibirlas". Fila nueva "Pagos de cuenta corriente", separada de "Rendiciones pagadas".
- **Lo que debés**: consignación y cuenta corriente en secciones separadas, cada una con su permiso y su capacidad.
- **Exportar a Excel**: lista de proveedores y movimientos de un proveedor.

- **Feliz**: cada cifra coincide con `golden.md`.
- **N1**: sin `ver`, la ruta y la exportación rechazan y el menú no muestra el ítem.
- **N2**: `idProveedor` de otro tenant → `notFound()`.
- **N3**: módulo apagado → sin ítem, ruta, selector ni texto de condición.
- **N4**: 200 proveedores y 200 facturas → una consulta por bloque, sin `await` en un `for`; página con tope en el servidor.

## 2. Matriz de permisos

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_set_condicion_proveedor` | ok (`editar`) | `no-permission` | `no-permission` | `module-disabled` | `proveedor-not-found` |
| `sp_cambiar_condicion_ingreso` | ok (`editar`) | `no-permission` | `no-permission` | `module-disabled` | `ingreso-not-found` |
| `sp_registrar_saldo_inicial_proveedor` | ok (`editar`) | `no-permission` | `no-permission` | `module-disabled` | `proveedor-not-found` |
| `sp_eliminar_saldo_inicial_proveedor` | ok (`editar`) | `no-permission` | `no-permission` | `module-disabled` | `cargo-not-found` |
| `sp_registrar_pago_proveedor` | ok (`pagar`) | `no-permission` | `no-permission` | `module-disabled` | `proveedor-not-found` |
| `sp_anular_pago_proveedor` | ok (`pagar`) | `no-permission` | `no-permission` | `module-disabled` | `pago-not-found` |
| `rf_cta_cte_proveedores` | filas propias (`ver`) | `no-permission` | `no-permission` | vacío | 0 filas |
| `rf_cta_cte_proveedor_cargos` | filas propias (`ver`) | `no-permission` | `no-permission` | vacío | 0 filas |
| `rf_cta_cte_resumen` | ok (`ver`) | `no-permission` | `no-permission` | vacío | 0 filas |
| `fn_sellar_cargo_ingreso` | ok (`inventario.crear`, `inventario.cargar_costos` o `cuenta_corriente.editar`) | `no-permission` | `no-permission` | no crea cargos nuevos; actualiza o quita los que hay | no hace nada |
| `fn_ingreso_con_pagos_proveedor` | booleano (`inventario.crear`, `inventario.eliminar` o `cuenta_corriente.editar`) | `no-permission` | `no-permission` | booleano | `false` |
| `sp_crear_ingreso_completo` | como hoy | `no-permission` | `no-permission` | REQ-CCP-04 N3 | como hoy |
| `sp_crear_ingreso_con_stock` | como hoy | `no-permission` | `no-permission` | REQ-CCP-04 N3 | como hoy |
| `sp_crear_producto_completo` | como hoy | `no-permission` | `no-permission` | REQ-CCP-04 N3 | como hoy |
| `sp_confirmar_ingreso` | como hoy | `no-permission` | `no-permission` | como hoy | `ingreso-not-found` |
| `sp_completar_costo_ingreso` | REQ-CCP-06 | `no-permission` | `no-permission` | como hoy | `ingreso-not-found` |
| `sp_corregir_costo_ingreso_producto` | como hoy | `no-permission` | `no-permission` | como hoy | `ingreso-detalle-not-found` |
| `sp_cancelar_ingreso` | REQ-CCP-11 | `no-permission` | `no-permission` | como hoy | `ingreso-not-found` |
| `rf_finanzas_flujo` | con `ver_costos`: montos | `no-permission`; sin `ver_costos`: `null` | como hoy | sigue contando pagos hechos | 0 |

`auth_tiene_permiso` no mira si el módulo está encendido: los `sp_*` nuevos y los `rf_cta_cte_*`
MUST verificarlo aparte con `fn_modulo_habilitado`.

## 3. Cifras financieras

| Cifra | Fecha que la imputa | Criterio | Fuente |
| --- | --- | --- | --- |
| `compras_mercaderia` (**cambia**) | Fecha del ingreso | Como hoy, solo con `condicion_pago = 'contado'` | `rf_finanzas_flujo` |
| `pagos_cuenta_corriente` (nueva) | Fecha del pago | Percibido. Suma `monto_ars` de pagos no anulados. `null` sin `ver_costos` | `rf_finanzas_flujo` |
| `flujo_neto` (**cambia**) | — | Fórmula actual − `pagos_cuenta_corriente` | `rf_finanzas_flujo` |
| Saldo por moneda (nueva) | A hoy | Cargos − pagos aplicados no anulados. Negativo = a favor | `rf_cta_cte_*` |
| Vencido por moneda (nueva) | A hoy (`fn_hoy_tenant()`) | Resta de los cargos con vencimiento anterior a hoy. El día del vencimiento no está vencido | `rf_cta_cte_*` |
| Sin valorizar (nueva) | A hoy | Cantidad de ingresos en cuenta corriente sin cargo; nunca un monto | `rf_cta_cte_*` |

MUST NOT cambiar: ganancia, costo de lo vendido, capital propio, `pagos_proveedores` y
`deuda_proveedores` (consignación).

**Imputación**, por proveedor y moneda: (1) cada pago dirigido baja su cargo hasta el total;
(2) lo que sobra, más los pagos sin dirigir, baja los demás del más viejo al más nuevo por
`fecha, created_at, id_cargo`. Se calcula una sola vez, en `rf_cta_cte_proveedor_cargos`, con
funciones de ventana. MUST NOT repetirse en TypeScript.

Escenario a mano: `golden.md`, aprobado por la persona el 2026-12-23.

## 4. INVOKER contra RLS restrictiva

Todas las `sp_*` y `rf_*` son `SECURITY INVOKER`.

### Tablas

| Tabla | Contenido | `SELECT` restrictivo | Escritura |
| --- | --- | --- | --- |
| `proveedor_condicion_pago` | `id_proveedor` PK/FK, condición, plazo, moneda | quien ve proveedores, o `cuenta_corriente.ver` | `cuenta_corriente.editar` |
| `cargo_proveedor` | `id_cargo`, origen, `id_ingreso` único opcional (FK con `on delete cascade`), fecha, moneda, `total > 0`; vencimiento solo en saldo inicial | `cuenta_corriente.ver` o `inventario.ver_costos` | origen `ingreso`: solo el sellador; `saldo_inicial`: `cuenta_corriente.editar`, sin `UPDATE` |
| `pago_proveedor` | REQ-CCP-07, `id_cargo` opcional e `id_operacion` único por tenant | igual que `cargo_proveedor` | `INSERT` con `cuenta_corriente.pagar`; inmutable |
| `pago_proveedor_anulacion` | `id_pago` PK/FK, motivo, usuario, fecha | igual que `cargo_proveedor` | `INSERT` con `cuenta_corriente.pagar`; inmutable |

- `ingreso_mercaderia` suma `condicion_pago` (`contado` por defecto), `moneda` (nula en lo anterior) y `fecha_vencimiento`.
- Todas llevan `id_tenant`, FK compuestas con el tenant, aislamiento, exclusión de revendedoras, `revoke` a `anon` e índices por `(id_tenant, id_proveedor)`.
- `inventario.ver_costos` entra en el `SELECT` porque es el permiso con el que `rf_finanzas_flujo` decide mostrar montos. Sin él, alguien con `reportes.ver` y `ver_costos` leería 0 pagos y vería un flujo falso.
- Los `check` de `pago_proveedor` repiten las fórmulas de REQ-CCP-07: una escritura directa por PostgREST tampoco puede guardar un monto incoherente.
- Un cargo con total `0` (todas las líneas a costo cero) no se crea ni cuenta como sin valorizar.

### Triggers

Todos `SECURITY INVOKER`, con `set search_path`.

1. **`ingreso_mercaderia`, `BEFORE INSERT OR UPDATE`**. Solo actúa si se escribe `condicion_pago`,
   `moneda`, `fecha_vencimiento`, `id_proveedor` o `tipo_ingreso`:
   - `INSERT`: sin `cuenta_corriente.editar`, condición y vencimiento MUST ser los habituales del
     proveedor o los de otra parte de la misma factura; si no, `no-permission`. Con el módulo
     apagado, el valor habitual es `contado`.
   - `UPDATE` de `condicion_pago`, `moneda` o `fecha_vencimiento`: exige `cuenta_corriente.editar`;
     si no, `no-permission`.
   - Cuenta corriente en una consignación, sin proveedor o insertada sin moneda, o cambiar
     `id_proveedor` de un ingreso confirmado en cuenta corriente: `condicion-pago-invalida`.
   - Pasar a `cuenta_corriente` con el módulo apagado: `module-disabled`.
   - Un `INSERT` de contado y sin moneda, como los de hoy, pasa sin cambios si el proveedor es de
     contado, si no hay proveedor o si el módulo está apagado.
2. **`ingreso_mercaderia`, `AFTER UPDATE`** cuando cambia `condicion_pago` o `moneda` y el ingreso está
   confirmado: llama a `fn_sellar_cargo_ingreso`. Una escritura directa tampoco deja un ingreso de
   contado con cargo.
3. **`ingreso_mercaderia`, `BEFORE DELETE`** con `when (old.condicion_pago = 'cuenta_corriente')`: rechaza
   con `cargo-con-pagos` si `fn_ingreso_con_pagos_proveedor` da verdadero. Es el único lugar del
   bloqueo de REQ-CCP-11: `sp_cancelar_ingreso` no lo repite.
4. **`pago_proveedor`, `BEFORE UPDATE OR DELETE`**: `pago-proveedor-inmutable`. Única excepción, con el
   patrón de `ingreso_detalle_costo_correccion_bloquea_mutacion`: que `id_cargo` pase a nulo, sin
   ningún otro cambio, porque el cargo ya no existe y el pago está anulado. La FK es
   `on delete set null (id_cargo)`. Si el pago está vigente, `cargo-con-pagos`.

Los triggers 3 y 4 dejan pasar el borrado en cascada de un tenant que ya no existe.

### Policies existentes que se amplían

- `rlsp_proveedor_select`: suma `cuenta_corriente.ver`. También `puedeVerProveedores`.
- `rlsp_cuenta_destino_select`: suma `cuenta_corriente.pagar`, para elegir de dónde sale la plata.

### `SECURITY DEFINER` nuevas (DR-CCP-13)

1. **`fn_sellar_cargo_ingreso(p_id_ingreso) returns void`**: el vendedor crea la deuda sin poder
   leer costos. Filtra por tenant, no recibe ni devuelve montos. A diferencia de los otros
   selladores, **actualiza** el total, porque un costo corregido cambia lo que se debe. También
   deduce la moneda de las facturas viejas (REQ-CCP-10 N5) y, si el ingreso dejó de estar en cuenta
   corriente, quita su cargo o rechaza con `cargo-con-pagos`.
2. **`fn_ingreso_con_pagos_proveedor(p_id_ingreso) returns boolean`**: quien elimina puede no ver
   pagos; con INVOKER leería 0 filas y borraría de más. Devuelve solo un booleano: verdadero si el
   cargo tiene un pago vigente dirigido o si sin él el saldo quedaría negativo; falso si no hay cargo.

Ambas con `set search_path = public, extensions, pg_temp`, rechazo de revendedoras, `revoke` a
`public, anon` y alta en `PERMITTED_NON_RVP_DEFINER` (`tests/db/rvp-lecturas.test.ts`).

### Concurrencia

Todo lo que toca la deuda toma el mismo `pg_advisory_xact_lock` por tenant y proveedor, con una
sola función: `interno.fn_bloquear_cuenta_proveedor(p_id_proveedor)`, INVOKER. No se bloquea la fila
de `proveedor`: quien no puede leerla obtendría 0 filas y ningún bloqueo.

**Orden único (DR-CCP-18)**: proveedor → ingresos por `id_ingreso` → unidades → producto. El tramo
unidades → producto es el de `DR-PBAJA-09`.

Hoy `sp_confirmar_ingreso`, `sp_completar_costo_ingreso`, `sp_corregir_costo_ingreso_producto`,
`sp_cancelar_ingreso` y `sp_crear_ingreso_completo` (al agregar una parte) empiezan con `for update`
sobre el ingreso. Si el candado del proveedor recién se tomara al sellar, corregir un costo mientras
otro cambia la condición terminaría en deadlock (`40P01`). Por eso las cinco MUST:

1. leer `id_proveedor` del ingreso sin bloquear;
2. tomar el candado del proveedor, si hay proveedor;
3. recién entonces hacer el `for update` que ya tienen.

Test: corregir un costo y cambiar la condición del mismo ingreso en paralelo → las dos terminan.

## 5. Migraciones

- Número: el siguiente libre al momento de crear cada una (`ls supabase/migrations | tail -1`).
- **M1 — base**: módulo, `fn_codigos_paquete`, permisos del Administrador, tablas, policies,
  triggers de §4, `interno.fn_bloquear_cuenta_proveedor`, las dos DEFINER, `sp_*` propios, `rf_cta_cte_*` y
  `fn_modulo_tiene_estado_vivo`.
- **M2 — ingresos**: `sp_crear_ingreso_completo`, `sp_crear_ingreso_con_stock`,
  `sp_crear_producto_completo`, `sp_confirmar_ingreso`, `sp_completar_costo_ingreso`,
  `sp_corregir_costo_ingreso_producto` y `sp_cancelar_ingreso`.
- **M3 — reportes**: `rf_finanzas_flujo`.
- Cada función existente parte de `pnpm sp:last <nombre>` y se muestra solo la diferencia.
- Agregar parámetros o columnas de retorno exige `drop function` con la firma exacta y volver a
  dar los `grant`; `create or replace` dejaría dos versiones y PostgREST no sabría cuál llamar.
- `p_moneda` pasa a `default null` en `sp_crear_ingreso_completo` y `sp_crear_producto_completo`, y
  se agrega a `sp_crear_ingreso_con_stock`, que hoy no la recibe.
- Los parámetros nuevos van con `default`: el código publicado MUST seguir funcionando entre la
  migración y el deploy. Única excepción: completar el costo de un ingreso nuevo en USD, que el
  código anterior manda en pesos y se rechaza hasta publicar. Se deploya enseguida de migrar.
- `-- DOWN:` ejecutable en las tres. Las migraciones las aplica la persona, antes del push.
- **Efecto en altas**: `pnpm provision-tenant` sin `--modulos` habilita todo el catálogo. En la
  tanda 1 el script MUST excluir `cuenta_corriente` de ese valor por defecto. La tanda 3 saca la
  exclusión y suma el código a `MODULOS_OPCIONALES`.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/modulos/catalogo.ts` (modificado) | `capacidades()`, plataforma, editor de roles | Única lista de paquetes. |
| `lib/types/administracion.ts` (modificado) | Guardas, editor de roles | `CATALOGO_PERMISOS`, etiquetas y ayudas. |
| `lib/modulos/rutas.ts` (modificado) | Menú lateral | Ítem "Cuenta corriente", grupo Finanzas. |
| `lib/types/moneda.ts` | Validación, dominio y pantallas | Catálogo `MONEDAS`; lo nuevo no repite `'ARS' \| 'USD'`. |
| `lib/types/cuenta-corriente.ts` | DAL, dominio, pantallas | Tipos del módulo. |
| `lib/cuenta-corriente/dominio/condicion-pago.ts` | Nuevo ingreso, Nuevo producto, ficha | Vencimiento y texto de la condición. Puro. |
| `lib/cuenta-corriente/dominio/pago.ts` | `RegistrarPagoModal` | Vista previa de lo aplicado, con `lib/utils/redondeo.ts`. La base manda; un test verifica la paridad. |
| `lib/cuenta-corriente/dominio/estado-cargo.ts` | Listado, detalle y Excel | Estado y etiqueta. Puro. |
| `lib/dal/cuenta-corriente/{condicion,cargo,pago,resumen}.ts` | Actions, páginas, reportes | Único acceso a las tablas y `sp_*` nuevos. |
| `lib/validation/cuenta-corriente.ts` | Actions | Esquemas `strictObject`. |
| `app/(app)/cuenta-corriente/{layout,loading,page,actions}` | La ruta | Un solo módulo. El layout exige `ver`; cada Action, sus tres compuertas. |
| `app/(app)/cuenta-corriente/[idProveedor]/page.tsx` y `_components/` | La ruta | Modal de pago, saldo inicial y condición: solo se usan acá. |
| `app/api/cuenta-corriente/export/route.ts` | Listado y detalle | Mismo patrón que `app/api/ventas/export`. |
| `components/inventario/SelectorCondicionPago.tsx` | Nuevo ingreso y Nuevo producto | Dos pantallas: compartido, sin copiar. |
| `app/(app)/inventario/ingresos/nuevo/_components/LineaNuevoIngreso.tsx` | `NuevoIngresoView` | La fila de producto, extraída sin cambiar su comportamiento: hace lugar para la condición. |
| `lib/dal/inventario/ingreso.ts`, `producto.ts` (modificados) | Casos de uso existentes | Parámetros nuevos; la moneda no elegida va como `null`, sin `?? 'ARS'`. |
| `lib/inventario/aplicacion/*` (modificados) | Actions de inventario | Pasan condición y moneda. |
| `components/reportes/BloqueMovimientoPlata.tsx`, `BloqueProveedores.tsx` (modificados) | Reportes | Fila y sección nuevas. |
| `lib/reportes/aplicacion/bloques.ts` (modificado) | Reportes | Bloque visible con cualquiera de las dos deudas. |
| `scripts/provision-tenant.mts` (modificado) | Alta de clientes | Exclusión hasta la tanda 3 (§5). |
| `lib/errores/mensajes.ts` y su test (modificados) | Toda la app | Slugs nuevos, en voseo y con punto final. |
| `lib/ayuda/guia/cuenta-corriente.ts` y guías de inventario y reportes | Asistente | Lo exige `cobertura.test.ts`. |

**Patrones que se respetan**

- Sin caso de uso en `aplicacion/` para este módulo: cada Action hace una sola llamada al DAL (`docs/capas.md`).
- La UI pregunta por `cap.cuentaCorriente`, nunca por el código del módulo.
- Filtros, búsqueda y paginado solo con `components/filtros/`. Tablas, modales, KPI y campos con `components/ui/`.
- `NuevoIngresoView.tsx` (811 líneas, tope 811) no admite ni una línea más y la ficha del proveedor (460, tope 500) casi no tiene margen: primero se extrae `LineaNuevoIngreso.tsx` y lo nuevo va en archivos aparte. MUST NOT subirse los topes.
- `rf_cuenta_corriente_revendedora` ya existe y es otra cosa: las funciones nuevas usan `rf_cta_cte_`.
- Fechas con la zona del tenant (`fn_hoy_tenant()`, `lib/fechas.ts`), nunca UTC.
- Se actualizan `docs/modulos.md`, `supabase/README.md` y las dos listas de `AGENTS.md`: satélites y
  `SECURITY DEFINER`.

## 7. Entregas

Tres tandas, en orden y en `main`. El paquete queda **apagado para todos** hasta cerrar la
última: así nadie ve deuda sin el reporte corregido.

| Tanda | Incluye | Se cierra con |
| --- | --- | --- |
| 1. Base | M1, catálogo, permisos, tipos, DAL, exclusión en `provision-tenant` | Tests de REQ-01 a 03, 07 a 09 y matriz de permisos |
| 2. Ingresos | M2, Nuevo ingreso, Nuevo producto, completar costo | Tests de REQ-04 a 06, 10 y 11; los de altas, corrección y anulación siguen iguales |
| 3. Pantallas y reportes | M3, `/cuenta-corriente`, ficha, reportes, Excel, guía | `golden.md` y REQ-12 |

Al cerrar cada tanda: `GATE_BASE=origin/main pnpm gate:db`; en la última, `pnpm gate:full`.
Exit 2 se informa como "no verificado".

**Tests obligatorios**

- `tests/db/cuenta-corriente.test.ts`: un test por caso negativo, con su número en el nombre.
- `tests/db/cuenta-corriente-golden.test.ts`: el golden completo.
- Escritura directa por PostgREST con un empleado sin `cuenta_corriente.editar`: `INSERT`, `UPDATE` de
  cada columna y `DELETE` (REQ-CCP-04 N1 y N4, REQ-CCP-11 N5).
- Cambiar la condición de una compra vieja en dólares sin `inventario.ver_costos` (REQ-CCP-10 N6).
- Paralelo sin deadlock: corregir un costo y cambiar la condición (§4).
- Paridad entre la vista previa y la base para las cuatro filas de REQ-CCP-07.
- Regresión: con el paquete apagado, los golden de finanzas existentes dan lo mismo.
- `satelites-costo.test.ts` busca columnas por nombre y no detectaría `total` ni `monto_ars`: se agregan `cargo_proveedor` y `pago_proveedor` a la lista que exige policy restrictiva.

## 8. Aprobaciones de la persona (2026-12-23)

- [x] DR-CCP-05: el pago va a cuenta del saldo, con ingreso puntual opcional.
- [x] DR-CCP-13: las dos funciones `SECURITY DEFINER`.
- [x] REQ-CCP-06: cambia `sp_completar_costo_ingreso` para ingresos nuevos en USD, también los de contado.
- [x] `golden.md`.
- [x] Correcciones de la revisión: el pago se dirige a un cargo, o sea a una parte de la factura
  (DR-CCP-16); reglas de la condición en triggers (DR-CCP-17); orden único de bloqueo en las cinco
  funciones de ingresos (DR-CCP-18); `moneda-requerida` solo si la moneda habitual no es ARS
  (REQ-CCP-04 N5); proveedor de baja con deuda, visible y pagable (REQ-CCP-07 N8 y REQ-CCP-12).
