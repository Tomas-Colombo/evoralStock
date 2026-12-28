# Propuesta — precios-regla-unica

**Estado**: aprobado por la persona en chat (2026-12-28). Ajustado el mismo día tras una revisión externa: DR-PRE-10 a 13, §4 y §5.

## 1. Problema

| Hoy | Dónde | Consecuencia |
| --- | --- | --- |
| La fórmula del precio está escrita cuatro veces en la base y una en la app | `fn_calcular_precio_con_margen` (`00166:319`); copias en `sp_impacto_regla_margen`, `sp_aplicar_regla_margen` y `sp_control_de_precios` (`00161:135, 245, 307`); `precioConRegla` (`lib/precios/dominio/vistaPreviaRegla.ts`) | Un cambio en una deja a las otras calculando distinto |
| "Sin regla, el precio es el costo" está repetido en cinco funciones | Las tres de `00161`, `sp_recalcular_precio_venta` (`00166:452`) y `interno.fn_refrescar_marca_precio` (`00192:173`) | Dar de baja una regla y recalcular deja el producto sin ganancia |
| "Precio final" guarda `precio - costo` como monto fijo | `NuevaReglaForm.tsx:72` | El precio elegido se mueve cuando cambia el costo |
| Cambiar un costo solo marca el precio | `sp_aplicar_ultimo_costo` (`00166:532`) | Obliga a ir a Control de precios cada vez |
| El dólar se actualiza en dos pasos | `sp_revaluar_costos_usd_vigentes` + Control | Costos nuevos con precios viejos en el medio |
| Control trae todo el catálogo sin páginas y recalcula hasta 500 | `listControlDePrecios`, `recalcularBatchAction` | Con más de 1.000 productos, los últimos no aparecen |
| Una regla que empieza o vence por fecha no avisa | Nadie marca al llegar la fecha | El precio queda viejo sin que se vea |

## 2. Criterio del negocio

Cada negocio decide cómo pone sus precios; el sistema cumple lo elegido y no
recomienda. Una regla de porcentaje o monto sigue al costo. Un precio fijo no se
mueve. Sin regla, el precio queda como está.

## 3. Decisiones

- **DR-PRE-01 — Una sola fuente.** La fórmula vive en `fn_calcular_precio_con_margen`.
  La combinación producto + costo + regla vive en `interno.fn_precios_proyectados`, y
  la escritura del precio en `interno.fn_aplicar_precios`. Todo lo demás las consume.
  La app no calcula precios de margen: los pide a la base, también en la vista previa.
  Cuando no hay proyectado, la base dice por qué: sin permiso, sin costo o sin regla.
- **DR-PRE-02 — Sin regla no hay cálculo.** Sin regla de margen el proyectado es nulo y
  el precio no se toca. Reemplaza en este punto al "sin regla, el costo" de REQ-PBAJA-05.
- **DR-PRE-03 — Precio fijo es una regla.** Es un tipo de valor nuevo (`precio_fijo`) de
  las reglas de margen por producto. Reemplaza a "Precio final" en margen; en descuento
  esa opción sigue igual. No se agregan campos ni modos al producto.
- **DR-PRE-04 — Las reglas "Precio final" existentes no se convierten.** Quedaron
  guardadas como `monto_fijo` y no se distinguen de un monto escrito a mano.
- **DR-PRE-05 — Costo y precio juntos.** Se aplican en la misma transacción, con una casilla
  tildada y los valores a la vista. Destildada, o sin permiso, el precio queda pendiente.
- **DR-PRE-06 — Sin permisos nuevos.** Cambiar un precio exige lo que hoy exige
  recalcular: `precios.editar`, `inventario.ver_costos` y `precios.ver_margenes`.
- **DR-PRE-07 — Las fechas avisan, no aplican.** Una regla que empieza o vence aparece en
  Control con su motivo; el precio lo aplica una persona.
- **DR-PRE-08 — Precio menor al costo permitido con aviso.** Hoy "Precio final" lo rechaza.
  La decisión es del negocio.
- **DR-PRE-09 — Funciones compartidas que cambian.** Aprobar esta propuesta autoriza a
  modificar `sp_aplicar_ultimo_costo`, `sp_confirmar_ingreso` y las listadas en
  `specs/REQ-PRE.md §2`, solo con el alcance que dice cada requisito.

- **DR-PRE-10 — Se aplica lo que la persona vio.** El resumen lleva una huella de los precios que
  muestra. Al confirmar se compara con lo que se va a escribir; si difiere, no se guarda nada
  y se vuelve a mostrar el resumen. Mismo criterio que `stock-cambio` en la baja de productos.
- **DR-PRE-11 — Un costo se escribe producto por producto; los precios, en conjunto.** Un costo se
  escribe solo por `sp_aplicar_ultimo_costo`, porque ahí viven el historial, las unidades y la
  auditoría: escribirlo en conjunto sería copiar esa regla. Es la única excepción.
- **DR-PRE-12 — Pendientes y avisos son cosas distintas.** Un pendiente se resuelve aplicando o
  poniendo un precio, y suma al contador. "Sin regla" y "Precio menor al costo" pueden ser
  decisiones del negocio: se muestran como avisos y no suman.
- **DR-PRE-13 — Una sola condición de pendiente.** El contador, el filtro de Precios y Control
  usan la misma función. "Sin precio" incluye el precio en cero, como ya hacen Precios y Reportes.

## 4. Copias que quedan, con control

Dos reglas distintas del margen también tienen un espejo en la app. Cada una suma en el
slice 1 un test de paridad contra la base:

- El **descuento** de la vista previa (`precioConRegla`) contra `sp_calcular_precio_venta_snapshot`.
- El **orden producto › categoría › proveedor › global** (`conflictosRegla.ts`) contra `resolver_regla_margen`. Se elimina en
  el slice 7: los conflictos pasan a calcularse en la base.

## 5. Specs que este cambio reemplaza

| Spec | Qué deja de valer | Desde |
| --- | --- | --- |
| `producto-baja-no-vendible` REQ-PBAJA-05 | "Sin regla, el costo" como proyectado | Slice 2 |
| `costo-unico` D6 | El precio no se recalcula al cambiar el costo | Slice 4 |
| `correccion-costo` REQ-CORR-01, 03 y 05, y `proposal.md §4` | El precio siempre queda desactualizado y se aplica desde Control | Slice 4 |
| `cotizacion-usd` REQ-USD-05 | Revaluar siempre deja los precios desactualizados | Slice 5 |

## 6. Fuera de alcance

- Redondeo automático de precios.
- Precios que siguen al dólar sin confirmación.
- Precio fijo desde la ficha del producto.
- Calcular precios de productos sin costo vigente: conservan el precio, como hoy.
- **Reservas.** Se verificó que `detalle_reserva.precio_snapshot` solo se muestra: al
  vender la reserva se usa el precio actual. Es previo a este cambio y no se toca acá.
- El sellado del primer precio (`fn_sellar_precio_inicial`) sigue siendo automático.
- El resumen que aparece al crear una regla sigue como hoy, sin huella.
