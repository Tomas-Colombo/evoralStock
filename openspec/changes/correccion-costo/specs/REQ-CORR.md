# Spec — correccion-costo / inventario

**Change**: `correccion-costo` · **Requisitos**: `REQ-CORR-01…08` · **Decisiones**: `DR-CORR-01…07` (`proposal.md §6`)

> REQ-CORR-01, 03 y 05 reemplazados en parte por `precios-regla-unica` (REQ-PRE-04, slice 4): el precio puede aplicarse junto con el costo.

## 1. Requisitos

### REQ-CORR-01 — Corregir el costo de un producto (camino A)

Un operador con `inventario.crear` + `cargar_costos` + `ver_costos` MUST poder
cargar un costo nuevo, con motivo opcional, desde la ficha del producto. La
Action MUST llamar a `sp_set_costo_producto` existente con
`p_motivo = 'corrección: <motivo>'`, o `'corrección'` si no hay motivo, y con
la moneda de REQ-CORR-07. MUST NOT modificarse ningún `sp_*`.

- **Feliz**: producto con costo vigente $5.000 y 6 unidades de compra sin vender →
  corrige a $4.000 → `costo_producto` tiene la fila vieja cerrada y una nueva
  vigente con el motivo; las 6 unidades quedan en $4.000; el producto queda
  `precio_venta_desactualizado = true`; la pantalla ofrece ir a Control de precios.
- **N1**: operador sin `cargar_costos`, sin `ver_costos` o sin `crear` → `no-permission`; la acción no aparece en pantalla.
- **N2**: producto de otro tenant → `producto-not-found`, sin cambios. Riesgo
  verificado: `sp_aplicar_ultimo_costo` no valida que el producto sea del tenant
  (`00166:532`, solo chequea permiso y tenant) y la FK de `costo_producto`
  (`00013:61`) no pasa por RLS. Hasta hoy no se explotaba porque el único
  llamador usa un producto recién creado. La Action MUST leer el producto bajo
  RLS antes de llamar al SP; test obligatorio con un id de otro tenant.
- **N3**: costo ≤ 0 o no numérico → `costo-invalido`; motivo de más de 200
  caracteres → `motivo-invalido` (slugs de `extraerReasonZod`, sin llegar al
  DAL). Motivo vacío o solo espacios → se guarda sin motivo, no es error.
- **N4**: mismo costo que el vigente → `costo-sin-cambios` (la Action compara antes de llamar; el SP hoy retorna sin versionar).
- **N5**: producto con unidades en consignación → corrige igual; las de consignación no cambian y la pantalla avisa que se corrigen desde su ingreso.

### REQ-CORR-02 — Corregir el costo de un producto dentro de un ingreso confirmado (camino B)

`sp_corregir_costo_ingreso_producto(p_id_ingreso uuid, p_id_producto uuid, p_costo numeric, p_motivo text default null, p_ip inet default null) returns jsonb`
MUST corregir **todas las líneas** de ese producto en ese ingreso (DR-CORR-06):
cada talle es una línea, y un producto tiene un solo costo dentro de un ingreso
(invariante D3, `00157:1065`). MUST dejar un registro de corrección por línea y
MUST NOT modificar las líneas ni su `ingreso_detalle_costo`. `p_costo` está en
la moneda original (REQ-CORR-07): el SP la lee de las líneas, nunca la recibe
del cliente.

Devuelve `{ lineas_corregidas, unidades_actualizadas, unidades_vendidas, costo_producto_actualizado }`.
`costo_producto_actualizado` es `true` solo si se creó una versión nueva de
`costo_producto`. `unidades_vendidas` cuenta las de todas las líneas corregidas.

- **Feliz consignación**: 5 unidades a $1.000, 2 vendidas → corrige a $800 →
  registro (anterior $1.000, nuevo $800, motivo, usuario); las 3 sin vender de
  **ese** ingreso quedan en $800; las del mismo producto en otros ingresos no cambian.
- **Feliz talles**: S, M y L del mismo producto en un ingreso → 3 registros y
  todas las unidades sin vender corregidas, sea compra o consignación (golden G6).
- **Feliz compra, ingreso más reciente**: aplica `sp_aplicar_ultimo_costo(..., p_sincronizar_unidades => true)` (DR-CORR-01).
- **Feliz compra, ingreso viejo**: solo el registro; `unidades_actualizadas: 0` (las unidades siguen al costo vigente, decisión `costo-unico`).
- **N1**: sin `crear`, sin `cargar_costos` o sin `ver_costos` → `no-permission`,
  en un ingreso reciente **y** en uno viejo (DR-CORR-05). Además, test positivo
  con un rol limitado a `ver`, `ver_ingresos`, `crear`, `cargar_costos` y
  `ver_costos`: el caso feliz no se prueba solo con el administrador.
- **N2**: ingreso de otro tenant, o producto que no está en el ingreso → `ingreso-detalle-not-found` (no filtra existencia).
- **N3**: ingreso en borrador → `ingreso-no-confirmado` (en borrador se borra y se vuelve a cargar la línea).
- **N4**: alguna línea del producto sin costo cargado → `costo-pendiente` (se usa "completar costo", no corregir).
- **N5**: costo ≤ 0 o nulo → `costo-invalido`; motivo de más de 200 caracteres → `motivo-invalido`. Motivo nulo o vacío → se guarda `null`.
- **N6**: todas las líneas ya tienen ese costo (último corregido o el original), comparado en la moneda original → `costo-sin-cambios`. Si solo algunas lo tienen, se registran las que cambian.
- **N7**: dos correcciones simultáneas del mismo ingreso → se serializan (`for update` sobre la cabecera); la segunda toma como anterior el valor de la primera.
- **N8**: revendedora autenticada → `no-permission` (`auth_tiene_permiso` devuelve false para revendedoras, `00160:64`).
- **N9**: líneas del mismo producto con moneda o cotización distinta (dato viejo) → `costos-distintos-mismo-producto`, sin cambios.

### REQ-CORR-03 — El ingreso más reciente actualiza el producto (DR-CORR-01)

Si no hay un ingreso **posterior, confirmado y con costo cargado** para ese
producto, el SP MUST llamar a `sp_aplicar_ultimo_costo` con
`p_sincronizar_unidades = (tipo_ingreso <> 'consignacion')`, igual que
`sp_completar_costo_ingreso` (`00157:1577`). Se comparan ingresos, no líneas:
posterior es por `ingreso_mercaderia.fecha`, desempate `ingreso_mercaderia.created_at`.

- **Feliz**: consignación más reciente → nueva versión de `costo_producto`, precio desactualizado, unidades de otros ingresos sin tocar.
- **N1**: existe un ingreso posterior confirmado y con costo → `costo_producto` no cambia.
- **N2**: el ingreso posterior tiene el costo **pendiente** → no cuenta: `costo_producto` sí se actualiza.
- **N3**: el ingreso posterior está en borrador → no cuenta.

### REQ-CORR-04 — Registro de correcciones inmutable y legible

`ingreso_detalle_costo_correccion` MUST rechazar UPDATE y DELETE. El costo
"actual" de una línea es el `costo_nuevo` de su última corrección, o el original
si no tiene. El detalle del ingreso MUST mostrar costo original tachado, costo
corregido, motivo, usuario y fecha.

- **N1**: UPDATE o DELETE directo, con la línea viva → excepción `correccion-inmutable`.
- **N2**: operador sin `ver_costos` → 0 filas (policy restrictiva de select, regla de satélites).
- **N3**: borrado en cascada (la línea o el tenant ya no existen) → pasa. Sin esto, un ingreso con un costo corregido no se podría cancelar (REQ-CORR-08).
- **N4**: se borra el usuario que corrigió → `id_usuario` pasa a `null` por la FK y es el único UPDATE permitido; cualquier otra columna sigue inmutable.

### REQ-CORR-05 — Avisos de consecuencias antes de guardar

El formulario MUST mostrar, antes de confirmar: unidades que cambian, unidades
ya vendidas que conservan el costo anterior, si el precio va a quedar
desactualizado y, en un costo en dólares, el equivalente en pesos con la
cotización que se va a usar (REQ-CORR-07). El cálculo
del texto vive en `lib/inventario/dominio/correccion-costo.ts` (función pura, con test).

- **N1**: 0 unidades a cambiar → lo dice explícitamente, no lo oculta.

### REQ-CORR-06 — Ayuda y mensajes

Cada slug nuevo MUST estar en `lib/errores/mensajes.ts` y en el inventario de
`lib/errores/mensajes.test.ts`. Las dos acciones MUST figurar en
`lib/ayuda/guia/inventario.ts` (lo exige `cobertura.test.ts`).

### REQ-CORR-07 — La corrección se carga en la moneda original (DR-CORR-02)

Un costo cargado en dólares MUST corregirse en dólares; uno cargado en pesos,
en pesos. Se corrige el **monto**, no la cotización (DR-CORR-07):

- **Registro y unidades de consignación**: `ingreso_detalle_costo.cotizacion_aplicada`,
  la del ingreso. La revaluación USD tampoco las mueve hoy.
- **Costo del producto** (caminos A y B, y con él las unidades de compra sin
  vender): `costo_producto.cotizacion_aplicada` de la fila vigente, con su
  `cotizacion_fecha_valor`. Si la fila vigente no está en USD, la del ingreso.

Así la corrección no depende de que haya cotización del día, y corregir después
de una revaluación (`sp_revaluar_costos_usd_vigentes`, `00155:1849`) no
devuelve el producto a la cotización vieja.

- **Feliz línea USD**: línea de consignación cargada en US$ 10 a cotización 1.000
  (ARS 10.000) → corrige a US$ 8 → registro con US$ 10 → US$ 8 y ARS 10.000 → 8.000;
  unidades sin vender en ARS 8.000.
- **Feliz producto USD**: costo vigente US$ 10 a cotización 1.000 → corrige a US$ 8 →
  `sp_set_costo_producto(p_costo => 8000, p_moneda => 'USD', p_costo_original_usd => 8, p_cotizacion_aplicada => 1000, p_cotizacion_fecha_valor => <la del registro>)`.
- **Feliz USD, ingreso más reciente sin revaluar**: `sp_aplicar_ultimo_costo` recibe
  moneda `USD`, el monto corregido y la cotización vigente del producto, que es la del ingreso (golden G5).
- **Feliz USD, producto ya revaluado**: el producto conserva la cotización revaluada; el registro usa la del ingreso (golden G7).
- **N1**: costo en pesos → ninguna conversión; los campos USD de la corrección quedan nulos.
- **N2**: fila vigente con `moneda = 'USD'` y `costo_original_usd` nulo (dato viejo,
  hoy la revaluación ya la omite) → se corrige en pesos y la pantalla lo dice.
- **N3**: conversión con dos decimales, mismo redondeo que `convertirUsdEnArs`
  (`lib/cotizacion/convertir.ts:7`); test con un monto que redondea.

### REQ-CORR-08 — Cancelar un ingreso confirmado vuelve a funcionar

Hoy `sp_cancelar_ingreso` (`00145:648`) borra las líneas con la cabecera
todavía viva y confirmada, y `ingreso_detalle_inmutable` (`00051:78`, función en
`00157:970`) lo rechaza con `ingreso-confirmado`. Deducido leyendo el código:
el test MUST reproducirlo antes del arreglo.

El SP MUST borrar, en orden: unidades, **cabecera** (arrastra líneas, costos y
correcciones por cascada) y productos nuevos huérfanos. El trigger ya deja pasar
la cascada cuando la cabecera no existe, así que MUST NOT modificarse
`ingreso_detalle_bloquea_confirmado`. Permisos, auditoría y respuesta no cambian.

- **Feliz**: ingreso confirmado de 10 unidades sin mover → desaparecen cabecera, líneas y unidades; queda la auditoría `cancelar`.
- **Feliz con corrección**: el mismo ingreso con un costo corregido → se cancela; sus correcciones se van con las líneas y la auditoría de la corrección queda.
- **Feliz producto nuevo**: producto creado en ese ingreso y sin otro uso → se borra; uno preexistente se conserva.
- **N1**: alguna unidad no está `disponible` → `ingreso-con-items-movidos`, sin cambios.
- **N2**: unidad vendida o reservada que volvió a `disponible` → la FK de la operación impide borrarla: `ingreso-con-items-movidos`, nunca el error crudo de Postgres, y sin cambios.
- **N3**: sin `eliminar` ni `crear` → `no-permission`. Rol con solo `ver` + `eliminar` → cancela un **confirmado**.
- **N4**: ingreso de otro tenant → `ingreso-not-found`.
- **N5**: borrar directo una línea de un ingreso confirmado → sigue rechazado con `ingreso-confirmado`.
- **N6**: cancelar un borrador → sigue funcionando igual.

El costo vigente del producto no vuelve atrás al cancelar, como hoy: lo fija el
ingreso que se cargue de nuevo o una corrección por el camino A.

## 2. Matriz de permisos

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_set_costo_producto` (sin cambios, nueva Action) | ok con `crear`+`cargar_costos`+`ver_costos` en la Action | `no-permission` | rechazo | No aplica: `inventario` es núcleo (`lib/modulos/catalogo.ts:7`) | `producto-not-found` |
| `sp_corregir_costo_ingreso_producto` | ok con `crear`+`cargar_costos`+`ver_costos` | `no-permission` | `no-permission` | No aplica (núcleo) | `ingreso-detalle-not-found` |
| `sp_cancelar_ingreso` (cambia el orden de borrado) | ok con `eliminar` o `crear`, como hoy | `no-permission` | `no-permission` | No aplica (núcleo) | `ingreso-not-found` |
| select `ingreso_detalle_costo_correccion` | filas propias con `ver_costos` | 0 filas | 0 filas | No aplica | 0 filas |

El nuevo SP no amplía el OR de ningún SP existente: `sp_aplicar_ultimo_costo`
ya acepta `cargar_costos`, y `sp_marcar_precio_desactualizado_by_producto`
(`00145:861`) exige `crear`, que el gate nuevo también pide.

## 3. Cifras financieras

| Cifra | Fecha del evento que la imputa | Criterio | Fuente |
| --- | --- | --- | --- |
| `item_costo.costo_ingreso` (sin vender) | fecha de la corrección | reemplaza el valor; afecta ventas futuras | `item_costo` |
| `detalle_venta_costo.costo_snapshot` / `monto_ganancia` | fecha de la venta | **no cambia** con la corrección | inmutable |
| `detalle_venta_rendicion.monto_proveedor` | fecha de la venta | **no cambia**; ventas posteriores usan el costo corregido | inmutable |
| Valuación de stock consignado por proveedor | al consultar | suma `item_costo` vigente: baja/sube al corregir | `lib/dal/inventario/proveedor.ts:180` |
| `costo_producto` | fecha de la corrección | nueva versión, la anterior cerrada | `sp_aplicar_ultimo_costo` |

Escenario a mano en `specs/golden.md`, aprobado por la persona **antes** de implementar.

## 4. INVOKER contra RLS restrictiva

- `sp_corregir_costo_ingreso_producto` es **INVOKER**. Lee `ingreso_detalle_costo`
  y la última corrección: el gate exige `ver_costos`, así que la policy
  restrictiva de select deja ver la fila (mismo criterio que
  `sp_completar_costo_ingreso`, que ya lee `ingreso_detalle_costo`).
- Escribe `item_costo` por UPDATE con la policy existente (`cargar_costos`, `00156:2323`).
- Inserta en `ingreso_detalle_costo_correccion` con policy de insert por `cargar_costos`.
- **Sin funciones DEFINER nuevas.** Si en la implementación aparece la
  necesidad de una, PARAR y preguntar.
- `sp_cancelar_ingreso` sigue INVOKER. No puede contar operaciones de otros
  módulos (la RLS le devolvería 0 filas): N2 se resuelve capturando
  `foreign_key_violation` al borrar las unidades.
- Revendedora: la filtra `auth_tiene_permiso`; test de rechazo.

## 5. Migraciones

- Dos migraciones. `00181_correccion_costo_ingreso.sql` se corrige en el mismo
  archivo: está commiteada en local pero no en `origin/main` ni aplicada en la
  nube. El arreglo de `sp_cancelar_ingreso` va en otra, con el siguiente número libre.
- Contenido de 00181: tabla `ingreso_detalle_costo_correccion` (`id_correccion`,
  `id_tenant`, `id_detalle`, `moneda`, `costo_anterior`, `costo_nuevo` `> 0`
  (en ARS), `costo_anterior_usd`, `costo_nuevo_usd`, `cotizacion_aplicada`
  (nulos en pesos; check de que vengan los tres o ninguno), `motivo` nullable
  de hasta 200, `id_usuario`, `created_at`), índice por `id_detalle`, RLS por tenant + policy
  restrictiva de select por `inventario.ver_costos`, policy de insert por
  `cargar_costos`, trigger de inmutabilidad, y el SP nuevo.
- La tabla se suma a la lista de satélites de `supabase/README.md` y de AGENTS.md.
- `-- DOWN:` ejecutable: en 00181, drop del SP, trigger, policies y tabla; en la de cancelar, la definición de `00145:648`.
- Se aplica con `supabase db push` antes del `git push`. La corre la persona.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/inventario/dominio/correccion-costo.ts` (+ `.test.ts`) | `CorregirCostoForm` | Lógica pura de los avisos (REQ-CORR-05). |
| `lib/validation/inventario.ts` (schema `corregirCostoSchema`) | las dos Actions | Gate 2: `strictObject`, costo > 0, motivo opcional hasta 200 con `trim` antes del largo; vacío → `null`. |
| `lib/dal/inventario/correccion-costo.ts` | `_actions/costos.ts`, página del ingreso | `ingreso.ts` está en 444 líneas: archivo propio del DAL, sin barrel. |
| `app/(app)/inventario/_actions/costos.ts` | ficha de producto, detalle de ingreso | `'use server'`; `ingresos.ts` (445) y `productos.ts` no crecen hacia el tope. |
| `app/(app)/inventario/_components/CorregirCostoForm.tsx` | ficha de producto, detalle de ingreso | Un solo formulario para los dos caminos: ancestro común dentro de `inventario/`. |
| `app/(app)/inventario/_components/CorregirCostoModal.tsx` | ídem | Envoltorio del modal, mismo patrón que `EditarProductoModal`. |
| `app/(app)/inventario/ingresos/[id]/_components/IngresoLineasTable.tsx` | `IngresoDetalleView` | Extraída para bajar `IngresoDetalleView` de su tope (549) y sumar la acción. |
