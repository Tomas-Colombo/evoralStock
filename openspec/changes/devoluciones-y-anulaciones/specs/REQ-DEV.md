# Spec — devoluciones-y-anulaciones

**Change**: `devoluciones-y-anulaciones` · **Requisitos**: `REQ-DEV-01…06` · **Decisiones**: `DR-DEV-01…06` (`proposal.md §4`)

**Línea viva**: línea de `detalle_venta` de una venta `registrada`, sin
`devolucion_venta` (`id_detalle_venta`) y sin `cambio_venta`
(`id_detalle_original`). Una prenda tiene como máximo una línea viva.

## 1. Requisitos

### REQ-DEV-01 — Anular una venta solo libera las prendas que siguen siendo suyas

`interno.fn_anular_venta_nucleo` MUST transicionar únicamente los ítems de sus
líneas vivas. MUST NOT modificar ítems, movimientos ni consignaciones de líneas
ya devueltas o cambiadas. La comprobación se hace **después** del `for update`
sobre la venta, que es el lock que también toman la devolución y el cambio.

- **Feliz, local**: venta de campera y jean; se devuelve la campera, la compra otra
  persona y se anula la primera venta → el jean queda `disponible`, la campera sigue
  `vendido` y sin movimientos nuevos (golden G1).
- **Feliz, cambio**: venta de A cambiada por B; A la compra otra persona; se anula la
  primera → B queda `disponible`, A sigue `vendido` (golden G2).
- **Feliz, sin reversas previas**: igual que hoy, todas las prendas vuelven.
- **N1**: venta de revendedora con un cambio previo; la prenda cambiada volvió al local y
  se vendió ahí; se anula la venta de la revendedora → esa prenda sigue `vendido` (golden G3).
- **N2**: cambios encadenados A→B→C → al anular vuelve solo C.
- **N3**: cambio de ida y vuelta, A→B→A, en la misma venta → al anular vuelve A, una sola vez.
- **N4**: prenda devuelta y todavía no revendida → al anular queda como estaba, sin movimiento nuevo.
- **N5**: todas las líneas ya devueltas → la venta queda anulada, ningún ítem se mueve,
  `total_reintegrado: 0`.
- **N6**: segunda anulación → idempotente, `total_reintegrado: 0`, sin movimientos.
- **N7**: anulación y devolución simultáneas de la misma venta → una puede fallar; nunca quedan
  dos movimientos de vuelta al stock para la misma línea.
- **N8**: venta de otro tenant → `venta-not-found`.

### REQ-DEV-02 — La devolución del cliente repone la prenda

`sp_registrar_devolucion_cliente` MUST recibir `p_estado_destino estado_item default
'disponible'`, el mismo nombre y valor por defecto que `sp_registrar_devolucion_revendedora`.
MUST aceptar solo `disponible` y `devuelto_cliente`, y devolver también `estado_item`.

- **Feliz, por defecto**: sin el parámetro → ítem `disponible`, un movimiento con referencia
  `devolucion_cliente`, `devolucion_venta` y costo recuperado como hoy.
- **Feliz, fallada**: `devuelto_cliente` → no cuenta como stock; desde su ficha se repone o se
  da de baja (golden G5).
- **N1**: otro destino (`vendido`, `baja`, `devuelto`, `reservado`, `en_revendedora`, null) →
  `invalid-transition`, sin cambios.
- **N2**: la misma línea dos veces → `detalle-ya-devuelto`, también si la prenda ya se revendió.
  Hoy, si no se revendió, responde `item-no-esta-vendido`: se comprueba primero la devolución previa.
- **N3**: operador sin `ventas.editar` → `no-permission`.
- **N4**: venta de revendedora → `devolucion-venta-revendedora`, como hoy.
- **N5**: línea de otro tenant → `detalle-venta-not-found`.
- **N6**: prenda en consignación devuelta → `disponible` y fuera de la rendición al proveedor, como hoy.
- **N7**: llamada con los parámetros viejos → funciona y repone: el código desplegado no se rompe
  entre `supabase db push` y el `git push`.

### REQ-DEV-03 — El cambio en el local permite marcar la prenda fallada

`sp_registrar_cambio` MUST recibir `p_estado_original estado_item default 'disponible'`, que
acepta `disponible` o `devuelto_cliente` y se aplica a la prenda que vuelve.

- **Feliz**: cambio por falla → la que vuelve queda `devuelto_cliente`; la entregada, `vendido` (golden G6).
- **Feliz, por defecto**: como hoy, `disponible`.
- **N1**: otro destino → `invalid-transition`, sin cambios.
- **N2**: venta de revendedora con `devuelto_cliente` → `invalid-transition`.

### REQ-DEV-04 — La consignación se reabre si la prenda vuelve a la revendedora

Al anular o cambiar una venta de revendedora, la consignación del detalle que vuelve a
`en_poder` MUST pasar a `abierta` con `fecha_cierre = null` si estaba `cerrada`, con una fila de
auditoría (`accion: 'reabrir'`, con la venta como referencia). Los dos SP MUST devolver
`consignaciones_reabiertas` (cantidad). La lógica MUST vivir una sola vez, en un núcleo de
`interno` INVOKER que usan los dos.

- **Feliz, anular**: consignación cerrada → abierta; la prenda se puede devolver al local o vender (golden G3).
- **Feliz, cambio**: ídem para la prenda que vuelve (golden G4).
- **N1**: consignación abierta → no cambia, no se audita, `consignaciones_reabiertas: 0`.
- **N2**: dos prendas de la misma consignación cerrada → se reabre y se audita una sola vez.
- **N3**: prendas de dos consignaciones cerradas → se reabren las dos.
- **N4**: la revendedora anula su propia venta desde el portal → también se reabre.
- **N5**: revendedora dada de baja → se reabre igual, y el local puede registrar la devolución.
- **N6**: rol con `ventas.editar` sin permisos de revendedoras → se reabre igual.
- **N7**: si la consignación no se puede leer o actualizar, la operación completa falla con
  `consignacion-not-found`. MUST NOT terminar bien dejándola cerrada.

### REQ-DEV-05 — Finanzas no resta dos veces lo ya devuelto o cambiado

En `rf_finanzas_resultados`:

- `anulaciones` MUST ser, por cada venta anulada en el período, su total más las diferencias de
  sus cambios, **menos** el monto de sus devoluciones.
- El costo de lo anulado MUST excluir las líneas ya devueltas o cambiadas (`devuelta` en `v_linea_venta`).

Cada hecho sigue contando en la fecha en que ocurrió (DC-3 de `finanzas-panel`).

- **Feliz**: cifras de G1 y G2.
- **N1**: devolución en un mes y anulación en el siguiente → la devolución resta en el primero; la
  anulación, solo lo restante en el segundo. Ningún mes resta dos veces.
- **N2**: venta anulada sin devoluciones ni cambios → mismas cifras que hoy.
- **N3**: cambio con diferencia cobrada y después anulación → `ventas_netas: 0` y `costo_mercaderia: 0`.
- **N4**: operador sin `ver_costos` → costos y ganancias en null, como hoy.
- **N5**: en el golden de `finanzas-panel` no cambian ventas, costo, ganancia ni caja. La única
  diferencia es dónde queda el stock devuelto, por REQ-DEV-02 (DR-DEV-01).

### REQ-DEV-06 — La pantalla dice dónde quedó la prenda

- **Devolver** y **Cambiar** (local) MUST ofrecer "Está fallada, dejar para revisar", sin marcar.
- El mensaje final MUST decir dónde quedó la prenda: disponible para vender, o en revisión hasta
  reponerla o darla de baja desde su ficha.
- En una línea devuelta o cambiada, el código MUST enlazar a la ficha del ítem, solo para quien
  puede ver inventario.
- **Anular** MUST decir a dónde vuelven las prendas según el canal, y que las ya devueltas o
  cambiadas no se tocan.
- Si se reabrió una consignación, MUST avisarlo.
- **N1**: venta de revendedora → en Cambiar no aparece la opción de fallada.
- **N2**: cancelar el diálogo y volver a abrirlo → la opción vuelve a estar sin marcar.
- **N3**: payload con un campo extra o una marca que no es booleana → `payload-invalido` u otro slug
  de validación, sin llegar al DAL.

## 2. Matriz de permisos

Ninguna función cambia sus permisos.

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_anular_venta` | ok (`ventas.editar`) | `no-permission` | `no-permission` | lo filtra la Action (`module-disabled`) | `venta-not-found` |
| `sp_anular_venta_revendedora` | `no-revendedora` | — | ok, solo sus ventas | `modulo-revendedoras-deshabilitado` | `venta-not-found` |
| `sp_registrar_devolucion_cliente` | ok (`ventas.editar`) | `no-permission` | `no-permission` | lo filtra la Action | `detalle-venta-not-found` |
| `sp_registrar_cambio` | ok (`ventas.crear`) | `no-permission` | `no-permission` | `modulo-revendedoras-deshabilitado` si es canal revendedora | `detalle-venta-not-found` |
| `rf_finanzas_resultados` | ok (`reportes.ver`) | `no-permission` | `no-permission` | como hoy | solo cifras propias |

## 3. Cifras financieras

| Cifra | Fecha que la imputa | Criterio | Fuente |
| --- | --- | --- | --- |
| `anulaciones` | fecha de anulación | total + diferencias de cambio − devoluciones previas de esa venta | `rf_finanzas_resultados` |
| `devoluciones` | fecha de la devolución | sin cambios | ídem |
| `costo_mercaderia` | fecha de cada hecho | costo vendido − costo de líneas vivas anuladas − costo recuperado | ídem |
| `bajas_inventario` | fecha de la baja | sin cambios: la prenda fallada pesa recién al darla de baja | ídem |
| `capital_propio`, `devueltos_clientes` | foto del momento | sin cambios de fórmula: la devolución sana pasa a `capital_propio` | `rf_finanzas_posicion` |

`rf_finanzas_serie_mensual` llama a `rf_finanzas_resultados` (`00155:2893`), así que toma el arreglo
sin tocarla. Golden: `specs/golden.md`.

## 4. INVOKER contra RLS restrictiva

- `sp_anular_venta`, `sp_registrar_devolucion_cliente` y `sp_registrar_cambio` siguen **INVOKER**.
  Hoy `devolucion_venta`, `cambio_venta` y las tablas de consignación de revendedora solo filtran
  por tenant y excluyen a la revendedora, así que el operador las lee y las actualiza.
- `sp_anular_venta_revendedora` ya es DEFINER y llama al mismo núcleo con tenant y actor explícitos.
  El núcleo MUST filtrar por `p_tenant` en cada consulta: ahí no lo protege la RLS.
- **Falla cerrada**: si una policy futura oculta la consignación, REQ-DEV-04 N7 aborta.
- **Requisito para `rls-cerrado-por-defecto`**: antes de sus fases 4 y 5, sumar a su registro
  `ventas.editar` en el `select` de `cambio_venta`; y `ventas.editar` y `ventas.crear` en el
  `select` y el `update` de `consignacion_revendedora` y `consignacion_revendedora_detalle`.
  Los tests REQ-DEV-01 (cambio) y REQ-DEV-04 N6 MUST correr con un rol que tenga **solo** el
  permiso de la operación: son los que detectarían la regresión.

## 5. Migraciones

- Número: el siguiente libre al aplicar. Dos migraciones: stock y consignación; finanzas.
- Partir de `pnpm sp:last` para cada función y mostrar solo el diff.
- **Parámetro nuevo**: agregarlo con `create or replace` crearía una segunda función con el mismo
  nombre y PostgREST no sabría cuál llamar. MUST hacerse `drop function` de la firma vieja, crear la
  nueva con el parámetro **al final** y repetir el `grant execute ... to authenticated`.
- El `-- DOWN:` restaura las firmas y los grants anteriores.
- Compatibilidad: REQ-DEV-02 N7. El cambio de comportamiento empieza con el `db push`, aunque la
  pantalla nueva todavía no esté desplegada.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `app/(app)/ventas/[id]/_components/DevolverItemDialog.tsx` | `VentaDetalleView` | Se extrae porque la vista está en su tope (896 líneas). |
| `app/(app)/ventas/[id]/_components/CambiarItemModal.tsx` | `VentaDetalleView` | Ídem. |
| `tests/db/devoluciones-y-anulaciones.test.ts` | gate:db | Un archivo para REQ-DEV-01…04. |
| `tests/db/finanzas-reversas.test.ts` | gate:db | REQ-DEV-05. |

Sin archivos nuevos en `lib/`: se amplían `lib/validation/ventas.ts` y `lib/dal/ventas/venta.ts`
(444 líneas, límite 500).
