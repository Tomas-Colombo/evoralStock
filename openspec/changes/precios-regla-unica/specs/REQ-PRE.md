# Spec — precios-regla-unica / precios, inventario

**Change**: `precios-regla-unica` · **Requisitos**: `REQ-PRE-01…07` · **Decisiones**: `DR-PRE-01…13` (`proposal.md §3`)

## 1. Requisitos

"Permisos de precio" = `precios.editar` + `inventario.ver_costos` + `precios.ver_margenes`.
"Proyectado" = lo que devuelve `interno.fn_precios_proyectados`.

### REQ-PRE-01 — Una sola fuente para el precio

Tres piezas en la base, y todo lo demás las consume:

| Pieza | Responsabilidad única |
| --- | --- |
| `fn_calcular_precio_con_margen(p_costo, p_tipo_valor, p_valor)` | La fórmula, redondeada a 2 decimales |
| `interno.fn_precios_proyectados(p_tenant uuid, p_ids uuid[])` | Producto + costo vigente + regla resuelta → proyectado, regla y `estado`. Una sola sentencia para N productos |
| `interno.fn_aplicar_precios(p_tenant uuid, p_ids uuid[], p_ip inet)` | Única escritura del precio después del primero: actualiza precio, regla aplicada, fecha y marca, y audita |

`estado` dice por qué hay o no hay proyectado. MUST NOT deducirse de un nulo:

| `estado` | Cuándo (gana el primero) | Proyectado | Marca al refrescar | Al aplicar |
| --- | --- | --- | --- | --- |
| `sin-permiso` | Falta `ver_costos` o `ver_margenes`, consultados con `auth_tiene_permiso` | nulo | `true` | no se llega: `no-permission` |
| `sin-costo` | No hay costo vigente | nulo | no se toca | conserva el precio |
| `sin-regla` | Hay costo y no resuelve ninguna regla | nulo | `false` | conserva el precio y limpia la marca |
| `calculado` | Hay costo y regla | la fórmula | `precio_venta is distinct from proyectado` | escribe el proyectado |

En el slice 1, `sin-costo` y `sin-regla` conservan el resultado de hoy (ver tareas); la tabla rige
completa desde el slice 2.

La regla resuelta MUST devolverse en todos los estados en que la RLS la deje ver: sin `ver_costos`,
el resumen de una regla sigue contando productos por categoría, como hoy.

MUST consumirlas: `sp_control_de_precios`, `sp_impacto_regla_margen`, `sp_aplicar_regla_margen`,
`sp_recalcular_precio_venta`, `sp_recalcular_precios_batch` e `interno.fn_refrescar_marca_precio`.
`fn_sellar_precio_inicial` sigue aparte por ser DEFINER, y usa la misma fórmula.

`resolver_regla_margen` MUST seguir siendo el único lugar que decide qué regla gana. Si hace
falta excluir una regla (REQ-PRE-02) o simular un proveedor (REQ-PRE-04), se agregan parámetros
opcionales a esa función y a `fn_precios_proyectados`; MUST NOT copiarse su `order by`.

La app MUST NOT calcular un precio de margen. La vista previa de "Nueva regla" y su ejemplo
sobre $ 1.000 llaman a `fn_calcular_precio_con_margen`, con espera entre teclas y descartando
respuestas viejas. Sin costo a la vista no se consulta.

`fn_aplicar_precios` MUST escribir y auditar solo los productos donde cambia el precio, la regla
aplicada o la marca, y bloquearlos en orden de `id_producto`.

- **Feliz**: los casos de G0 dan lo mismo en Control, en el resumen de una regla, al aplicarla, al recalcular uno y al recalcular en lote. "Precio fijo" se suma en el slice 3.
- **N1**: test sobre `pg_proc`, sin contar comentarios, con dos listas cerradas. A la fórmula la llaman solo `fn_precios_proyectados` y `fn_sellar_precio_inicial`. A `resolver_regla_margen`, esas dos y `sp_marcar_precio_desactualizado_by_regla`. Se comprueba una vez que falla al sumar otra función.
- **N2**: `precioConRegla` deja de aceptar `margen` en su tipo, así que usarla para eso no compila. La cuenta inversa de "Precio final" (`valorDesdePrecioFinal`) se va en el slice 3.
- **N3**: paridad del descuento y del orden de reglas entre la app y la base (`proposal.md §4`).
- **N4**: producto de otro tenant en `p_ids` → 0 filas; no se modifica ni se revela.
- **N5**: `p_ids` con repetidos → una fila y una auditoría por producto.
- **N6**: sin `ver_costos` o sin `ver_margenes` → `sin-permiso` y proyectado nulo, nunca un precio calculado sin la regla que la RLS esconde.
- **N7**: aplicar dos veces → la segunda no modifica ni audita.
- **N8**: dos aplicaciones simultáneas sobre los mismos productos en distinto orden → terminan las dos, nunca con `40P01`.

### REQ-PRE-02 — Quedar sin regla no toca el precio

Rige completa la tabla de `estado` de REQ-PRE-01. Sin regla, aplicar o recalcular MUST conservar
`precio_venta`, dejar `id_regla_margen_aplicada` en nulo y no marcar desactualizado.
Un producto sin costo vigente MUST conservar su precio: hoy recalcularlo lo borra.

Antes de dar de baja una regla de margen, la confirmación MUST decir cuántos productos
quedan sin regla y cuántos pasan a otra, con cuántos suben y cuántos bajan.

- **Feliz**: G1.
- **N1**: recalcular en lote una mezcla con y sin regla → cambian solo los que tienen; el resultado dice cuántos quedaron igual por no tener regla.
- **N2**: sin `ver_costos` → la confirmación muestra cantidades, sin subas ni bajas.
- **N3**: regla de otro tenant → `regla-not-found`. Regla ya dada de baja → no hace nada, como hoy.
- **N4**: sin permisos para comparar → el producto queda marcado, no "sin regla".
- **N5**: regla de descuento → la confirmación queda como hoy.

### REQ-PRE-03 — Precio fijo

`tipo_valor_regla` suma `precio_fijo`. Un `check` en `regla_precio` MUST permitirlo solo con
`tipo_regla = 'margen'`, `alcance = 'producto'` y `valor > 0`; otro en `recargo_cuotas` MUST rechazarlo.

En "Nueva regla", con margen por producto, la opción "Precio final" pasa a ser **"Precio fijo"**,
con la ayuda "No cambia aunque cambie el costo.". Guarda el precio escrito.
En la lista de reglas se muestra "Precio fijo $ 29.990", sin signo de suma.
Si el precio es menor al costo, avisa que se vende a pérdida y deja guardar.

`createReglaAction` MUST validar con zod (`strictObject`): hoy no valida.

- **Feliz**: G2.
- **N1**: precio fijo en categoría, proveedor o global, o en descuento o recargo → `regla-precio-fijo-invalida`, también por RPC directo.
- **N2**: precio fijo 0, negativo o no numérico → `regla-precio-fijo-invalida`.
- **N3**: `recargo_cuotas` con `precio_fijo` → rechazo, desde la Action y desde la base.
- **N4**: una regla "Precio final" creada antes (`monto_fijo`) → da la misma cifra que hoy.
- **N5**: "Precio final" en una regla de descuento → sigue igual.
- **N6**: sin `precios.crear` o sin `ver_margenes` → `no-permission`, como hoy.

### REQ-PRE-04 — El precio se actualiza junto con el costo

| Dónde | Función | Pantalla |
| --- | --- | --- |
| Corregir costo y Editar producto | `sp_set_costo_producto` | Casilla con el precio anterior y el nuevo |
| Corregir costo desde un ingreso | `sp_corregir_costo_ingreso_producto` | Igual; sin casilla si no cambia el costo del producto |
| Nuevo ingreso | `sp_crear_ingreso_completo` | Una casilla y la lista de precios que cambian |
| Confirmar un ingreso en borrador | `sp_confirmar_ingreso` | Igual |
| Completar un costo pendiente | `sp_completar_costo_ingreso` | Casilla con el precio anterior y el nuevo |
| Reactivar un producto con costo en dólares | `sp_set_producto_activo` | Igual, solo si el costo cambia |

Cada una suma al final `p_actualizar_precio boolean default false` y `p_huella_precios text default null`.
Con `false` se comporta como hoy, así la versión publicada sigue andando entre la migración y
el push. Con `true` y permisos de precio, llama a `interno.fn_aplicar_precios` una sola vez, en
la misma transacción y como último paso: después de generar las unidades, porque
`resolver_regla_margen` busca el proveedor en ellas, y después de sellar los primeros precios.

**Vista previa.** Sale de `interno.fn_precios_proyectados`, a través de `rf_previsualizar_precios`
para N productos. La función suma tres parámetros opcionales: `p_costos numeric[]` (uno por id),
`p_simular_proveedor boolean default false` y `p_id_proveedor uuid default null`. Con
`p_simular_proveedor = true` y `p_id_proveedor` nulo se simula un **ingreso sin proveedor**, donde
no rige ninguna regla de proveedor. Con `false` se usa el proveedor actual.

**Huella** (DR-PRE-10). `interno.fn_huella_precios` resume producto, precio anterior y precio nuevo
de los que cambian, en orden de `id_producto`. La devuelve la vista previa, y
`interno.fn_aplicar_precios` la compara con lo que va a escribir. Si difiere, o si falta con
`p_actualizar_precio = true`, lanza `precios-cambiaron` y se deshace todo. La pantalla conserva lo
cargado, vuelve a pedir el resumen y espera otra confirmación. Los primeros precios se muestran
en la lista pero no entran en la huella: los sella `fn_sellar_precio_inicial`.

**Marca.** Un costo nuevo MUST marcar solo si el precio cambia: `sp_marcar_precio_desactualizado_by_producto`
usa `interno.fn_refrescar_marca_precio` (desde el slice 2). Con la casilla destildada, la confirmación de un ingreso MUST
refrescar también los productos cuyo costo no cambió (G4 F), solo si quien opera puede comparar.

- **Feliz**: G3, G4 y G4 bis. La lista previa coincide con lo que queda guardado.
- **N1**: sin permisos de precio → no se ve la casilla; un `true` forzado guarda el costo, no toca el precio, ignora la huella y no da error.
- **N2**: falla la escritura del precio → tampoco queda el costo ni el ingreso.
- **N3**: precio fijo o sin regla → no aparece como cambio y no queda marcado.
- **N4**: `sp_importar_remito` carga costos en un borrador → no aplica precios; se aplican al confirmar.
- **N5**: borrador con fecha anterior a otro ingreso del mismo producto → la vista previa usa el proveedor del ingreso más reciente, igual que al confirmar.
- **N6**: ingreso con 200 productos → la vista previa hace una sola consulta.
- **N7**: confirmar dos veces → la segunda no cambia precios ni audita.
- **N8**: producto o ingreso de otro tenant en la vista previa → 0 filas.
- **N9**: G7 a, c y d.
- **N10**: huella nula o inventada con `p_actualizar_precio = true` y permisos → `precios-cambiaron`, sin cambios.
- **N11**: sin permisos para comparar, producto cuyo costo no cambió → no se marca.

### REQ-PRE-05 — Dólar en un solo paso

Cambiar la cotización sigue sin tocar costos ni precios. "Actualizar por el dólar" muestra el
resumen de G5 antes de confirmar, y aplica costos y precios en la misma transacción, con la
misma casilla. `sp_revaluar_costos_usd_vigentes` suma `p_actualizar_precio boolean default false`,
`p_huella_precios text default null` y `p_cotizacion_esperada numeric default null`.

La cotización esperada MUST compararse aunque la casilla esté destildada, porque también decide
los costos. Si difiere de la vigente → `precios-cambiaron`. Nula se acepta: es la versión publicada.

Los costos se escriben producto por producto (DR-PRE-11), bloqueando en orden de `id_producto`:
hoy el `for update` no tiene orden. Los precios se escriben una sola vez, al final y en conjunto.

- **Feliz**: G5, resumen y resultado.
- **N1**: con `precios.editar_cotizacion` y `ver_costos` pero sin permisos de precio → cambian los costos, los precios quedan pendientes y el resumen lo dice.
- **N2**: sin `editar_cotizacion` → `no-permission`.
- **N3**: `cotizacion-desactualizada` y `sin-cotizacion-dolar` → como hoy, nada cambia.
- **N4**: segunda ejecución con la misma cotización → 0 costos, 0 precios, sin auditoría.
- **N5**: producto dado de baja → no se toca (DR-PBAJA-04).
- **N6**: 5.000 productos en dólares → termina por debajo del límite de 8 s.
- **N7**: G7 b, con la casilla tildada y destildada.
- **N8**: revaluar y confirmar un ingreso con los mismos productos a la vez → terminan los dos, nunca con `40P01`.

### REQ-PRE-06 — Control de precios es la bandeja de pendientes

`interno.fn_estado_precios(p_tenant uuid)` MUST ser la única que decide si un producto está
pendiente y por qué (DR-PRE-13). La consumen la lista de Control, "Aplicar a todos", el contador
del inicio de Precios (`sp_precios_resumen`) y el filtro "Precios desactualizados" de Precios.

Un motivo por fila. Si hay más de uno, gana el primero:

| Tipo | Motivo | Condición |
| --- | --- | --- |
| Pendiente | Sin precio | `precio_venta` nulo o cero |
| Pendiente | Regla que venció | El proyectado difiere y la regla aplicada tiene `fecha_hasta` pasada |
| Pendiente | Regla que empezó | El proyectado difiere y la regla que resuelve empezó después del último precio aplicado |
| Pendiente | Cambio sin aplicar | El proyectado difiere, o el producto está marcado |
| Aviso | Precio menor al costo | `precio_venta` menor al costo vigente |
| Aviso | Sin regla | No resuelve ninguna regla de margen |

Solo los pendientes suman al contador y entran en "Aplicar a todos". Los avisos tienen su propio
filtro, y se sigue pudiendo ver el catálogo completo.

La lista es una función nueva, `rf_control_precios`, que busca, filtra, ordena y pagina en la base.
`sp_control_de_precios` MUST NOT cambiar de forma ni borrarse en este slice: la usa la versión
publicada hasta el push, y "Nueva regla" hasta el slice 7. Se borra después, en otra migración.

**"Nueva regla" deja de usar el listado de Control** (slice 7). El producto se elige con el buscador
compartido; su costo y precio se piden al elegirlo. Los conflictos salen de
`rf_conflictos_regla_margen(p_alcance, p_id_objetivo)`, que resuelve en la base. El orden
producto › categoría › proveedor › global pasa a `fn_especificidad_alcance`, que usan esa función y
`resolver_regla_margen`, y se elimina la copia de `conflictosRegla.ts`.

Qué pasa con lo que Control hace hoy:

| Hoy | Queda |
| --- | --- |
| Filtrar por regla con `?regla=` ("Ver detalle") y `filtro=regla-no-aplicada` | Igual, resuelto en la base; los enlaces existentes siguen andando |
| Agrupar por categoría | Se ordena por categoría y nombre, con el encabezado de cada categoría |
| Seleccionar productos sueltos | Dentro de la página; se limpia al cambiar de página o de filtro |
| Aplicar hasta 500 | "Aplicar a todos" usa **todo lo filtrado**, sin tope, y muestra antes cuántos suben y bajan, con la huella de DR-PRE-10 |

- **Feliz**: G6, y un producto por cada motivo.
- **N1**: 1.200 productos → el último alfabético aparece al buscarlo y en su página, y también al elegirlo en "Nueva regla".
- **N2**: "Aplicar a todos" con 1.200 filtrados → se aplican los 1.200, no 500 ni 1.000.
- **N3**: sin `ver_costos` o sin `ver_margenes` → solo "Sin precio" y los marcados, sin proyectado ni motivos que revelen costo o regla.
- **N4**: producto marcado cuyo precio ya es el proyectado (lo marcó alguien sin permisos) → aparece, y al aplicarlo se limpia la marca.
- **N5**: filtro o página inválidos en la URL → valores por defecto. Página pasada del final → la primera, con los filtros.
- **N6**: revendedora → 0 filas.
- **N7**: la vigencia se guarda con hora (`instanteDeFechaHora`): la regla MUST regir hasta ese instante en la zona de la tienda, y un minuto después aparecer como vencida.
- **N8**: contador, filtro de Precios y Control dan la misma cantidad sobre los mismos productos, incluidos G4 F destildado, una regla vencida y un precio en cero.
- **N9**: producto sin regla o con precio menor al costo, sin otro motivo → se ve como aviso y el contador no sube.
- **N10**: cambia una regla entre el resumen de "Aplicar a todos" y la confirmación → `precios-cambiaron`, nada se aplica.

### REQ-PRE-07 — Mensajes y ayuda

Slugs nuevos en `lib/errores/mensajes.ts` y en su inventario. `precios-cambiaron`: "Los precios
cambiaron mientras mirabas el resumen. Revisalo y confirmá de nuevo.". Se actualizan
`lib/ayuda/guia/precios.ts`, `lib/ayuda/guia/inventario.ts` (hoy dice "El sistema nunca cambia
el precio de venta al público en forma automática") y `components/precios/GuiaReglas.tsx`.
Los textos MUST explicar qué hace cada opción, sin recomendar cuál usar.

- **Feliz**: `cobertura.test.ts` y `mensajes.test.ts` pasan.
- **N1**: ningún texto manda a Control de precios después de aplicar costo y precio juntos.

## 2. Matriz de permisos

Módulo apagado: `inventario` y `precios` son núcleo y no se pueden apagar (`fn_modulo_es_nucleo`,
`00118`), por eso la columna va con —. En los ingresos rige además el módulo de cuenta corriente.

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_control_de_precios` | filas propias | 0 filas | 0 filas | — | 0 filas |
| `rf_control_precios` (nueva) | filas propias | 0 filas sin `precios.ver` | 0 filas | — | 0 filas |
| `sp_precios_resumen` | cantidades propias | sin permisos de costo o margen, solo lo de N3 | ceros | — | no cuenta |
| `rf_conflictos_regla_margen` (nueva) | ok con `ver_margenes` | `no-permission` | `no-permission` | — | 0 filas |
| `sp_impacto_regla_margen`, `sp_aplicar_regla_margen` | ok | `no-permission` | `no-permission` | — | `regla-not-found` |
| `sp_impacto_baja_regla` (nueva) | ok con `ver_margenes` | `no-permission` | `no-permission` | — | `regla-not-found` |
| `sp_recalcular_precio_venta`, `sp_recalcular_precios_batch` | ok | `no-permission` | `no-permission` | — | sin cambios, precio nulo |
| `sp_aplicar_precios_filtrados` (nueva) | ok con permisos de precio | `no-permission` | `no-permission` | — | sin cambios |
| `rf_previsualizar_precios` (nueva) | filas propias | `sin-permiso`, proyectado nulo | 0 filas | — | 0 filas |
| `rf_previsualizar_revaluacion_usd` (nueva) | ok | `no-permission` | `no-permission` | — | solo lo propio |
| `sp_set_costo_producto` | ok con `inventario.crear` | `no-permission` | `no-permission` | — | como hoy (REQ-CORR-01 N2) |
| `sp_completar_costo_ingreso`, `sp_confirmar_ingreso` | ok | `no-permission` | `no-permission` | — | `ingreso-not-found` |
| `sp_corregir_costo_ingreso_producto` | ok | `no-permission` | `no-permission` | — | `ingreso-detalle-not-found` |
| `sp_crear_ingreso_completo` | ok | `no-permission` | `no-permission` | `module-disabled` si es en cuenta corriente | `proveedor-not-found` |
| `sp_set_producto_activo` | ok | `no-permission` | `no-permission` | — | `producto-not-found` |
| `sp_revaluar_costos_usd_vigentes` | ok | `no-permission` | `no-permission` | — | solo lo propio |

## 3. Cifras financieras

Este cambio no modifica cifras de períodos. Las ventas guardan su precio y su costo al
venderse. Cambia `producto.precio_venta`, que se usa en las ventas siguientes, en el portal de
revendedoras y en las valuaciones de stock a precio de venta. Escenarios en `specs/golden.md`.

## 4. INVOKER contra RLS restrictiva

Todas las funciones nuevas son INVOKER. Sin `ver_costos` o `ver_margenes` la RLS esconde el costo o
la regla: por eso REQ-PRE-01 N6 exige nulo y no un cálculo parcial. No se agrega ninguna
DEFINER. Para la revendedora filtran por diseño: 0 filas.

## 5. Migraciones

- Número: el siguiente libre al aplicar. Skill `migracion-supabase` antes de escribir.
- `alter type tipo_valor_regla add value 'precio_fijo'` va **sola en su migración**: no se puede usar un valor nuevo en la misma transacción que lo agrega. No es reversible; el DOWN lo declara con `-- NOTE:`.
- Al agregar parámetros: `drop function` de la firma anterior, recrear, y repetir `revoke` y `grant`.
- Ningún conjunto de **precios** se escribe en un bucle fila por fila. Los costos sí, por DR-PRE-11: solo dentro de `sp_confirmar_ingreso`, `sp_completar_costo_ingreso` y `sp_revaluar_costos_usd_vigentes`.
- Todo bloqueo de varios productos va en orden de `id_producto`: primero el costo y después el producto.
- Una función que la versión publicada usa MUST seguir aceptando sus llamadas y devolviendo la misma forma hasta el push.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/dal/precios/proyeccion.ts` | Actions de precios e inventario | Único acceso a las vistas previas |
| `lib/precios/actions.ts` | Nueva regla, ingresos, corrección de costo | Vista previa compartida entre módulos |
| `components/precios/ActualizarPrecioCheck.tsx` | Corregir costo, editar, ingresos, dólar | La misma casilla en todas las pantallas |
| `components/precios/ListaCambiosPrecio.tsx` | Nuevo ingreso y confirmar borrador | La misma lista en las dos |
| `lib/precios/dominio/motivo-precio.ts` | Control de precios | Etiquetas y filtro de los motivos |

De `lib/precios/dominio/vistaPreviaRegla.ts` se borra la rama de margen de `precioConRegla` (slice 1)
y la de `valorDesdePrecioFinal` (slice 3); queda solo descuento. Desde otros módulos de `lib/` se entra por
`lib/precios/publico.ts` o `servidor.ts`.
